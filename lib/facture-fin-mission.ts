// Facture enregistrée dans Miya dès la fin de la mission de facturation (demande de l'opticienne du 23/12 : « dès
// qu'elle a fait sa facturation sur le logiciel, Miya met la facture dans Miya, remplit les champs et met directement
// le dossier dans "À facturer sur les plateformes" »).
// Avant, la ligne « factures » n'était créée qu'à l'ouverture de la fiche du dossier, de « À facturer sur les
// plateformes » (et de son PDF), ou au passage de app/api/cron : la pastille du menu et l'étape de la liste « Dossiers »
// restaient en retard tant que personne n'ouvrait ces pages. Ces passages restent, en secours.
//
// Pourquoi le robot appelle lui-même confirmerFacturesEmises (lib/facture-emission.ts) plutôt qu'une route du site :
// - les droits suffisent dans les deux modes du robot. Robot du magasin (jumelé) : sa session est celle du compte du
//   magasin (app/api/robot/session, règles RLS), la même que celle avec laquelle la fiche du dossier fait déjà ce
//   passage à chaque ouverture. Robot cloud : client à clé serveur, et chaque lecture et écriture est limitée au
//   magasin et au dossier de la mission (`ownerId` et `dossierId` toujours donnés, jamais null) ;
// - une route sous app/api/robot/ ne servirait qu'au robot jumelé (le robot cloud n'a pas de jeton de jumelage) et
//   ajouterait une porte d'écriture à protéger, pour exactement la même fonction ;
// - aucune nouvelle règle : la même fonction, les mêmes contrôles (numéro du logiciel, facture déjà connue, facture
//   préparée qui attend son numéro, clé unique magasin + numéro), que le site appelle encore à l'ouverture des pages
//   et au passage de app/api/cron : deux passages n'enregistrent qu'une facture ;
// - le paquet du robot reste sans module « server-only » ni Next (contrôlé par tests/facture-fin-mission.test.ts).
// Effet seulement une fois le robot à jour : robot du magasin à sa mise à jour automatique après la prochaine mise en
// ligne du site (public/robot), robot cloud à son prochain déploiement.
// Testé dans tests/facture-fin-mission.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmerFacturesEmises } from "./facture-emission";
import { numeroFactureDeMission, STATUTS_FACTURE_RETROUVEE, type MissionAFacturer } from "./facture-logiciel";

/** Attente maximale de l'enregistrement en fin de mission : au-delà, le robot passe à la suite (secours : les pages, app/api/cron). */
export const DELAI_FACTURE_FIN_MS = 10_000;

/** La mission telle que le robot vient de l'écrire : statut et compte rendu (`resultat`) de fin. */
export type MissionFinie = MissionAFacturer & {
  owner_id: string; dossier_id: string | null; statut: string; resultat?: unknown;
  /** `donnees.numero` : la référence Miya d'une facture préparée (jamais prise pour le n° du logiciel). */
  numero?: string | null;
};

/**
 * Faut-il enregistrer la facture dès la fin de cette mission ? Mêmes règles que retrouverFacturesLogiciel et
 * facturesAEmettre, rien de plus : une mission de facturation (estMissionFacturation) d'un dossier, terminée ou arrêtée
 * avec son compte rendu (« terminee », « echec », « besoin_humain » ; jamais annulée par l'opticien ni en cours), qui
 * rend un n° de facture du logiciel (numeroFactureDeMission : ni la référence Miya, ni un n° de prise en charge ou de
 * commande, rien quand rien n'est parti). Sans numéro, il n'y a rien à enregistrer : aucune lecture n'est faite.
 */
export function factureAEnregistrerEnFin(m: MissionFinie): boolean {
  if (!m.owner_id || !m.dossier_id || !STATUTS_FACTURE_RETROUVEE.includes(m.statut)) return false;
  return numeroFactureDeMission(m) !== null;
}

/**
 * Fin d'une mission : enregistre la facture du dossier de la mission, dans son magasin seulement
 * (confirmerFacturesEmises(db, magasin, dossier)), si factureAEnregistrerEnFin le permet. Ne lève jamais d'erreur et
 * n'attend pas plus de `delaiMs` : la fin de mission n'en dépend pas. Rend le nombre de factures enregistrées ou
 * émises, 0 quand il n'y avait rien à faire, null en cas d'erreur ou de délai dépassé (les passages de secours
 * s'en chargeront).
 */
export async function enregistrerFactureEnFin(db: SupabaseClient, m: MissionFinie, delaiMs: number = DELAI_FACTURE_FIN_MS): Promise<number | null> {
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  try {
    // Magasin et dossier toujours donnés : sans eux, confirmerFacturesEmises passerait sur tous les dossiers (ou tous
    // les magasins avec la clé serveur du robot cloud)
    const { owner_id: magasin, dossier_id: dossier } = m;
    if (!magasin || !dossier || !factureAEnregistrerEnFin(m)) return 0;
    // Minuteur laissé actif (pas de `unref`) : c'est lui qui garde Node en vie jusqu'à la réponse ou au délai, même
    // quand plus rien d'autre n'est en attente ; il ne retient jamais le robot, il est effacé dans le `finally`
    const delai = new Promise<null>((fin) => {
      minuteur = setTimeout(() => fin(null), delaiMs);
    });
    const passage = confirmerFacturesEmises(db, magasin, dossier).catch(() => null);
    return await Promise.race([passage, delai]);
  } catch {
    return null;
  } finally {
    if (minuteur) clearTimeout(minuteur);
  }
}
