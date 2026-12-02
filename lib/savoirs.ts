import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

type Savoir = { id: string; titre: string; procedure: string; acces_id: string | null };

/** Crée la mission qui fait exécuter un savoir-faire appris par le robot (maintenant ou planifié). */
export async function missionDepuisSavoir(
  db: SupabaseClient, ownerId: string, sf: Savoir, origine: "manuel" | "planifie" | "vente", dossierId: string | null = null,
  contexte = "",
) {
  const { data: mag } = await db.from("magasins").select("autonomie").eq("owner_id", ownerId).maybeSingle();
  const { data } = await db.from("missions").insert({
    owner_id: ownerId, acces_id: sf.acces_id, type: "executer_savoir_faire", dossier_id: dossierId,
    titre: `${origine === "planifie" ? "⏰" : "▶️"} ${sf.titre}`,
    instructions: `Exécute la tâche « ${sf.titre} » en suivant exactement cette procédure apprise par le créateur de Miya :\n${sf.procedure}\n` +
      (contexte ? `\nInformations données par l'opticien pour ce dossier :\n${contexte}\n` : "") +
      `Si une étape ne correspond pas à ce que tu vois à l'écran, appelle demander_prise_en_main.`,
    donnees: { savoir_faire_id: sf.id, origine },
    statut: origine === "planifie" && mag?.autonomie === "validation" ? "a_valider" : "en_attente",
  }).select("id").single();
  return (data?.id as string) ?? null;
}

/** Heure, jour de semaine (1 = lundi) et jour du mois, à l'heure de Paris. */
function maintenantParis() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris", hour: "numeric", hourCycle: "h23", weekday: "short", day: "numeric",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const jours = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  return { heure: Number(p.hour), jourSemaine: jours.indexOf(String(p.weekday)) + 1, jourMois: Number(p.day) };
}

/** Appelé toutes les heures : lance les savoir-faire planifiés arrivés à échéance. */
export async function executerPlanifications(admin: SupabaseClient) {
  const { heure, jourSemaine, jourMois } = maintenantParis();
  const { data: plans } = await admin.from("planifications")
    .select("id, owner_id, frequence, heure, jour_semaine, jour_mois, derniere_execution, savoir_faire(id, titre, procedure, acces_id)")
    .eq("actif", true).eq("heure", heure);
  let lances = 0;
  for (const p of plans ?? []) {
    const jourOk = p.frequence === "quotidien"
      || (p.frequence === "hebdomadaire" && p.jour_semaine === jourSemaine)
      || (p.frequence === "mensuel" && p.jour_mois === jourMois);
    const dejaFait = p.derniere_execution && Date.now() - new Date(p.derniere_execution).getTime() < 20 * 3600_000;
    const sf = p.savoir_faire as unknown as Savoir | null;
    if (!jourOk || dejaFait || !sf) continue;
    await missionDepuisSavoir(admin, p.owner_id, sf, "planifie");
    await admin.from("planifications").update({ derniere_execution: new Date().toISOString() }).eq("id", p.id);
    lances++;
  }
  return lances;
}
