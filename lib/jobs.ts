import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appelerClaude, executerAgent } from "@/lib/agents/run";
import { releverEmails } from "@/lib/mail";
import { creerTache } from "@/lib/taches-ecriture";

const JOUR = 24 * 3600 * 1000;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Quotidien : passe les factures échues en retard et prépare les relances. */
export async function jobRelances(db: SupabaseClient, ownerId: string) {
  // Une facture pas encore envoyée à la mutuelle, ou au montant à compléter, n'a pas d'échéance : jamais en retard.
  // Une facture à 0,00 € (montant jamais renseigné, par exemple préparée par l'assistant facturation sans prix) n'est
  // jamais en retard ni relancée : il n'y a rien à réclamer
  await db.from("factures").update({ statut: "en_retard" })
    .eq("owner_id", ownerId).in("statut", ["emise", "payee_partiel"]).lt("echeance", aujourdhui()).gt("montant_ttc", 0)
    .or("details->>envoi_mutuelle.is.null,details->>envoi_mutuelle.neq.a_faire");

  // Une facture pas encore déposée sur la plateforme (ou pas encore envoyée) n'est jamais relancée, même si elle avait
  // été passée en retard avant ce réglage : le suivi du paiement ne part que du dépôt
  const { data: retards } = await db.from("factures")
    .select("id, numero, client_nom, montant_ttc, montant_paye")
    .eq("owner_id", ownerId).eq("statut", "en_retard").gt("montant_ttc", 0)
    .or("details->>envoi_mutuelle.is.null,details->>envoi_mutuelle.neq.a_faire").limit(10);

  for (const f of retards ?? []) {
    const { count } = await db.from("taches").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).eq("facture_id", f.id).eq("type", "relance").eq("statut", "a_faire");
    if (count) continue; // une relance est déjà en attente

    const res = await executerAgent(db, ownerId, "relance", {
      facture_id: f.id, ton: "Courtois (1re relance)", destinataire: "Client",
    });
    if (!res.ok) continue;
    const o = res.output as { sms: string; email_objet: string; email_corps: string };
    await creerTache(db, ownerId, {
      type: "relance", source: "planifie", facture_id: f.id,
      titre: `Relancer ${f.client_nom || "le client"} — facture ${f.numero} (${(f.montant_ttc - f.montant_paye).toFixed(2)} €)`,
      detail: `SMS proposé : ${o.sms}`,
      lien: { brouillon: { to: "", subject: o.email_objet, text: o.email_corps }, sms: o.sms, run_id: res.runId },
    });
  }
}

/** Hebdomadaire : synthèse des paiements en attente. */
export async function jobSynthese(db: SupabaseClient, ownerId: string) {
  const res = await executerAgent(db, ownerId, "paiements", { question: "synthèse de la semaine" });
  if (!res.ok) return;
  const o = res.output as { synthese: string; total_du: number };
  await creerTache(db, ownerId, {
    type: "synthese", source: "planifie",
    titre: `Synthèse de la semaine : ${o.total_du.toFixed(2)} € en attente`,
    detail: o.synthese, lien: { run_id: res.runId },
  });
}

const FREQUENCE: Record<string, number> = {
  tri_emails: 0.9 * 3600 * 1000, // toutes les heures
  relances_impayes: JOUR,
  synthese_hebdo: 7 * JOUR,
};

/** Appelé par /api/cron : exécute les tâches planifiées arrivées à échéance. */
export async function executerTachesPlanifiees(admin: SupabaseClient) {
  const { data: planifs } = await admin.from("taches_planifiees").select("*").eq("actif", true);
  // Mode démo : aucune tâche automatique (elles utilisent Claude)
  const { data: demos } = await admin.from("magasins").select("owner_id").eq("mode_demo", true);
  const enDemo = new Set((demos ?? []).map((d) => d.owner_id as string));
  const bilan: string[] = [];
  for (const p of planifs ?? []) {
    if (enDemo.has(p.owner_id)) continue;
    const derniere = p.derniere_execution ? new Date(p.derniere_execution).getTime() : 0;
    if (Date.now() - derniere < FREQUENCE[p.type]) continue;
    try {
      if (p.type === "tri_emails") await releverEmails(p.owner_id);
      if (p.type === "relances_impayes") await jobRelances(admin, p.owner_id);
      if (p.type === "synthese_hebdo") await jobSynthese(admin, p.owner_id);
      await admin.from("taches_planifiees").update({ derniere_execution: new Date().toISOString() }).eq("id", p.id);
      bilan.push(`${p.type}:ok`);
    } catch (e) {
      bilan.push(`${p.type}:erreur`);
      console.error(p.type, p.owner_id, e);
    }
  }
  return bilan;
}

// ---------------------------------------------------------------------------
// Amélioration continue : transforme les retours de tous les magasins en
// leçons anonymisées (statut « proposee », à valider par l'administrateur).
// ---------------------------------------------------------------------------
const LECONS_SCHEMA = z.object({
  lecons: z.array(z.object({ agent_id: z.string(), texte: z.string(), occurrences: z.number() })),
});

