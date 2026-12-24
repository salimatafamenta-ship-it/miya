import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { instructionsDeReprise } from "./reprise-mission";
import { missionARelancer } from "./reprise-document";
import { regleeEnregistree } from "./fiche-dossier";
import { creerTache, fermerTachesDeMission } from "./taches-ecriture";
import { attenteApresDocument, attenteLunettesEnTete } from "./pec-mixte";
import { missionFaitUneDemande } from "./pec-mixte-lecture";

type Attente = { documents: string[]; raison?: string; depuis: string; etape_avant?: string; mission_id?: string; relances?: number };
const JOUR = 86400_000;

/**
 * Un document est arrivé dans un dossier « En attente de document » (ajouté par l'opticien ou reçu par e-mail) :
 * le dossier revient à son étape d'avant et la mission bloquée repart avec les nouveaux documents.
 */
export async function reprendreSiDocument(db: SupabaseClient, dossierId: string, nouveauxDocs: string[] = []) {
  const { data: d } = await db.from("dossiers").select("owner_id, etape, attente").eq("id", dossierId).maybeSingle();
  // « Sans suite » garde la liste : un document ajouté plus tard relance aussi le dossier
  if (!d?.attente || !["attente_document", "sans_suite"].includes(d.etape as string)) return false;
  // L'attente de la facturation des lunettes (lib/pec-mixte.ts), en tête parce que l'étape a été changée à la main :
  // ce n'est pas l'attente d'un document, rien ne reprend et elle reste en place
  if (attenteLunettesEnTete(d.attente)) return false;
  const a = (d.attente ?? {}) as Attente;
  let docs = nouveauxDocs;
  if (!docs.length) {
    const { data: recus } = await db.from("documents").select("id").eq("dossier_id", dossierId)
      .gt("created_at", a.depuis ?? new Date(0).toISOString()).neq("source", "genere");
    docs = (recus ?? []).map((x) => x.id as string);
  }
  if (!docs.length) return false;
  await db.from("dossiers").update({ etape: a.etape_avant ?? "pec_a_faire", attente: attenteApresDocument(d.attente), updated_at: new Date().toISOString() }).eq("id", dossierId);
  await db.from("taches").update({ statut: "fait" }).eq("dossier_id", dossierId).eq("statut", "a_faire").or("titre.like.📄 Document manquant%,titre.like.Document manquant%");
  await db.from("taches").update({ statut: "fait" }).eq("dossier_id", dossierId).eq("statut", "a_faire").or("titre.like.🔔 Relance%,titre.like.Relance J+%");
  // Seule la mission qui attendait ce document repart (jamais une mission arrêtée par l'opticien, terminée ou en
  // cours), avec la consigne de reprise prudente en tête : elle a déjà commencé. Une mission que l'opticien a dite
  // réglée (« C'est réglé », facture faite : donnees.reglee encore valable) ne repart pas toute seule.
  let relancee = !a.mission_id;
  let reglee = false;
  if (a.mission_id) {
    const { data: m } = await db.from("missions").select("document_ids, statut, resultat, instructions, type, titre, donnees, acces_id, autres_acces_ids, updated_at")
      .eq("id", a.mission_id).eq("owner_id", d.owner_id).maybeSingle();
    reglee = !!m && !!regleeEnregistree(((m.donnees ?? {}) as Record<string, unknown>).reglee, m.updated_at as string | null);
    // Le dossier attend aussi la facturation des lunettes (lib/pec-mixte.ts) : une mission de demande de prise en
    // charge ne repart pas toute seule (elle partira après le déblocage) ; les autres repartent comme avant
    const attendLunettes = !!m && !!attenteApresDocument(d.attente) && missionFaitUneDemande(m);
    if (m && !reglee && !attendLunettes && missionARelancer(m, d.etape as string)) {
      // Les sites que sa tâche donne aujourd'hui au magasin la rejoignent aussi ; rien n'est retiré
      const { autresALaReprise } = await import("./savoirs");
      const autresAvant = ((m.autres_acces_ids ?? []) as string[]);
      const autres = await autresALaReprise(db, d.owner_id as string, { type: String(m.type ?? ""), titre: String(m.titre ?? ""), donnees: m.donnees,
        dossier_id: dossierId, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant }).catch(() => autresAvant);
      // Le site du dossier relu aujourd'hui (plateforme, ou mutuelle dont le magasin a l'accès) : où aller, sans rien demander
      const { instructionsSitesALaReprise } = await import("./savoirs");
      const instructions = await instructionsSitesALaReprise(db, d.owner_id as string, { donnees: m.donnees, dossier_id: dossierId,
        acces_id: (m.acces_id as string | null) ?? null }, instructionsDeReprise(m.instructions as string | null))
        .catch(() => instructionsDeReprise(m.instructions as string | null));
      const { data: ok } = await db.from("missions").update({
        statut: "en_attente", tentatives: 0, document_ids: [...new Set([...(m.document_ids ?? []), ...docs])],
        instructions, updated_at: new Date().toISOString(),
        ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
      }).eq("id", a.mission_id).eq("owner_id", d.owner_id).eq("statut", m.statut).select("id").maybeSingle();
      relancee = !!ok;
      // La mission repart : ses anciennes tâches (échec, aide, document manquant) sont fermées, pas supprimées
      if (ok) await fermerTachesDeMission(db, d.owner_id as string, a.mission_id, "Document reçu : la mission a été relancée.");
    }
  }
  const liste = (a.documents ?? []).join(", ");
  await db.from("observations").insert({ owner_id: d.owner_id, dossier_id: dossierId, auteur: "ia",
    texte: relancee
      ? `Document reçu : Miya reprend là où elle s'était arrêtée (${liste}).`
      : reglee
        ? `Document reçu (${liste}) : le dossier revient à son étape d'avant. Vous aviez indiqué avoir réglé vous-même la mission qui l'attendait : elle ne repart pas.`
        : `Document reçu (${liste}) : le dossier revient à son étape d'avant. La mission arrêtée ne repart pas d'elle-même : relancez-la depuis sa page si besoin.` });
  return true;
}

