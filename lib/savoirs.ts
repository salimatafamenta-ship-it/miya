import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import { blocRegles, etapesDe, procedureDepuisEtapes, sitesComplementairesDe, type MiniTache } from "@/lib/taches-miya";
import { lignesRegles, versionPourDossier, type VersionAction } from "@/lib/versions-action";
import { demanderSiNouveau } from "@/lib/connaissances-serveur";
import { sujetsDe } from "@/lib/connaissances";
import { etapesPourVente } from "@/lib/points-depart";
import { estChoixVente, type ChoixVente } from "@/lib/vente";

type Savoir = { id: string; titre: string; procedure: string; acces_id: string | null };

/**
 * Procédure complète d'une tâche : ses mini-tâches sont remplacées par leurs étapes du moment
 * (corriger une mini-tâche corrige toutes les tâches qui l'utilisent). Renvoie aussi les sites
 * des mini-tâches utilisées, pour les ajouter à la mission.
 */
/** vente : les choix de la vente, pour ne garder que les étapes « seulement si / sinon » qui la concernent. */
export type ChoixVersion = { magasin: string; plateformes: string[]; acces: string[]; vente?: ChoixVente | null };

export async function procedureComplete(db: SupabaseClient, savoirId: string, choix?: ChoixVersion) {
  const { data: sf } = await db.from("savoir_faire").select("etapes, procedure, regles, commun_valide_le").eq("id", savoirId).maybeSingle();
  if (!sf) return null;
  const { data: rows } = await db.from("savoir_faire").select("id, titre, etapes, procedure, site, regles, commun_valide_le").eq("declencheur", "etape");
  // Pour une vente, les blocs « seulement si / sinon » du parcours qui concernent un autre cas (RA, lentilles,
  // facturation C2S…) ne sont pas donnés au robot. Le tri ne descend pas à l'intérieur des actions : une étape
  // conditionnelle au milieu d'une action peut porter la suite de la chaîne (la demande de prise en charge est
  // rangée derrière « seulement si lunettes »), et la retirer couperait cette suite.
  const pourVente = (liste: ReturnType<typeof etapesDe>) => choix?.vente ? etapesPourVente(liste, choix.vente) : liste;
  const minis = new Map<string, MiniTache & { site: string | null }>(
    (rows ?? []).map((r) => // Miya ne lit que les règles que le créateur a validées (« Tout est bon »)
    [r.id as string, { id: r.id, titre: r.titre, etapes: etapesDe(r), site: r.site, regles: r.commun_valide_le ? lignesRegles(r.regles) : [] }]));
  // Pour un dossier : chaque action est suivie dans la version du logiciel, de la plateforme ou de la mutuelle
  // concernés, quand cette version existe et a ses étapes. Le nom et les règles restent ceux de l'action.
  const versions: string[] = [];
  if (choix) {
    const { data: liens } = await db.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme");
    for (const [id, action] of [...minis]) {
      const v = versionPourDossier((liens ?? []) as VersionAction[], id, choix.magasin,
        { plateformes: choix.plateformes, acces: choix.acces, siteAction: action.site }, (m) => (minis.get(m)?.etapes.length ?? 0) > 0);
      const version = v ? minis.get(v.methode_id) : undefined;
      if (!v || !version) continue;
      minis.set(id, { ...action, titre: `${action.titre} (version ${v.plateforme})`, etapes: version.etapes, site: version.site });
      versions.push(`${action.titre} → ${v.plateforme}`);
    }
  }
  const etapes = pourVente(etapesDe(sf));
  // Sites des mini-tâches utilisées (y compris les mini-tâches imbriquées)
  const sites = new Set<string>();
  const accesIds = new Set<string>(sitesComplementairesDe(etapes));
  const parcourir = (l: typeof etapes, vues: string[]) => l.forEach((e) => {
    if (e.acces_id) accesIds.add(e.acces_id);
    for (const id of e.autres_acces_ids ?? []) accesIds.add(id);
    const m = e.brique ? minis.get(e.brique) : undefined;
    if (!m || vues.includes(m.id)) return;
    if (m.site) sites.add(m.site);
    parcourir(m.etapes, [...vues, m.id]);
  });
  parcourir(etapes, []);
  const corps = etapes.some((e) => e.brique) ? procedureDepuisEtapes(etapes, minis) : (sf.procedure || procedureDepuisEtapes(etapes));
  // Lancée seule, une action porte aussi ses propres règles
  const procedure = corps + blocRegles(sf.commun_valide_le ? lignesRegles(sf.regles) : [], corps).replace("\n   Règles", "\nRègles").replace(/\n   - /g, "\n- ");
  return { procedure, sites: [...sites], accesIds: [...accesIds], versions };
}

/** Crée la mission qui fait exécuter un savoir-faire appris par le robot (maintenant ou planifié). */
export async function missionDepuisSavoir(
  db: SupabaseClient, ownerId: string, sf: Savoir, origine: "manuel" | "planifie" | "vente", dossierId: string | null = null,
  contexte = "", documentIds: string[] = [], vente?: Record<string, unknown>,
) {
  const { data: mag } = await db.from("magasins").select("autonomie").eq("owner_id", ownerId).maybeSingle();
  const { data: accesMagasin } = await db.from("acces").select("nom").eq("owner_id", ownerId);
  const nommes = [vente?.plateforme, vente?.mutuelle].filter((x): x is string => typeof x === "string" && x.trim().length > 2 && x !== "Je ne sais pas");
  const complete = await procedureComplete(db, sf.id,
    { magasin: ownerId, plateformes: nommes, acces: (accesMagasin ?? []).map((a) => a.nom as string), vente: estChoixVente(vente) ? vente : null });
  await demanderSiNouveau(db, ownerId, sujetsDe({ typeMission: "executer_savoir_faire" }));
  // Sites des mini-tâches : les accès du magasin qui portent ce nom
  const autresSet = new Set<string>((complete?.accesIds ?? []).filter((id) => id && id !== sf.acces_id));
  for (const site of complete?.sites ?? []) {
    const { data: a } = await db.from("acces").select("id").eq("owner_id", ownerId)
      .ilike("nom", `%${site.replace(/[%_]/g, "")}%`).limit(1).maybeSingle();
    if (a && a.id !== sf.acces_id) autresSet.add(a.id as string);
  }
  const autres = [...autresSet];
  const { data } = await db.from("missions").insert({
    owner_id: ownerId, acces_id: sf.acces_id, autres_acces_ids: autres, type: "executer_savoir_faire", dossier_id: dossierId,
    document_ids: documentIds,
    titre: sf.titre,
    instructions: `Exécute la tâche « ${sf.titre} » en suivant exactement cette procédure apprise par le créateur de Miya :\n${complete?.procedure || sf.procedure}\n` +
      (contexte ? `\nInformations données par l'opticien pour ce dossier :\n${contexte}\n` : "") +
      `Si une étape ne correspond pas à ce que tu vois à l'écran : signaler_blocage_technique si tu as cet outil, sinon demander_prise_en_main.`,
    donnees: { savoir_faire_id: sf.id, origine, ...(vente ? { vente } : {}), ...(complete?.versions.length ? { versions: complete.versions } : {}) },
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
