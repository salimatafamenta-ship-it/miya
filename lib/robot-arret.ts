// Arrêt et pause d'une mission au prochain geste sûr (robot, worker/robot.ts). Module pur, testé dans
// tests/robot-arret.test.ts.
//
// Trois demandes, un seul mécanisme : « Redémarrer » ou « Quitter » de Miya Desktop (arrêt du robot), « Mettre en
// pause » de Miya Desktop (pause du poste) et « Mettre en pause » de la page de la mission. Au prochain geste sûr
// (entre deux tours de l'IA, ou dans une attente), la mission est mise de côté avec ce qui est déjà fait, comme pour
// une reprise : journal gardé, « déjà réalisé » dit à l'IA, aucun geste refait (lib/ia/reprise.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { memoriserReprise, type Reprise } from "./ia/reprise";
import { RAISON_PAUSE_REPLI, resultatSansMarquePause, STATUT_EN_PAUSE } from "./mission-pause";
import { regleesDesMissions, type MissionDeListe } from "./missions-reglees";
import { PAUSE_ETAPES, RAISON_PAUSE_ETAPES } from "./robot-etapes";

export type MotifArret = "redemarrage" | "pause" | "pause_poste";

/** Statut d'une mission mise en pause : défini avec ses lectures côté site (lib/mission-pause.ts). */
export { STATUT_EN_PAUSE };
/** Statuts d'une mission que le robot est en train de faire : seules celles-là sont mises de côté. */
export const STATUTS_EN_TRAVAIL = ["en_cours", "prise_en_main"];
/** Arrêt demandé sans geste sûr atteint (robot coincé dans une attente) : fait depuis l'extérieur de la mission. */
export const DELAI_ARRET_MS = 30_000;

/** La ligne du journal de la mission, telle que l'opticien la lit. */
export const JOURNAL_ARRET: Record<MotifArret, string> = {
  redemarrage: "Robot redémarré : Miya reprendra cette mission où elle en était.",
  pause: "Mise en pause par vous : Miya reprendra d'ici.",
  pause_poste: "Mise en pause par vous : Miya reprendra d'ici.",
};

/** Robot arrêté juste après un geste qui engage : rien ne repart avant que l'opticien ait vérifié sur la plateforme. */
export const RAISON_ARRET_A_VERIFIER = "Robot redémarré pendant un envoi : vérifiez le résultat sur la plateforme avant de reprendre.";

/** Raison montrée quand la base refuse encore « en_pause » : la mission attend « Reprendre » (lib/mission-pause.ts). */
export { RAISON_PAUSE_REPLI };

/**
 * Le motif retenu parmi les demandes reçues. La pause demandée sur la page de la mission l'emporte : la mission attend
 * « Reprendre », même si le robot s'arrête ensuite (l'arrêt est fait quand même, après la mise de côté). Puis l'arrêt du
 * robot (la mission repart d'elle-même au prochain démarrage), puis la pause du poste (elle repart quand le poste reprend).
 */
export function motifArret(desktop: "stop" | "pause" | null | undefined, pausePage: boolean): MotifArret | null {
  if (pausePage) return "pause";
  if (desktop === "stop") return "redemarrage";
  if (desktop === "pause") return "pause_poste";
  return null;
}

export type MiseDeCote = { statut: string; donnees: Record<string, unknown>; resultat: Record<string, unknown> };

/** Retire la marque d'une pause précédente (donnees.pause_par, donnees.pause_le) ; tout le reste est gardé. */
export function donneesSansPause(donnees: unknown): Record<string, unknown> {
  const { pause_par: _par, pause_le: _le, pause_poste: _poste, ...reste } = (donnees && typeof donnees === "object" ? donnees : {}) as Record<string, unknown>;
  return reste;
}

/**
 * La mise à jour de la mission mise de côté. Arrêt du robot : elle retourne dans la file (« en_attente ») et repart
 * d'elle-même au prochain démarrage. Pause : « en_pause », notée « par le poste » ou « par la page » (donnees.pause_par,
 * resultat.pause) ; seule une pause du poste repart d'elle-même quand le poste reprend.
 */
export function miseDeCote(
  motif: MotifArret, donnees: unknown, reprise: Reprise, maintenant: string, mesures?: unknown, poste?: string,
): MiseDeCote {
  const reste = donneesSansPause(donnees);
  const avecMesures = mesures ? { mesures } : {};
  // Un geste qui engage vient peut-être d'aboutir (arrêt fait depuis l'extérieur) : la base refuse le retour dans la file
  // tant que l'opticien n'a pas vérifié. La mission attend donc sa vérification (« J'ai vérifié, reprendre »).
  if (motif === "redemarrage" && reprise.attente_verification && !reprise.verifiee) {
    return { statut: "besoin_humain", donnees: { ...reste, reprise }, resultat: { raison: RAISON_ARRET_A_VERIFIER, ...avecMesures } };
  }
  if (motif === "redemarrage") {
    return { statut: "en_attente", donnees: { ...reste, reprise }, resultat: { raison: JOURNAL_ARRET.redemarrage, ...avecMesures } };
  }
  const par = motif === "pause_poste" ? "poste" : "page";
  // Pause du poste : le poste qui l'a mise est noté, seul lui la relance (un autre poste du magasin n'y touche pas)
  const lePoste = par === "poste" && poste ? { pause_poste: poste } : {};
  return {
    statut: STATUT_EN_PAUSE,
    donnees: { ...reste, reprise, pause_par: par, pause_le: maintenant, ...lePoste },
    resultat: { raison: JOURNAL_ARRET[motif], pause: par, ...avecMesures },
  };
}

