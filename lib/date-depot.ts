// La date de dépôt (ou d'envoi) d'une facture, dans la fiche du dossier (demande de l'opticienne, 24/12 : « c'est la
// date de facture qui fait foi pour le portail ; mais dès que l'opticien marque facturé, la date de dépôt ou la date
// d'envoi doit être dans le dossier »). Correction du 24/12, 01h00 : « c'est à partir de la date de dépôt qu'on fait le
// suivi de paiement ».
// UNE SEULE date de dépôt : celle enregistrée sur la facture (details.envoyee_le, au clic « Facturé sur X », à « Envoyée
// à la mutuelle », à l'envoi par Miya), d'où part l'échéance (envoiEnregistre, lib/facture-logiciel.ts). Le champ
// « Date de dépôt / d'envoi » de la fiche la reprend (le dépôt le plus récent du dossier, « d'après la facture
// enregistrée ») : rien n'est recopié dans dossiers.champs, donc rien ne se contredit, « Annuler » n'a rien à remettre,
// « Dupliquer » ne la recopie pas. L'opticien qui corrige ce champ corrige la date de dépôt de la facture : son
// échéance est recalculée avec la même règle (date de dépôt + délai de la fiche du portail, 30 jours sinon), et la
// conversation le dit (corrigerDateDepot).
// Fonctions pures et écriture relue (tests/date-depot.test.ts).
import type { SupabaseClient } from "@supabase/supabase-js";
import { CLE_SAISIES, saisieEnPlace, type ChampDossier } from "./champs-dossier";
import { ecrireSurChampsRelus } from "./champs-ecriture";
import { DELAI_PAIEMENT_JOURS, echeanceApresEnvoi, factureParPortailOpticien, jourParis, plateformeDeFacture } from "./facture-logiciel";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/** La clé du champ dans la table champs_dossier (migration 20270126_champ_date_depot.sql). */
export const CLE_DATE_DEPOT = "date_depot";
/** Le champ tel que la migration l'ajoute à la fiche du dossier (mêmes valeurs : tests/date-depot.test.ts). */
export const CHAMP_DATE_DEPOT: ChampDossier = {
  cle: CLE_DATE_DEPOT, nom: "Date de dépôt / d'envoi", type: "date", options: [], section: "facturation", types: ["tous"], ordre: 155,
  consigne: "Reprise toute seule de la facture déposée sur le portail ou envoyée à la mutuelle (« Facturé sur … », envoi) : ne la remplis jamais " +
    "toi-même, jamais avec une date lue dans un document. Jamais la date de la facture.",
  actif: true,
};

/** La date de dépôt ou d'envoi d'une facture (details.envoyee_le), et le mot qui va avec ; null si elle n'est pas partie. */
export function depotDeLaFacture(details: unknown): { date: string; mot: "Déposée" | "Envoyée"; ou: string } | null {
  const d = objet(details);
  const le = texte(d.envoyee_le).slice(0, 10);
  if (d.envoi_mutuelle !== "envoyee" || !JOUR.test(le)) return null;
  if (factureParPortailOpticien(d)) return { date: le, mot: "Déposée", ou: `sur ${plateformeDeFacture(d)}` };
  return { date: le, mot: "Envoyée", ou: "à la mutuelle" };
}

/** Une facture comptée pour la date de dépôt du dossier : ni préparée, ni annulée. */
const faite = (f: { statut?: string | null }) => !["brouillon", "annulee"].includes(String(f.statut ?? ""));
/** La date de dépôt la plus récente parmi ces factures (parties, ni préparées ni annulées), ou null. */
export const dernierDepot = (factures: readonly { statut?: string | null; details?: unknown }[]): string | null =>
  factures.filter(faite).map((f) => depotDeLaFacture(f.details)?.date ?? "").filter(Boolean).sort().pop() ?? null;

