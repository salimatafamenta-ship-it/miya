// L'étape du dossier suit ce qui a été fait : à partir des faits enregistrés (demande de prise en charge envoyée ou
// accordée, commande passée ou reçue, facture faite, paiement), Miya propose l'étape. Appliquée par le robot après
// chaque mission et chaque « noter_dossier » (lib/robot-champs.ts). Fonction pure, testée dans tests/etape-suivie.test.ts.
//
// Règles :
// - elle ne fait qu'AVANCER, et ne touche jamais un dossier « Clos », « Sans suite », « Payé » ni « En attente de
//   document » (ce dernier revient à son étape d'avant quand le document arrive, lib/attente.ts) ;
// - chaque fait n'est compté qu'une fois (`champs.etape_suivie.vus`) : si l'opticien remet le dossier à une étape
//   d'avant, le même fait ne le fait plus avancer, seul un fait nouveau le peut ;
// - elle ne lit que des faits enregistrés (demandes, champs du dossier, factures), jamais le statut d'une mission :
//   une mission en échec ou « réglée » ne prouve rien. Comme l'étape ne recule jamais, une mission que l'étape du
//   dossier a réglée (lib/fiche-dossier.ts, missionReglee) le reste ;
// - un accord ne vaut ni commande ni facture : il fait seulement passer de « PEC à faire » à « Devis » ;
// - un fait déjà là quand l'opticien a changé l'étape à la main ne la fait pas bouger (il est compté sans faire
//   avancer) : son choix est respecté, même sur un dossier d'avant cette règle. Seul un fait plus récent le peut.
import { ETAPE_LIBELLE } from "./dossiers";
import { preuveDeCommande } from "./accord-pec";

/** Où les faits sont retenus dans `dossiers.champs` (clé réservée, jamais un champ de la fiche). */
export const CLE_ETAPE_SUIVIE = "etape_suivie";
/** Rang des étapes que Miya peut faire avancer. Les autres (attente de document, payé, clos, sans suite) ne bougent pas. */
const RANG: Readonly<Record<string, number>> = { processus: 0, pec_a_faire: 1, devis: 2, commande: 3, a_facturer: 4, facture: 5, paye: 6 };
const MODIFIABLES = ["processus", "pec_a_faire", "devis", "commande", "a_facturer", "facture"];
const VUS_MAX = 100;

export type DemandeFait = { id: string; statut: string; numero_pec?: string | null; details?: unknown; updated_at?: string | null };
/**
 * Une facture du dossier (table `factures`, qui n'a pas de date de mise à jour : elle est datée par `created_at`,
 * ou par la date d'envoi notée dans ses détails). `payee_le` et `paiement_le` viennent de son dernier paiement
 * (table `paiements` : date du paiement, et quand il a été enregistré).
 */
export type FactureFait = {
  id?: string | null; numero?: string | null; statut: string; details?: unknown; created_at?: string | null;
  payee_le?: string | null; paiement_le?: string | null;
};
export type FaitsDossier = {
  etape: string | null | undefined;
  champs: unknown;
  pecs?: readonly DemandeFait[];
  factures?: readonly FactureFait[];
  /** Date (ISO) du dernier changement d'étape fait à la main par l'opticien, s'il y en a un. */
  changementManuel?: string | null;
};
/**
 * Un fait du dossier : sa clé (pour ne le compter qu'une fois), l'étape qu'il permet, ce qu'en lit l'opticien, et
 * quand il a été enregistré, si on le sait (demande, facture, champ noté par Miya ou saisi par l'opticien).
 */
export type Fait = { cle: string; etape: string; texte: string; date?: string };
export type EtapeSuivie = {
  /** La nouvelle étape, ou null si le dossier ne bouge pas. */
  etape: string | null;
  /** La phrase pour la conversation (« Étape : PEC à faire → Commandé (commande n° … passée le …) »), ou null. */
  note: string | null;
  /** Les faits déjà comptés, à garder dans `champs.etape_suivie.vus`. */
  vus: string[];
};

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
/** « 2027-01-05 » ou « 2027-01-05T10:00:00Z » → « 05/01/2027 » ; autre chose → vide. */
function jour(v: unknown): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(texte(v));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}
const numero = (n: string) => (n ? ` n° ${n}` : "");
const le = (d: string, mot = "le") => (d ? ` ${mot} ${d}` : "");