/**
 * Miya a fait toutes les étapes de son exécution sans finir (lib/robot-etapes.ts) : la mission est mise en pause comme
 * une pause de la page (« en_pause », mémoire de reprise gardée, « Reprendre » la fait continuer), notée « etapes »
 * (donnees.pause_par, resultat.pause) : ce n'est pas l'opticien qui l'a mise en pause, et elle ne repart jamais d'elle-même
 * (seule une pause du poste le fait, aRelancerParLePoste). `envoi` : l'état d'envoi que la fin de mission aurait écrit
 * (« Envoi à vérifier » après un geste qui engage), gardé tel quel pour ne jamais refaire un envoi incertain.
 */
export function pauseAuBoutDesEtapes(
  donnees: unknown, reprise: Reprise, maintenant: string, o: { mesures?: unknown; envoi?: string | null } = {},
): MiseDeCote {
  return {
    statut: STATUT_EN_PAUSE,
    donnees: { ...donneesSansPause(donnees), reprise, pause_par: PAUSE_ETAPES, pause_le: maintenant },
    resultat: { raison: RAISON_PAUSE_ETAPES, pause: PAUSE_ETAPES, ...(o.envoi ? { etat_envoi: o.envoi } : {}), ...(o.mesures ? { mesures: o.mesures } : {}) },
  };
}

/**
 * La base refuse encore « en_pause » (migration pas encore appliquée) : repli sûr sur « besoin_humain », que le site
 * sait déjà reprendre (« Reprendre »). La reprise et la marque de pause sont gardées : rien n'est perdu ni refait. Une
 * pause au bout des étapes garde sa raison (ce n'est pas une pause « par vous »).
 */
export function repliSansEnPause(maj: MiseDeCote): MiseDeCote {
  if (maj.statut !== STATUT_EN_PAUSE) return maj;
  const raison = maj.resultat.pause === PAUSE_ETAPES ? RAISON_PAUSE_ETAPES : RAISON_PAUSE_REPLI;
  return { ...maj, statut: "besoin_humain", resultat: { ...maj.resultat, raison } };
}

/** Refus de la contrainte des statuts (Postgres « check_violation ») : le seul cas où le robot se replie. */
export function estRefusDuStatut(e: { code?: string | null; message?: string | null } | null | undefined): boolean {
  return !!e && (e.code === "23514" || /missions_statut_check/.test(e.message ?? ""));
}

/**
 * Mission mise en pause par le poste, qui repart d'elle-même quand le poste reprend : « en_pause », ou son repli
 * « besoin_humain » tant que la marque de pause du poste est encore son dernier résultat.
 */
export function aRelancerParLePoste(m: { statut: unknown; donnees: unknown; resultat: unknown }, poste?: string): boolean {
  const d = (m.donnees && typeof m.donnees === "object" ? m.donnees : {}) as Record<string, unknown>;
  if (d.pause_par !== "poste") return false;
  // Mise en pause par un autre poste du magasin : seul celui-là la relance
  if (typeof d.pause_poste === "string" && poste && d.pause_poste !== poste) return false;
  // « C'est réglé » : l'opticien l'a faite lui-même, elle ne repart jamais d'elle-même (sinon double envoi)
  if (d.reglee) return false;
  if (m.statut === STATUT_EN_PAUSE) return true;
  const r = (m.resultat && typeof m.resultat === "object" ? m.resultat : {}) as Record<string, unknown>;
  // Repli : seulement tant que la raison est encore celle de la pause (pas une interruption survenue après une reprise)
  return m.statut === "besoin_humain" && r.pause === "poste" && r.raison === RAISON_PAUSE_REPLI;
}

/** Arrêt du robot demandé depuis 30 s sans geste sûr atteint : il est fait depuis l'extérieur de la mission. */
export function arretAForcer(demande: { action: string; depuis: number } | null | undefined, maintenant: number): boolean {
  return !!demande && demande.action === "stop" && maintenant - demande.depuis >= DELAI_ARRET_MS;
}

type GesteLu = { t: string; operations: string[]; libelle: string; site: string };