const jjmmaaaa = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
/** « Déposée sur Ociane Matmut le 24/12/2026 », « Envoyée à la mutuelle le 24/12/2026 », ou null. */
export function phraseDepot(details: unknown): string | null {
  const x = depotDeLaFacture(details);
  return x ? `${x.mot} ${x.ou} le ${jjmmaaaa(x.date)}` : null;
}

// ---------------------------------------------------------------------------
// Correction par l'opticien
// ---------------------------------------------------------------------------
type FactureDepot = { id: string; numero?: string | null; statut?: string | null; details?: unknown; echeance?: string | null };
export type CorrectionDepot =
  | { action: "rien" }
  | { action: "corriger"; factureId: string; numero: string; avant: string; date: string; echeance: string | null; portail: string | null }
  | { action: "refuser"; message: string };

/**
 * La date de dépôt que l'opticien vient de taper dans la fiche (AAAA-MM-JJ), appliquée à la facture déjà partie dont
 * le dépôt est le plus récent : sa date de dépôt (details.envoyee_le) et son échéance, recalculée avec la même règle
 * qu'au dépôt (date + délai de la fiche du portail, `delaiJours`, 30 jours sinon ; aucune échéance tant que le montant
 * est à compléter). Rien : même date, champ vidé (la date reprise de la facture reste). Refus : date à venir, facture
 * payée, aucune facture partie (le dépôt s'enregistre par « Facturé sur … », qui prend la date choisie ; une facture
 * laissée à Miya prend la date de son dépôt), ou date tapée AVANT ce dépôt (`tapeeLe`, l'heure de la saisie : le dépôt
 * enregistré ensuite, par Miya ou par l'opticien, est le vrai ; une vieille saisie ne l'écrase jamais).
 */
export function correctionDateDepot(factures: readonly FactureDepot[], date: string, o: {
  aujourdhui: string; delaiJours?: number | null; tapeeLe?: string | null;
}): CorrectionDepot {
  const jour = texte(date).slice(0, 10);
  if (!jour) return { action: "rien" };
  if (!JOUR.test(jour)) return { action: "refuser", message: "Date de dépôt illisible : écrivez-la JJ/MM/AAAA." };
  if (jour > o.aujourdhui) return { action: "refuser", message: "La date de dépôt ne peut pas être dans le futur." };
  const parties = factures.filter(faite).map((f) => ({ f, depot: depotDeLaFacture(f.details) })).filter((x) => !!x.depot)
    .sort((a, b) => b.depot!.date.localeCompare(a.depot!.date));
  if (!parties.length) {
    // Une facture laissée à Miya (envoi à faire, pas sur un portail où l'opticien facture lui-même) : c'est son dépôt
    // qui donnera la date, l'opticien n'a pas de « Facturé sur … » à cliquer
    const aMiya = factures.filter(faite).find((f) => objet(f.details).envoi_mutuelle === "a_faire" && !factureParPortailOpticien(f.details));
    const aLuiMeme = factures.filter(faite).some((f) => objet(f.details).envoi_mutuelle === "a_faire" && factureParPortailOpticien(f.details));
    if (aMiya && !aLuiMeme) {
      return { action: "refuser", message: `La facture n°${aMiya.numero ?? ""} n’est pas encore déposée : sa date de dépôt sera celle du dépôt fait par Miya ` +
        "(ou celle que vous noterez dans la partie Facturation). La date tapée n’est pas gardée." };
    }
    return { action: "refuser", message: "Aucune facture de ce dossier n’est encore déposée ni envoyée : cliquez « Facturé sur … » (ou « Envoyée à la mutuelle ») " +
      "dans la partie Facturation, avec la date du dépôt. La date de dépôt de la fiche vient de là." };
  }
  const { f, depot } = parties[0];
  if (depot!.date === jour) return { action: "rien" };
  // Tapée un jour d'avant le dépôt enregistré : la saisie date d'avant ce dépôt (un dépôt n'est jamais daté dans le
  // futur), elle ne le corrige pas
  const tapee = texte(o.tapeeLe);
  const jourTape = tapee && Number.isFinite(Date.parse(tapee)) ? jourParis(tapee) : "";
  if (jourTape && depot!.date > jourTape) {
    return { action: "refuser", message: `La date tapée le ${jjmmaaaa(jourTape)} n’est pas reportée : la facture n°${f.numero ?? ""} a été ` +
      `${depot!.mot === "Déposée" ? "déposée" : "envoyée"} ensuite, le ${jjmmaaaa(depot!.date)}. Le suivi du paiement part de cette date.` };
  }
  if (f.statut === "payee") return { action: "refuser", message: `La facture n°${f.numero ?? ""} est déjà payée : sa date de dépôt ne change plus.` };
  const d = objet(f.details);
  const delai = o.delaiJours && o.delaiJours > 0 ? o.delaiJours : DELAI_PAIEMENT_JOURS;
  return { action: "corriger", factureId: f.id, numero: String(f.numero ?? ""), avant: depot!.date, date: jour,
    echeance: d.montant_a_completer === true ? null : echeanceApresEnvoi(jour, delai), portail: factureParPortailOpticien(d) ? plateformeDeFacture(d) : null };
}

