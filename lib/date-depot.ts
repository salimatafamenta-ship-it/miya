// La date de dépôt (ou d'envoi) d'une facture, dans la fiche du dossier (demande de l'opticienne, 24/12 : « c'est la
// date de facture qui fait foi pour le portail ; mais dès que l'opticien marque facturé, la date de dépôt ou la date
// d'envoi doit être dans le dossier »). Correction du 24/12, 01h00 : « c'est à partir de la date de dépôt qu'on fait le
// suivi de paiement » : l'échéance reste calculée à partir de details.envoyee_le de la facture (envoiEnregistre,
// lib/facture-logiciel.ts), ce module ne la touche pas. Le champ du dossier dit la date à l'opticien et se corrige
// comme les autres ; le corriger ne recalcule aucune échéance.
// Fonctions pures et écriture relue (tests/date-depot.test.ts) ; appelée par enregistrerEnvoiFacture et
// annulerEnvoiPortail (lib/facturer-chaine-serveur.ts), partagées par « Facturé sur X », « Envoyée à la mutuelle » et,
// à la fusion, l'envoi par Miya.
import type { SupabaseClient } from "@supabase/supabase-js";
import { depasserSaisie, saisieEnPlace, saisieOpticien, type ChampDossier } from "./champs-dossier";
import { ecrireSurChampsRelus } from "./champs-ecriture";
import { factureParPortailOpticien, plateformeDeFacture } from "./facture-logiciel";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** La clé du champ dans dossiers.champs (et dans la table champs_dossier, migration 20270126_champ_date_depot.sql). */
export const CLE_DATE_DEPOT = "date_depot";
/** Le champ tel que la migration l'ajoute à la fiche du dossier (mêmes valeurs : tests/date-depot.test.ts). */
export const CHAMP_DATE_DEPOT: ChampDossier = {
  cle: CLE_DATE_DEPOT, nom: "Date de dépôt / d'envoi", type: "date", options: [], section: "facturation", types: ["tous"], ordre: 155,
  consigne: "La date à laquelle la facture a été déposée sur le portail de la plateforme ou envoyée à la mutuelle (e-mail, envoi par Miya). " +
    "Remplie toute seule au clic « Facturé sur … » ou à l'envoi. Jamais la date de la facture.",
  actif: true,
};

/**
 * Les champs du dossier avec la date de dépôt ou d'envoi (AAAA-MM-JJ) que l'opticien vient d'enregistrer : c'est un fait
 * nouveau (le dépôt d'aujourd'hui), il remplace la valeur d'avant ; une saisie de l'opticien encore en place est notée
 * « dépassée » (elle reste dans l'historique de ses saisies). Un dossier à plusieurs factures garde la date du dépôt le
 * plus récent. null : rien à écrire (même date, date plus ancienne, ou date illisible).
 */
export function champsAvecDateDepot(champs: unknown, date: string, quand: Date): Record<string, unknown> | null {
  if (!JOUR.test(date)) return null;
  const avant = objet(champs);
  const actuelle = texte(avant[CLE_DATE_DEPOT]);
  if (actuelle === date || (JOUR.test(actuelle) && actuelle > date)) return null;
  // La saisie de l'opticien encore en place est notée dépassée (avant d'écrire la nouvelle date)
  const suite: Record<string, unknown> = { ...avant };
  depasserSaisie(suite, CLE_DATE_DEPOT, quand);
  suite[CLE_DATE_DEPOT] = date;
  return suite;
}

/**
 * « Annuler » juste après « Facturé sur X » : la date écrite par ce clic est retirée, seulement si elle est encore là
 * telle quelle et que l'opticien ne l'a pas saisie lui-même depuis ; `remplacement` : la date de dépôt d'une autre
 * facture du dossier déjà partie (elle reprend sa place). null : rien à changer.
 */
export function champsSansDateDepot(champs: unknown, date: string, remplacement: string | null = null): Record<string, unknown> | null {
  const avant = objet(champs);
  if (!JOUR.test(date) || texte(avant[CLE_DATE_DEPOT]) !== date || saisieEnPlace(avant, CLE_DATE_DEPOT)) return null;
  const { [CLE_DATE_DEPOT]: _d, ...reste } = avant;
  return remplacement && JOUR.test(remplacement) ? { ...reste, [CLE_DATE_DEPOT]: remplacement } : reste;
}
/** La date de dépôt la plus récente parmi ces factures (déjà parties), ou null. */
export const dernierDepot = (factures: readonly { details?: unknown }[]): string | null =>
  factures.map((f) => depotDeLaFacture(f.details)?.date ?? "").filter(Boolean).sort().pop() ?? null;

/** La date de dépôt ou d'envoi d'une facture (details.envoyee_le), et le mot qui va avec ; null si elle n'est pas partie. */
export function depotDeLaFacture(details: unknown): { date: string; mot: "Déposée" | "Envoyée"; ou: string } | null {
  const d = objet(details);
  const le = texte(d.envoyee_le).slice(0, 10);
  if (d.envoi_mutuelle !== "envoyee" || !JOUR.test(le)) return null;
  if (factureParPortailOpticien(d)) return { date: le, mot: "Déposée", ou: `sur ${plateformeDeFacture(d)}` };
  return { date: le, mot: "Envoyée", ou: "à la mutuelle" };
}

const jjmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** « Déposée sur Ociane Matmut le 24/12/2026 », « Envoyée à la mutuelle le 24/12/2026 », ou null. */
export function phraseDepot(details: unknown): string | null {
  const x = depotDeLaFacture(details);
  return x ? `${x.mot} ${x.ou} le ${jjmmaaaa(x.date)}` : null;
}
/** La valeur reprise par la fiche du dossier quand le champ est vide et sans saisie de l'opticien (complementsChamps). */
export const dateDepotReprise = (champs: unknown, details: unknown): string | null =>
  !texte(objet(champs)[CLE_DATE_DEPOT]) && !saisieOpticien(champs, CLE_DATE_DEPOT) ? depotDeLaFacture(details)?.date ?? null : null;

/**
 * Écrit la date de dépôt ou d'envoi dans la fiche du dossier du magasin `ownerId` (relu juste avant, écrit seulement
 * s'il n'a pas bougé : ecrireSurChampsRelus). true si la date est écrite (ou déjà là).
 */
export async function ecrireDateDepot(db: SupabaseClient, ownerId: string, dossierId: string, date: string, quand = new Date()): Promise<boolean> {
  const r = await ecrireSurChampsRelus(db, ownerId, dossierId, (champs) => {
    const suite = champsAvecDateDepot(champs, date, quand);
    return { maj: suite ? { champs: suite } : null, resultat: null };
  });
  return r.ok;
}

/**
 * « Annuler » juste après « Facturé sur X » : la date écrite par ce clic quitte la fiche (si personne ne l'a changée) ;
 * celle d'une autre facture du dossier déjà partie reprend sa place (`sauf` : la facture annulée).
 */
export async function retirerDateDepot(db: SupabaseClient, ownerId: string, dossierId: string, date: string, sauf: string): Promise<boolean> {
  const { data: autres } = await db.from("factures").select("id, details").eq("owner_id", ownerId).eq("dossier_id", dossierId).neq("id", sauf);
  const remplacement = dernierDepot((autres ?? []) as { details?: unknown }[]);
  const r = await ecrireSurChampsRelus(db, ownerId, dossierId, (champs) => {
    const suite = champsSansDateDepot(champs, date, remplacement);
    return { maj: suite ? { champs: suite } : null, resultat: null };
  });
  return r.ok;
}