/** Appelé par le cron : reprise si un document est arrivé, relances J+2 et J+5, « Sans suite » à J+15. */
export async function suivreDocumentsManquants(admin: SupabaseClient) {
  const { data: dossiers } = await admin.from("dossiers").select("id, owner_id, titre, attente").eq("etape", "attente_document").is("supprime_le", null).limit(500);
  let reprises = 0, relances = 0, classes = 0;
  for (const d of dossiers ?? []) {
    if (await reprendreSiDocument(admin, d.id)) { reprises++; continue; }
    const a = (d.attente ?? {}) as Attente;
    const jours = (Date.now() - new Date(a.depuis ?? Date.now()).getTime()) / JOUR;
    const faites = a.relances ?? 0;
    const liste = (a.documents ?? []).join(", ");
    if (jours >= 15) {
      await admin.from("dossiers").update({ etape: "sans_suite", updated_at: new Date().toISOString() }).eq("id", d.id);
      await admin.from("taches").update({ statut: "fait" }).eq("dossier_id", d.id).eq("statut", "a_faire").or("titre.like.📄 Document manquant%,titre.like.Document manquant%");
      await admin.from("taches").update({ statut: "fait" }).eq("dossier_id", d.id).eq("statut", "a_faire").or("titre.like.🔔 Relance%,titre.like.Relance J+%");
      if (a.mission_id) await admin.from("missions").update({ statut: "annulee", updated_at: new Date().toISOString() }).eq("id", a.mission_id).eq("statut", "attente_document");
      await admin.from("observations").insert({ owner_id: d.owner_id, dossier_id: d.id, auteur: "ia",
        texte: `Classé « Sans suite » : ${liste} toujours manquant(s) après 15 jours. Le dossier reste retrouvable ; ajoutez le document pour le relancer.` });
      classes++;
      continue;
    }
    const due = (jours >= 5 && faites < 2) ? 5 : (jours >= 2 && faites < 1) ? 2 : 0;
    if (!due) continue;
    const { data: mag } = await admin.from("magasins").select("parametres").eq("owner_id", d.owner_id).maybeSingle();
    const choix = String(((mag?.parametres as { connaissances?: Record<string, { valeur?: unknown }> } | null)?.connaissances?.["docs.relance"]?.valeur) ?? "");
    const client = /client/i.test(choix) && !/seulement/i.test(choix);
    await creerTache(admin, d.owner_id as string, {
      dossier_id: d.id as string, type: "autre", source: "agent",
      titre: `Relance J+${due} : document manquant pour ${d.titre}`,
      detail: `Toujours en attente : ${liste}. Sans document, le dossier sera classé « Sans suite » dans ${due === 2 ? 13 : 10} jours.` +
        (client ? " Le message au client partira automatiquement quand l'envoi de messages sera branché ; en attendant, contactez-le." : " Pensez à contacter le client."),
    });
    await admin.from("dossiers").update({ attente: { ...a, relances: due === 5 ? 2 : 1 } }).eq("id", d.id);
    relances++;
  }
  return `documents manquants:${reprises} reprise(s), ${relances} relance(s), ${classes} sans suite`;
}