/** Statuts d'une facture qui ne viennent que d'un envoi fait (même liste que lib/fiche-dossier.ts). */
const FACTURE_PARTIE = ["envoyee", "payee", "payee_partiel", "en_retard"];

const instant = (v: unknown) => { const t = Date.parse(texte(v)); return Number.isNaN(t) ? null : t; };
/** Quand un champ a été rempli pour la dernière fois : noté par Miya (historique) ou saisi par l'opticien ; vide si on ne sait pas. */
function dateDuChamp(champs: Record<string, unknown>, cle: string): string {
  const dates = [
    ...(Array.isArray(champs.historique_champs) ? champs.historique_champs : []).map(objet).filter((h) => h.cle === cle && !h.gardee).map((h) => texte(h.le)),
    texte(objet(objet(champs.saisies_opticien)[cle]).le),
  ].filter((d) => instant(d) !== null);
  return dates.sort((a, b) => instant(a)! - instant(b)!).pop() ?? "";
}
const avecDate = (x: Fait, d: unknown): Fait => (instant(d) !== null ? { ...x, date: texte(d) } : x);

/** Les faits du dossier, dans l'ordre où ils se produisent d'habitude. */
export function faitsDuDossier(f: FaitsDossier): Fait[] {
  const champs = objet(f.champs);
  const faits: Fait[] = [];
  const pousser = (x: Fait, d?: unknown) => { faits.push(avecDate(x, d)); };
  // Demandes de prise en charge : envoyée (sans doute sur l'envoi) ou accordée → « Devis » (comme « PEC envoyée » et
  // « Accord déjà reçu » à la création, lib/departs.ts). Un refus ne fait rien avancer.
  for (const p of f.pecs ?? []) {
    const d = objet(p.details);
    const n = texte(p.numero_pec);
    if (p.statut === "accordee") pousser({ cle: `pec:${p.id}:accordee`, etape: "devis", texte: `prise en charge accordée${numero(n)}` }, p.updated_at);
    else if (p.statut === "envoyee" && d.etat_envoi !== "envoi_a_verifier") {
      pousser({ cle: `pec:${p.id}:envoyee`, etape: "devis", texte: `prise en charge envoyée${numero(n)}${le(jour(d.etat_envoi_le ?? p.updated_at))}` }, p.updated_at);
    }
  }
  // Commande : numéro, statut, ou référence confirmée dans le suivi de la vente
  const statutCommande = sansAccent(texte(champs.statut_commande));
  const nCommande = texte(champs.numero_commande);
  const dCommande = jour(champs.date_commande);
  const fournisseur = texte(champs.fournisseur);
  const chez = fournisseur ? ` chez ${fournisseur}` : "";
  const annulee = ["annulee", "a commander"].includes(statutCommande);
  if (statutCommande === "recue") {
    pousser({ cle: "commande:recue", etape: "a_facturer", texte: `commande${numero(nCommande)} reçue${le(jour(champs.date_livraison))}` }, dateDuChamp(champs, "statut_commande"));
  }
  if (nCommande && !annulee) pousser({ cle: `commande:n:${nCommande}`, etape: "commande", texte: `commande${numero(nCommande)}${chez} passée${le(dCommande)}` }, dateDuChamp(champs, "numero_commande"));
  else if (statutCommande === "commandee") pousser({ cle: "commande:commandee", etape: "commande", texte: `commande${chez} passée${le(dCommande)}` }, dateDuChamp(champs, "statut_commande"));
  const reference = annulee ? null : preuveDeCommande(champs);
  if (reference) faits.push({ cle: `commande:suivi:${reference}`, etape: "commande", texte: `commande n° ${reference} confirmée dans le suivi de la vente` });
  // Facture : numéro lu dans le logiciel, ou facture du dossier réellement faite (envoyée, payée, numéro du logiciel)
  const nFacture = texte(champs.numero_facture);
  if (nFacture) pousser({ cle: `facture:n:${nFacture}`, etape: "facture", texte: `facture${numero(nFacture)} faite${le(jour(champs.date_facture), "le")}` }, dateDuChamp(champs, "numero_facture"));
  for (const x of f.factures ?? []) {
    if (["brouillon", "annulee"].includes(x.statut)) continue;
    const d = objet(x.details);
    const n = texte(x.numero) || texte(d.numero_logiciel);
    const id = texte(x.id) || n;
    if (!id) continue;
    if (FACTURE_PARTIE.includes(x.statut) || d.envoi_mutuelle === "envoyee" || texte(d.numero_logiciel)) {
      // Datée par la plus récente des dates connues : enregistrement de la facture, envoi noté par l'opticien
      const quand = [x.created_at, d.envoyee_le].filter((v) => instant(v) !== null).sort((a, b) => instant(a)! - instant(b)!).pop();
      pousser({ cle: `facture:${id}`, etape: "facture", texte: `facture${numero(n)} ${FACTURE_PARTIE.includes(x.statut) || d.envoi_mutuelle === "envoyee" ? "envoyée" : "faite"}` }, quand);
    }
    if (x.statut === "payee") pousser({ cle: `paiement:${id}`, etape: "paye", texte: `facture${numero(n)} payée${le(jour(x.payee_le))}` }, x.paiement_le ?? x.payee_le);
  }
  return faits;
}