/**
 * Arrêt fait depuis l'extérieur avant que la mission ait son état en mémoire (préparation, essais sans IA) : la reprise
 * est reconstruite depuis la mission enregistrée. Un geste qui engage noté depuis le début de cette exécution impose
 * une vérification avant de reprendre (on ne sait pas s'il a abouti).
 */
export function repriseDepuisLaMission(raison: string, mission: { donnees: unknown; journal: unknown }, debut: string): Reprise {
  const d = (mission.donnees && typeof mission.donnees === "object" ? mission.donnees : {}) as Record<string, unknown> & { reprise?: Partial<Reprise> };
  const avant = d.reprise && typeof d.reprise === "object" ? d.reprise : {};
  const journal = (Array.isArray(mission.journal) ? mission.journal : []) as Reprise["journal"];
  const faits = (Array.isArray(d.gestes_faits) ? d.gestes_faits : []).filter((g): g is GesteLu =>
    !!g && typeof g === "object" && typeof (g as GesteLu).t === "string" && Array.isArray((g as GesteLu).operations));
  const nouveaux = faits.filter((g) => g.t >= debut);
  const r = memoriserReprise(raison, {
    journal, telecharges: avant.telecharges ?? [], consignes: avant.consignes ?? [], sensibles: avant.sensibles ?? [],
    // Gestes d'avant une vérification de l'opticien (« J'ai vérifié, reprendre ») : déjà vérifiés, comme dans la mission
    tours: avant.tours ?? 0, gestes: [...(avant.verifiee ? [] : avant.gestes ?? []), ...nouveaux], du_logiciel: avant.du_logiciel,
  });
  return nouveaux.length ? { ...r, attente_verification: true } : r;
}

/**
 * Écrit la mise de côté, seulement si la mission est encore en travail et du magasin de la mission (jamais une mission
 * arrêtée par l'opticien entre-temps). « en_pause » refusé par la base : repli sur « besoin_humain ». Rend le statut
 * écrit, ou null si la mission n'était plus en travail ; une autre erreur est levée (la boucle du robot la traite alors
 * comme une interruption : vérification avant de reprendre).
 */
export async function ecrireMiseDeCote(
  db: SupabaseClient, mission: { id: string; owner_id: string }, maj: MiseDeCote,
  journal: unknown[], capture: string | null, maintenant: string,
): Promise<string | null> {
  const ecrire = (x: MiseDeCote) => db.from("missions").update({
    statut: x.statut, donnees: x.donnees, resultat: x.resultat, journal, ...(capture ? { capture } : {}), updated_at: maintenant,
  }).eq("id", mission.id).eq("owner_id", mission.owner_id).in("statut", STATUTS_EN_TRAVAIL).select("id");
  let ecrite = maj;
  let { data, error } = await ecrire(maj);
  if (error && estRefusDuStatut(error)) {
    ecrite = repliSansEnPause(maj);
    ({ data, error } = await ecrire(ecrite));
  }
  if (error) throw new Error(`Mission non mise de côté : ${error.message}`);
  return Array.isArray(data) && data.length ? ecrite.statut : null;
}

/**
 * Le poste reprend (« Reprendre » de Miya Desktop, ou robot redémarré) : les missions de ce magasin qu'il avait mises en
 * pause retournent dans la file avec ce qui est déjà fait (la marque de pause est retirée, la reprise gardée). Rend les
 * missions relancées.
 */
export async function relancerPausesDuPoste(db: SupabaseClient, ownerId: string, maintenant: string, poste?: string): Promise<string[]> {
  const { data, error } = await db.from("missions").select("id, type, titre, statut, dossier_id, created_at, updated_at, donnees, resultat")
    .eq("owner_id", ownerId).in("statut", [STATUT_EN_PAUSE, "besoin_humain"]).eq("donnees->>pause_par", "poste").limit(50);
  if (error) throw new Error(error.message);
  const missions = ((data ?? []) as (MissionDeListe & { donnees: unknown; resultat: unknown })[]).filter((m) => aRelancerParLePoste(m, poste));
  if (!missions.length) return [];
  // Réglée entre-temps (dossier allé plus loin, facture faite) : même règle que la fiche du dossier. Lecture impossible :
  // rien ne repart d'office, « Reprendre » reste possible sur le site.
  const reglees = await regleesDesMissions(db, ownerId, missions).catch(() => null);
  if (!reglees) return [];
  const relancees: string[] = [];
  for (const x of missions) {
    if (reglees.has(x.id)) continue;
    const { data: faite } = await db.from("missions").update({
      statut: "en_attente", donnees: donneesSansPause(x.donnees), resultat: resultatSansMarquePause(x.resultat ?? {}), updated_at: maintenant,
    })
      .eq("id", x.id).eq("owner_id", ownerId).eq("statut", x.statut).select("id");
    if (Array.isArray(faite) && faite.length) relancees.push(x.id);
  }
  return relancees;
}
