import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { genererPdf } from "@/lib/pdf";
import type { Fichier } from "@/lib/agents/run";

type TypeAcces = "logiciel" | "portail_mutuelle" | "verrier";

/** Range un fichier (généré ou scanné) dans le stockage privé et le dossier client. */
export async function rangerDocument(
  db: SupabaseClient, ownerId: string, dossierId: string | null,
  f: { nom: string; type: string; contenu: Buffer }, source: string, temporaire = false,
): Promise<string | null> {
  const chemin = `${ownerId}/${randomUUID()}-${f.nom.replace(/[^\w.\-]/g, "_")}`;
  const { error } = await db.storage.from("documents").upload(chemin, f.contenu, { contentType: f.type });
  if (error) return null;
  const { data } = await db.from("documents").insert({
    owner_id: ownerId, dossier_id: dossierId, nom: f.nom, type: f.type, chemin, source, temporaire,
  }).select("id").single();
  return (data?.id as string) ?? null;
}

async function trouverAcces(db: SupabaseClient, ownerId: string, type: TypeAcces, indice?: string | null) {
  const { data } = await db.from("acces").select("id, nom").eq("owner_id", ownerId).eq("type", type);
  if (!data?.length) return null;
  const i = (indice ?? "").toLowerCase();
  return data.find((a) => i && (a.nom.toLowerCase().includes(i) || i.includes(a.nom.toLowerCase()))) ?? (data.length === 1 ? data[0] : null);
}

/**
 * Met une mission dans la file du robot navigateur. Sans accès enregistré, crée une
 * tâche pour l'opticien. En mode « validation », la mission attend son feu vert.
 */
export async function creerMission(db: SupabaseClient, ownerId: string, m: {
  type: "envoyer_pec" | "annuler_pec" | "commander_verres" | "archiver_document" | "facturer_logiciel" | "adaptation_ordonnance";
  titre: string; instructions: string; donnees?: Record<string, unknown>;
  dossierId: string | null; pecId?: string | null; documentIds?: string[];
  acces: TypeAcces; indiceAcces?: string | null; autonomie: string;
}) {
  const acces = await trouverAcces(db, ownerId, m.acces, m.indiceAcces);
  if (!acces) {
    const quoi = { logiciel: "votre logiciel", portail_mutuelle: `la plateforme ${m.indiceAcces ?? "de tiers payant"}`, verrier: `le site du verrier ${m.indiceAcces ?? ""}` }[m.acces];
    await db.from("taches").insert({
      owner_id: ownerId, type: "acces", source: "agent", dossier_id: m.dossierId,
      titre: `🔑 ${m.titre} : ajoutez l'accès à ${quoi}`,
      detail: `Je ne peux pas le faire seul : aucun identifiant enregistré pour ${quoi}. Ajoutez-le dans Réglages > Accès, puis relancez la mission.\n\n${m.instructions}`,
    });
    return null;
  }
  const { data } = await db.from("missions").insert({
    owner_id: ownerId, dossier_id: m.dossierId, pec_id: m.pecId ?? null, acces_id: acces.id,
    type: m.type, titre: m.titre, instructions: m.instructions, donnees: m.donnees ?? {},
    document_ids: m.documentIds ?? [], statut: m.autonomie === "validation" ? "a_valider" : "en_attente",
  }).select("id").single();
  return data?.id ?? null;
}

