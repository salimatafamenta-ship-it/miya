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
// - un accord ne vaut ni commande ni facture : il fait seulement passer de « PEC à faire » à « Devis ».
import { ETAPE_LIBELLE } from "./dossiers";
import { preuveDeCommande } from "./accord-pec";

/** Où les faits sont retenus dans `dossiers.champs` (clé réservée, jamais un champ de la fiche). */
export const CLE_ETAPE_SUIVIE = "etape_suivie";
/** Rang des étapes que Miya peut faire avancer. Les autres (attente de document, payé, clos, sans suite) ne bougent pas. */
const RANG: Readonly<Record<string, number>> = { processus: 0, pec_a_faire: 1, devis: 2, commande: 3, a_facturer: 4, facture: 5, paye: 6 };
const MODIFIABLES = ["processus", "pec_a_faire", "devis", "commande", "a_facturer", "facture"];
const VUS_MAX = 100;

export type DemandeFait = { id: string; statut: string; numero_pec?: string | null; details?: unknown; updated_at?: string | null };
export type FactureFait = { id?: string | null; numero?: string | null; statut: string; details?: unknown; payee_le?: string | null };
export type FaitsDossier = {
  etape: string | null | undefined;
  champs: unknown;
  pecs?: readonly DemandeFait[];
  factures?: readonly FactureFait[];
};
/** Un fait du dossier : sa clé (pour ne le compter qu'une fois), l'étape qu'il permet, et ce qu'en lit l'opticien. */
export type Fait = { cle: string; etape: string; texte: string };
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

/** Les faits du dossier, dans l'ordre où ils se produisent d'habitude. */
export function faitsDuDossier(f: FaitsDossier): Fait[] {
  const champs = objet(f.champs);
  const faits: Fait[] = [];
  // Demandes de prise en charge : envoyée (sans doute sur l'envoi) ou accordée → « Devis » (comme « PEC envoyée » et
  // « Accord déjà reçu » à la création, lib/departs.ts). Un refus ne fait rien avancer.
  for (const p of f.pecs ?? []) {
    const d = objet(p.details);
    const n = texte(p.numero_pec);
    if (p.statut === "accordee") faits.push({ cle: `pec:${p.id}:accordee`, etape: "devis", texte: `prise en charge accordée${numero(n)}` });
    else if (p.statut === "envoyee" && d.etat_envoi !== "envoi_a_verifier") {
      faits.push({ cle: `pec:${p.id}:envoyee`, etape: "devis", texte: `prise en charge envoyée${numero(n)}${le(jour(d.etat_envoi_le ?? p.updated_at))}` });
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
    faits.push({ cle: "commande:recue", etape: "a_facturer", texte: `commande${numero(nCommande)} reçue${le(jour(champs.date_livraison))}` });
  }
  if (nCommande && !annulee) faits.push({ cle: `commande:n:${nCommande}`, etape: "commande", texte: `commande${numero(nCommande)}${chez} passée${le(dCommande)}` });
  else if (statutCommande === "commandee") faits.push({ cle: "commande:commandee", etape: "commande", texte: `commande${chez} passée${le(dCommande)}` });
  const reference = annulee ? null : preuveDeCommande(champs);
  if (reference) faits.push({ cle: `commande:suivi:${reference}`, etape: "commande", texte: `commande n° ${reference} confirmée dans le suivi de la vente` });
  // Facture : numéro lu dans le logiciel, ou facture du dossier réellement faite (envoyée, payée, numéro du logiciel)
  const nFacture = texte(champs.numero_facture);
  if (nFacture) faits.push({ cle: `facture:n:${nFacture}`, etape: "facture", texte: `facture${numero(nFacture)} faite${le(jour(champs.date_facture), "le")}` });
  for (const x of f.factures ?? []) {
    if (["brouillon", "annulee"].includes(x.statut)) continue;
    const d = objet(x.details);
    const n = texte(x.numero) || texte(d.numero_logiciel);
    const id = texte(x.id) || n;
    if (!id) continue;
    if (FACTURE_PARTIE.includes(x.statut) || d.envoi_mutuelle === "envoyee" || texte(d.numero_logiciel)) {
      faits.push({ cle: `facture:${id}`, etape: "facture", texte: `facture${numero(n)} ${FACTURE_PARTIE.includes(x.statut) || d.envoi_mutuelle === "envoyee" ? "envoyée" : "faite"}` });
    }
    if (x.statut === "payee") faits.push({ cle: `paiement:${id}`, etape: "paye", texte: `facture${numero(n)} payée${le(jour(x.payee_le))}` });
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
  // Le fait le plus avancé décide (le premier trouvé à rang égal)
  const meilleur = nouveaux.reduce((a, b) => (RANG[b.etape] > RANG[a.etape] ? b : a));
  const avance = RANG[meilleur.etape] > RANG[actuelle];
  const tous = [...vus, ...nouveaux.map((x) => x.cle)];
  return {
    etape: avance ? meilleur.etape : null,
    note: avance ? `Étape : ${ETAPE_LIBELLE[actuelle] ?? actuelle} → ${ETAPE_LIBELLE[meilleur.etape]} (${meilleur.texte}).` : null,
    vus: tous.slice(-VUS_MAX),
  };
}