/** Les faits déjà comptés pour ce dossier. */
export function faitsVus(champs: unknown): string[] {
  const v = objet(objet(champs)[CLE_ETAPE_SUIVIE]).vus;
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

/**
 * L'étape que les faits nouveaux du dossier permettent. null : rien de nouveau, ou étape qui ne se modifie pas
 * (rien à écrire). Sinon : la nouvelle étape (ou null si le dossier est déjà aussi loin), la phrase de la conversation,
 * et la liste des faits comptés (les nouveaux y entrent même quand l'étape ne bouge pas : ils ne compteront plus).
 */
export function etapeSelonFaits(f: FaitsDossier): EtapeSuivie | null {
  const actuelle = texte(f.etape);
  if (!MODIFIABLES.includes(actuelle)) return null;
  const vus = faitsVus(f.champs);
  const deja = new Set(vus);
  const nouveaux = faitsDuDossier(f).filter((x) => !deja.has(x.cle));
  if (!nouveaux.length) return null;
  const tous = [...vus, ...nouveaux.map((x) => x.cle)];
  // L'opticien a changé l'étape à la main : un fait déjà là à ce moment ne revient pas sur son choix. Sans date
  // connue, un fait est pris pour ancien si ce changement est plus récent que le dernier passage de Miya.
  const manuel = instant(f.changementManuel);
  const dernierPassage = instant(objet(objet(f.champs)[CLE_ETAPE_SUIVIE]).le);
  const ancien = (x: Fait) => manuel !== null &&
    (x.date ? instant(x.date)! <= manuel : dernierPassage === null || manuel > dernierPassage);
  const comptes = nouveaux.filter((x) => !ancien(x));
  if (!comptes.length) return { etape: null, note: null, vus: tous.slice(-VUS_MAX) };
  // Le fait le plus avancé décide (le premier trouvé à rang égal)
  const meilleur = comptes.reduce((a, b) => (RANG[b.etape] > RANG[a.etape] ? b : a));
  const avance = RANG[meilleur.etape] > RANG[actuelle];
  return {
    etape: avance ? meilleur.etape : null,
    note: avance ? `Étape : ${ETAPE_LIBELLE[actuelle] ?? actuelle} → ${ETAPE_LIBELLE[meilleur.etape]} (${meilleur.texte}).` : null,
    vus: tous.slice(-VUS_MAX),
  };
}