export async function distillerLecons(admin: SupabaseClient) {
  const { data: retours } = await admin.from("retours")
    .select("id, agent_id, correct, commentaire, correction").eq("traite", false).eq("correct", false).limit(200);
  if (!retours?.length) return 0;

  const { data: existantes } = await admin.from("lecons").select("agent_id, texte").neq("statut", "rejetee");

  const { lecons } = await appelerClaude({
    system: `Tu améliores des assistants IA utilisés par des opticiens. À partir des retours négatifs
(erreurs signalées, rejets de mutuelles, blocages), écris des leçons courtes, générales et actionnables
pour éviter que l'erreur se reproduise, par assistant (agent_id).
RÈGLE ABSOLUE : les leçons sont partagées entre tous les magasins. Elles ne doivent contenir AUCUNE
donnée personnelle ni identifiante (nom de patient, de client, de magasin, numéro de dossier, date
de naissance, montant d'un cas précis). Ne répète pas une leçon déjà existante.`,
    schema: LECONS_SCHEMA,
    effort: "high",
    suivi: { route: "job:lecons", categorie: "job" },
    texte: `Leçons existantes :\n${JSON.stringify(existantes ?? [])}\n\nRetours à analyser :\n${JSON.stringify(
      retours.map((r) => ({ agent_id: r.agent_id, probleme: r.commentaire, ce_qu_il_fallait_faire: r.correction })),
    )}`,
    fichiers: [],
  });

  if (lecons.length) await admin.from("lecons").insert(lecons.map((l) => ({ ...l, statut: "proposee" })));
  await admin.from("retours").update({ traite: true }).in("id", retours.map((r) => r.id));
  return lecons.length;
}

/**
 * Ordonnances que le robot n'a pas pu mettre dans les scans du logiciel du magasin :
 * Miya les garde 5 jours, prévient l'opticien (tâche « à scanner avant le JJ/MM »), puis les supprime.
 */
// Compte rendu du robot qui dit que le scan de l'ordonnance n'a pas pu être fait
const SCAN_RATE = /(scan|numéris)[^.]{0,60}(pas|impossible|échou|non fait)|(pas pu|impossible|n'ai pas|échec)[^.]{0,60}(scan|numéris)/i;

export async function ordonnancesTemporaires(admin: SupabaseClient) {
  const ECHECS = ["echec", "besoin_humain", "annulee", "attente_document"];
  let alertes = 0, supprimees = 0;

  // 1. Pas archivées : mission échouée, ou aucune mission depuis 24 h → 5 jours de garde + alerte
  const { data: docs } = await admin.from("documents")
    .select("id, owner_id, dossier_id, nom, created_at").eq("temporaire", true).is("expire_le", null).limit(200);
  for (const d of docs ?? []) {
    const { data: missions } = await admin.from("missions").select("type, statut, resultat")
      .eq("owner_id", d.owner_id).contains("document_ids", [d.id]);
    // Une mission de vente terminée a fait l'étape « Scan » ; l'archivage terminé est géré par le robot
    const venteFinie = (x: { type: string; statut: string }) => x.statut === "terminee" && x.type !== "archiver_document";
    const enCours = (missions ?? []).some((x) => !ECHECS.includes(x.statut as string) && !venteFinie(x));
    if (enCours) continue;
    const scannee = (missions ?? []).some((x) => venteFinie(x)
      && !SCAN_RATE.test(String((x.resultat as { resume?: string } | null)?.resume ?? "")));
    if (scannee) {
      const { data: doc } = await admin.from("documents").select("chemin").eq("id", d.id).maybeSingle();
      if (doc) await admin.storage.from("documents").remove([doc.chemin as string]);
      await admin.from("documents").delete().eq("id", d.id);
      if (d.dossier_id) {
        await admin.from("observations").insert({ owner_id: d.owner_id, dossier_id: d.dossier_id, auteur: "ia", agent_id: "robot",
          texte: `« ${d.nom} » scannée dans le logiciel par Miya, puis supprimée de Miya.` });
      }
      supprimees++;
      continue;
    }
    const vieux = Date.now() - new Date(d.created_at as string).getTime() > JOUR;
    if (!missions?.length && !vieux) continue;
    const expire = new Date(Date.now() + 5 * JOUR);
    const jjmm = expire.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Paris" });
    await admin.from("documents").update({ expire_le: expire.toISOString() }).eq("id", d.id);
    // Une tâche par document (lien.document_id, nommé dans le titre) : deux documents du même dossier sont
    // signalés tous les deux, et un second passage du cron ne recrée pas la tâche d'un document
    const nom = String(d.nom ?? "");
    await creerTache(admin, d.owner_id as string, {
      dossier_id: d.dossier_id as string | null, type: "autre", source: "agent",
      titre: `Ordonnance à scanner dans le logiciel avant le ${jjmm}${nom ? ` : ${nom.length > 60 ? `${nom.slice(0, 59)}…` : nom}` : ""}`,
      detail: `Miya n'a pas réussi à mettre « ${d.nom} » dans les scans de la fiche client. ` +
        `Elle la garde jusqu'au ${jjmm}, puis la supprime : scannez-la dans le logiciel avant cette date.`,
      lien: { document_id: d.id },
    });
    alertes++;
  }

  // 2. Délai dépassé : suppression du fichier et note dans le dossier
  const { data: expires } = await admin.from("documents")
    .select("id, owner_id, dossier_id, nom, chemin").eq("temporaire", true).lt("expire_le", new Date().toISOString()).limit(200);
  for (const d of expires ?? []) {
    await admin.storage.from("documents").remove([d.chemin as string]);
    await admin.from("documents").delete().eq("id", d.id);
    if (d.dossier_id) {
      await admin.from("observations").insert({ owner_id: d.owner_id, dossier_id: d.dossier_id, auteur: "ia", agent_id: "robot",
        texte: `« ${d.nom} » supprimée de Miya après 5 jours (délai de conservation).` });
    }
    supprimees++;
  }
  return `ordonnances:${alertes} alerte(s), ${supprimees} supprimee(s)`;
}