async function pdfEtArchive(
  db: SupabaseClient, ownerId: string, dossierId: string | null, magasin: Record<string, unknown> | null,
  autonomie: string, titre: string, nomFichier: string, donnees: Record<string, unknown>, client: string,
) {
  const pdf = await genererPdf({ titre, magasin, donnees });
  const docId = await rangerDocument(db, ownerId, dossierId, { nom: nomFichier, type: "application/pdf", contenu: pdf }, "genere");
  if (docId) {
    await creerMission(db, ownerId, {
      type: "archiver_document", titre: `Archiver « ${titre} » — ${client}`, acces: "logiciel", autonomie, dossierId,
      documentIds: [docId],
      instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et ajoute le document joint (${nomFichier}) dans ses documents / pièces jointes, avec le libellé « ${titre} ».`,
    });
  }
  return docId;
}

/** Mode démo : crée directement la mission d'une tâche directe, sans appeler Claude (aucun crédit). */
export async function missionDemo(db: SupabaseClient, ownerId: string, agentId: string, titreAgent: string, input: Record<string, string>) {
  const cible: Record<string, { type: Parameters<typeof creerMission>[2]["type"]; acces: TypeAcces; indice?: string }> = {
    facturation: { type: "facturer_logiciel", acces: "logiciel" },
    adaptation: { type: "adaptation_ordonnance", acces: "logiciel" },
    prise_en_charge: { type: "envoyer_pec", acces: "portail_mutuelle", indice: input.plateforme },
    commande_verres: { type: "commander_verres", acces: "verrier", indice: input.verrier },
  };
  const c = cible[agentId];
  if (!c) return null;
  return creerMission(db, ownerId, {
    type: c.type, titre: `🧪 Démo — ${titreAgent}${input.client ? ` — ${input.client}` : ""}`, acces: c.acces,
    indiceAcces: c.indice ?? null, autonomie: "totale", dossierId: null, donnees: { demo: true, ...input },
    instructions: `MODE DÉMO : faites la tâche vous-même, l'assistant observe. Données saisies : ${JSON.stringify(input)}`,
  });
}

/**
 * Après chaque agent : ce que Claude doit faire lui-même sur le web
 * (envoyer / annuler la PEC, commander les verres, archiver chaque document).
 */
export async function missionsApresAgent(db: SupabaseClient, ownerId: string, ctx: {
  agentId: string; output: Record<string, unknown>; runId: string | null; dossierId: string | null;
  fichiers: Fichier[]; magasin: Record<string, unknown> | null; contientOrdonnance: boolean;
}): Promise<string | null> {
  const { agentId, output: o, dossierId, magasin } = ctx;
  let principale: string | null = null; // mission à ouvrir en direct
  const autonomie = String(magasin?.autonomie ?? "totale");
  const client = String(o.client_dossier ?? "client");
  const date = new Date().toISOString().slice(0, 10);

  // Ordonnance : déposée dans le logiciel puis supprimée de la plateforme
  if (ctx.contientOrdonnance && ctx.fichiers.length) {
    const ids: string[] = [];
    for (const f of ctx.fichiers) {
      const id = await rangerDocument(db, ownerId, dossierId,
        { nom: f.nom, type: f.type, contenu: Buffer.from(f.base64, "base64") }, "scan", true);
      if (id) ids.push(id);
    }
    if (ids.length) {
      await creerMission(db, ownerId, {
        type: "archiver_document", titre: `Archiver l'ordonnance — ${client}`, acces: "logiciel", autonomie, dossierId,
        documentIds: ids,
        instructions: `Dans le logiciel du magasin, ouvre (ou crée) la fiche du client « ${client} » et scanne / ajoute l'ordonnance jointe dans ses documents. Si le logiciel a un écran de saisie d'ordonnance, saisis aussi la prescription : ${JSON.stringify({ od: o.od, og: o.og, date: o.date_ordonnance, prescripteur: o.prescripteur })}.`,
      });
    }
  }

  if (agentId === "devis") {
    await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie, "Devis normalisé", `devis-${date}.pdf`, o, client);
  }

  if (agentId === "derogation") {
    await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie, "Demande de dérogation", `derogation-${date}.pdf`, o, client);
  }

  // Les champs manquants ne bloquent plus : le robot les cherche sur place ou demande la main en direct
  const aVerifier = [...((o.points_a_verifier as string[] | undefined) ?? []), ...((o.champs_manquants as string[] | undefined) ?? [])];
  const consigneDoutes = aVerifier.length
    ? `\nPoints à vérifier sur place : ${aVerifier.join(" ; ")}. Si tu ne trouves pas l'information ou si tu as un doute, appelle demander_prise_en_main pour que l'opticien te guide en direct.`
    : "";

  if (agentId === "prise_en_charge") {
    const plateforme = String(o.plateforme ?? "");
    if (o.operation === "demande") {
      const { data: pec } = await db.from("prises_en_charge").insert({
        owner_id: ownerId, dossier_id: dossierId, run_id: ctx.runId, client_nom: client,
        organisme: o.organisme, plateforme, montant_demande: o.montant_demande_mutuelle, details: o,
      }).select("id").single();
      const docId = await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie,
        "Demande de prise en charge", `demande-pec-${date}.pdf`, o, client);
      principale = await creerMission(db, ownerId, {
        type: "envoyer_pec", titre: `Demande de prise en charge — ${client} (${plateforme})`,
        acces: "portail_mutuelle", indiceAcces: plateforme, autonomie, dossierId, pecId: pec?.id,
        documentIds: docId ? [docId] : [], donnees: o,
        instructions: `Sur la plateforme ${plateforme}, saisis une demande de prise en charge optique pour ce bénéficiaire avec exactement ces données : ${JSON.stringify(o)}.\nÉtapes connues : ${(o.etapes_portail as string[]).join(" ; ")}.\nValide l'envoi, puis relève la réponse (accord, refus ou en attente), le numéro de prise en charge, le montant accordé et la date de validité. Télécharge l'accusé / l'accord / le refus s'il est proposé.${consigneDoutes}`,
      });
      if (dossierId) await db.from("dossiers").update({ etape: "devis" }).eq("id", dossierId);
    } else {
      const { data: pec } = await db.from("prises_en_charge").select("id")
        .eq("owner_id", ownerId).eq("numero_pec", String(o.numero_pec ?? "")).limit(1).maybeSingle();
      if (pec) await db.from("prises_en_charge").update({ statut: "annulation_demandee", motif: o.motif_annulation ?? "" }).eq("id", pec.id);
      principale = await creerMission(db, ownerId, {
        type: "annuler_pec", titre: `Annulation de la prise en charge n° ${o.numero_pec ?? "?"} — ${client}`,
        acces: "portail_mutuelle", indiceAcces: plateforme, autonomie, dossierId, pecId: pec?.id ?? null, donnees: o,
        instructions: `Sur la plateforme ${plateforme}, retrouve la prise en charge n° ${o.numero_pec ?? "(chercher par bénéficiaire)"} de « ${client} » et annule-la. Motif : ${o.motif_annulation ?? "non précisé"}. Si l'annulation en ligne est impossible, utilise la messagerie de la plateforme avec ce message : ${o.message_mutuelle ?? ""}. Télécharge la confirmation d'annulation si elle est proposée.${consigneDoutes}`,
      });
    }
  }

  // Facture : enregistrée, puis saisie et télétransmise dans le logiciel du magasin par le robot
  if (agentId === "facturation") {
    const annee = new Date().getFullYear();
    const { count } = await db.from("factures").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).gte("date_emission", `${annee}-01-01`);
    const numero = `F-${annee}-${String((count ?? 0) + 1).padStart(4, "0")}`;
    const echeance = new Date(Date.now() + Number(o.echeance_jours ?? 30) * 86400000).toISOString().slice(0, 10);
    const { data: facture } = await db.from("factures").insert({
      owner_id: ownerId, dossier_id: dossierId, numero, client_nom: String(o.client_nom ?? client),
      montant_ttc: o.total_ttc, part_secu: o.part_secu, part_mutuelle: o.part_mutuelle,
      reste_a_charge: o.reste_a_charge, echeance, details: o,
      statut: "emise",
    }).select("id").single();

    if (facture) {
      const css = String(o.regime ?? "").startsWith("css");
      const docId = await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie,
        `Facture ${numero}`, `facture-${numero}.pdf`, { numero, ...o }, client);
      principale = await creerMission(db, ownerId, {
        type: "facturer_logiciel", titre: `Facturer et télétransmettre ${numero} — ${client}${css ? " (CSS)" : ""}`,
        acces: "logiciel", autonomie, dossierId, documentIds: docId ? [docId] : [], donnees: { numero, ...o },
        instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et crée la facture correspondant exactement à ces données : ${JSON.stringify({ numero, ...o })}.
${css ? "Le client est bénéficiaire de la Complémentaire santé solidaire (CSS, ex-CMU) : sélectionne ce régime / la complémentaire CSS, en tiers payant intégral, reste à charge 0. " : ""}Vérifie que les montants Sécurité sociale / complémentaire / client affichés par le logiciel correspondent avant de valider.
${o.teletransmission ? `Puis lance la télétransmission (feuille de soins électronique) et valide-la directement. SEULEMENT si le logiciel bloque en demandant une validation de l'opticien (application e-CPS, code), appelle attendre_validation_humaine avec la raison affichée ; sinon ne sollicite pas l'opticien. Vérifie à l'écran que l'envoi est accepté.` : "Pas de télétransmission demandée pour cette facture."}
Télécharge ensuite la facture et l'accusé / le lot de télétransmission s'ils sont proposés. Indique dans terminer_mission le numéro de facture du logiciel et le numéro de lot ou de FSE.${consigneDoutes}`,
      });
      if (dossierId) await db.from("dossiers").update({ etape: "facture" }).eq("id", dossierId);
    }
  }

  // Renouvellement adapté : lire l'ordonnance dans le logiciel et y reporter les nouvelles corrections
  if (agentId === "adaptation") {
    const correction = { od: o.od, og: o.og, ecart_pupillaire: o.ecart_pupillaire, remarque: o.commentaire };
    principale = await creerMission(db, ownerId, {
      type: "adaptation_ordonnance", titre: `Renouvellement adapté — ${client}`, acces: "logiciel", autonomie, dossierId,
      donnees: correction,
      instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et ouvre son ordonnance en cours.
1. Lis l'ordonnance (ouvre-la puis appelle lire_document ; sinon zoome sur l'écran) : prescripteur, date, correction OD / OG, mentions.
2. Vérifie qu'une adaptation par l'opticien est possible : ordonnance encore valable pour un renouvellement à la date du jour, pas de mention du prescripteur s'opposant à l'adaptation, âge du client compatible. Au moindre doute, appelle demander_prise_en_main.
3. Reporte les nouvelles corrections sur l'ordonnance, en tant que renouvellement / adaptation par l'opticien, datée d'aujourd'hui (${date}). Si le logiciel distingue la prescription du médecin et l'adaptation, ne modifie pas la prescription d'origine.
Nouvelles corrections : ${JSON.stringify(correction)}
4. Vérifie champ par champ à l'écran, enregistre, et télécharge l'ordonnance adaptée si le logiciel la propose.
Dans terminer_mission, indique l'ancienne correction lue et la nouvelle correction saisie.${consigneDoutes}`,
    });
  }

  if (agentId === "commande_verres") {
    const verrier = String(o.verrier ?? "");
    const docId = await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie,
      "Bon de commande verres", `commande-verres-${date}.pdf`, o, client);
    principale = await creerMission(db, ownerId, {
      type: "commander_verres", titre: `Commande de verres ${verrier} — ${client}`,
      acces: "verrier", indiceAcces: verrier, autonomie, dossierId, documentIds: docId ? [docId] : [], donnees: o,
      instructions: `Sur le site de commande ${verrier}, passe la commande de verres avec exactement ces données : ${JSON.stringify(o)}. Référence de commande : ${o.reference_commande}. Valide la commande et relève le numéro de commande et la date de livraison annoncée.${consigneDoutes}`,
    });
    if (dossierId) await db.from("dossiers").update({ etape: "commande" }).eq("id", dossierId);
  }
  return principale;
}