/** La phrase de la conversation après une correction de la date de dépôt. */
export const noteCorrectionDepot = (c: Extract<CorrectionDepot, { action: "corriger" }>) =>
  `Date de dépôt de la facture n°${c.numero} corrigée par l’opticien : ${c.portail ? `déposée sur ${c.portail}` : "envoyée"} le ${jjmmaaaa(c.date)} ` +
  `(au lieu du ${jjmmaaaa(c.avant)}).${c.echeance ? ` Le suivi du paiement part de cette date : échéance le ${jjmmaaaa(c.echeance)}.` : ""}`;

/**
 * Applique la date de dépôt tapée par l'opticien dans la fiche du dossier `dossierId` (magasin `ownerId`) à la facture
 * déjà partie (correctionDateDepot) : sa date de dépôt et son échéance changent (écriture seulement si elle est toujours
 * « partie » avec la même date), la conversation le dit, puis la saisie de la fiche est retirée (la fiche reprend la
 * date de la facture : une seule date de dépôt). `delaiDe` : le délai de paiement de la fiche du
 * portail de la facture (null : 30 jours). `tapeeLe` : l'heure de la saisie (une saisie d'avant le dépôt est refusée).
 * Refus (date à venir, facture payée, rien de déposé, saisie d'avant le dépôt) ou même date que la facture : la saisie
 * quitte aussi la fiche (elle n'y reste jamais en attente, pour écraser plus tard le vrai dépôt fait par Miya ou noté
 * par l'opticien) ; un refus est écrit une fois dans la conversation. Rend le message pour l'opticien, ou null s'il
 * n'y a rien à faire.
 */
