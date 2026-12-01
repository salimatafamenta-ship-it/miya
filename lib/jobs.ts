import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { appelerClaude, executerAgent } from "@/lib/agents/run";
import { releverEmails } from "@/lib/mail";

const JOUR = 24 * 3600 * 1000;
const aujourdhui = () => new Date().toISOString().slice(0, 10);

/** Quotidien : passe les factures échues en retard et prépare les relances. */
export async function jobRelances(db: SupabaseClient, ownerId: string) {
  await db.from("factures").update({ statut: "en_retard" })
    .eq("owner_id", ownerId).in("statut", ["emise", "payee_partiel"]).lt("echeance", aujourdhui());

  const { data: retards } = await db.from("factures")
    .select("id, numero, client_nom, montant_ttc, montant_paye")
    .eq("owner_id", ownerId).eq("statut", "en_retard").limit(10);

  for (const f of retards ?? []) {
    const { count } = await db.from("taches").select("id", { count: "exact", head: true })
      .eq("owner_id", ownerId).eq("facture_id", f.id).eq("type", "relance").eq("statut", "a_faire");
    if (count) continue; // une relance est déjà en attente

    const res = await executerAgent(db, ownerId, "relance", {
      facture_id: f.id, ton: "Courtois (1re relance)", destinataire: "Client",
    });
    if (!res.ok) continue;
    const o = res.output as { sms: string; email_objet: string; email_corps: string };
    await db.from("taches").insert({
      owner_id: ownerId, type: "relance", source: "planifie", facture_id: f.id,
      titre: `🔔 Relancer ${f.client_nom || "le client"} — facture ${f.numero} (${(f.montant_ttc - f.montant_paye).toFixed(2)} €)`,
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
  await db.from("taches").insert({
    owner_id: ownerId, type: "synthese", source: "planifie",
    titre: `📊 Synthèse de la semaine : ${o.total_du.toFixed(2)} € en attente`,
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
    texte: `Leçons existantes :\n${JSON.stringify(existantes ?? [])}\n\nRetours à analyser :\n${JSON.stringify(
      retours.map((r) => ({ agent_id: r.agent_id, probleme: r.commentaire, ce_qu_il_fallait_faire: r.correction })),
    )}`,
    fichiers: [],
  });

  if (lecons.length) await admin.from("lecons").insert(lecons.map((l) => ({ ...l, statut: "proposee" })));
  await admin.from("retours").update({ traite: true }).in("id", retours.map((r) => r.id));
  return lecons.length;
}