export async function corrigerDateDepot(db: SupabaseClient, ownerId: string, dossierId: string, date: string, o: {
  aujourdhui: string; delaiDe?: (details: unknown) => Promise<number | null>; tapeeLe?: string | null;
}): Promise<{ ok: boolean; message: string } | null> {
  const { data: factures, error } = await db.from("factures").select("id, numero, statut, details, echeance").eq("owner_id", ownerId).eq("dossier_id", dossierId);
  if (error) return { ok: false, message: "La date de dépôt n’a pas pu être reportée sur la facture : réessayez dans un instant." };
  const lues = (factures ?? []) as FactureDepot[];
  const premiere = correctionDateDepot(lues, date, { aujourdhui: o.aujourdhui, tapeeLe: o.tapeeLe });
  const jour = texte(date).slice(0, 10);
  if (premiere.action === "rien") {
    // Même date que la facture : la fiche reprend celle de la facture (rien d'autre ne change)
    if (JOUR.test(jour)) await retirerSaisieDepot(db, ownerId, dossierId, jour);
    return null;
  }
  if (premiere.action === "refuser") {
    // La saisie refusée quitte la fiche : la date affichée reste celle de la facture (ou rien tant qu'elle n'est pas partie)
    if (JOUR.test(jour) && await retirerSaisieDepot(db, ownerId, dossierId, jour)) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
        texte: `Date de dépôt tapée dans la fiche (${jjmmaaaa(jour)}) non reportée : ${premiere.message}` });
    }
    return { ok: false, message: premiere.message };
  }
  const cible = lues.find((f) => f.id === premiere.factureId)!;
  const delai = o.delaiDe && premiere.portail ? await o.delaiDe(cible.details).catch(() => null) : null;
  const c = correctionDateDepot(lues, date, { aujourdhui: o.aujourdhui, delaiJours: delai, tapeeLe: o.tapeeLe });
  if (c.action !== "corriger") return null;
  const { data: faite } = await db.from("factures").update({ details: { ...objet(cible.details), envoyee_le: c.date }, echeance: c.echeance })
    .eq("id", c.factureId).eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("details->>envoi_mutuelle", "envoyee").eq("details->>envoyee_le", c.avant).select("id");
  if (!faite?.length) return { ok: false, message: "La facture vient de changer : rechargez la page, puis corrigez de nouveau la date de dépôt." };
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: noteCorrectionDepot(c) });
  await retirerSaisieDepot(db, ownerId, dossierId, c.date);
  return { ok: true, message: noteCorrectionDepot(c) };
}

/**
 * La saisie de l'opticien dans le champ, une fois reportée sur la facture : retirée des champs avec sa marque
 * (seulement si elle porte encore cette date), pour que la fiche reprenne la date de la facture (une case vidée par
 * l'opticien, elle, garde sa marque et reste vide). La correction reste écrite dans la conversation.
 */
export function champsSansSaisieDepot(champs: unknown, date: string): Record<string, unknown> | null {
  const avant = objet(champs);
  if (texte(avant[CLE_DATE_DEPOT]).slice(0, 10) !== date) return null;
  const suite: Record<string, unknown> = { ...avant };
  delete suite[CLE_DATE_DEPOT];
  const saisies = { ...objet(suite[CLE_SAISIES]) };
  if (CLE_DATE_DEPOT in saisies) {
    delete saisies[CLE_DATE_DEPOT];
    if (Object.keys(saisies).length) suite[CLE_SAISIES] = saisies; else delete suite[CLE_SAISIES];
  }
  return suite;
}
/** Rend vrai seulement si la saisie vient d'être retirée (pas si elle n'était plus là : rien n'est écrit deux fois). */
async function retirerSaisieDepot(db: SupabaseClient, ownerId: string, dossierId: string, date: string): Promise<boolean> {
  const r = await ecrireSurChampsRelus(db, ownerId, dossierId, (champs) => {
    const suite = champsSansSaisieDepot(champs, date);
    return { maj: suite ? { champs: suite } : null, resultat: null };
  });
  return r.ok && r.ecrit;
}

/**
 * La date tapée par l'opticien dans le champ, encore à reporter sur la facture (saisie en place, non vide), avec
 * l'heure de la saisie (`le`), ou null. Une valeur écrite dans le champ par une version d'avant (au clic) n'est pas une
 * saisie : la fiche montre la reprise.
 */
export function saisieDateDepot(champs: unknown): { date: string; le: string } | null {
  const s = saisieEnPlace(champs, CLE_DATE_DEPOT);
  const v = texte(objet(champs)[CLE_DATE_DEPOT]).slice(0, 10);
  return s && v && JOUR.test(v) ? { date: v, le: s.le } : null;
}
/** La date seule de saisieDateDepot. */
export const dateDepotTapee = (champs: unknown): string | null => saisieDateDepot(champs)?.date ?? null;
