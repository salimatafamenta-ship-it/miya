// Ordonnances temporaires (lib/jobs.ts, ordonnancesTemporaires) : d'habitude supprimées de Miya une fois scannées dans
// le logiciel du magasin, ou au bout de 5 jours. Quand le dossier a une facture « à facturer par vous sur X » (étape 2
// pas faite) et que la page « À facturer sur les plateformes » demanderait l'ordonnance parmi les pièces à déposer
// (même décision : lib/facturer-chaine.ts, regleDeLaLigne), l'ordonnance est gardée jusqu'au clic « Facturé sur X », puis
// supprimée comme d'habitude. Rien d'autre n'est gardé plus longtemps.
// Fonctions pures, testées dans tests/ordonnance-portail.test.ts.
import { factureParPortailOpticien, plateformeDeFacture } from "./facture-logiciel";
import { ficheIdDeRegle, regleFacturationPortail, type CarteFacturationPortail } from "./facturation-portail";
import { nomsDuDossier, type PecMission } from "./contexte-dossier";
import { CLE_PIECES_PORTAIL, mutuelleDuDossier, piecesAttendues, regleDeLaLigne, type FichePortail, type RegleLigne } from "./facturer-chaine";

/** Clé de « Pièces à déposer » dans les réponses d'une fiche (La norme, plateformes et mutuelles). */
export { CLE_PIECES_PORTAIL };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Les fiches de La norme, qu'elles viennent de chargerFichesPortail (FichePortail) ou de chargerFacturationPortail
 * (cartes du catalogue) : la même forme pour la décision.
 */
export function commeFiches(liste: readonly (FichePortail | CarteFacturationPortail)[]): FichePortail[] {
  return liste.flatMap((x): FichePortail[] => {
    if ("genre" in x && (x.genre === "plateforme" || x.genre === "mutuelle")) return [x as FichePortail];
    const c = x as CarteFacturationPortail;
    const nom = texte(c.nom);
    if (!nom) return [];
    if (c.plateforme_id) return [{ id: `p:${c.plateforme_id}`, genre: "plateforme", nom, reponses: objet(c.reponses) }];
    if (c.mutuelle_id) return [{ id: `m:${c.mutuelle_id}`, genre: "mutuelle", nom, reponses: objet(c.reponses) }];
    return [];
  });
}

/** La règle de la ligne demande-t-elle une ordonnance (« Ordonnance de chaque équipement facturé », « Ordonnance »…) ? */
export const regleDemandeOrdonnance = (r: Pick<RegleLigne, "pieces">) => piecesAttendues(r.pieces, []).some((p) => p.genre === "Ordonnance");

/**
 * Le portail `plateforme` demande-t-il l'ordonnance pour ce dossier ? Exactement ce que la page montre : la fiche du
 * portail (« Pièces à déposer », ou les pièces habituelles si la fiche ne dit encore ni quoi saisir ni quoi déposer),
 * plus les pièces que la fiche de la mutuelle du dossier ajoute. Une fiche qui ne règle que des informations à saisir
 * (Mercer) ne demande aucune pièce. Portail inconnu : les pièces habituelles (l'ordonnance en fait partie). Catalogue
 * illisible (null) : oui, rien n'est supprimé sur la foi d'une lecture manquée.
 */
export function ficheDemandeOrdonnance(
  plateforme: string, fiches: readonly (FichePortail | CarteFacturationPortail)[] | null | undefined,
  o: { ficheId?: string | null; mutuelle?: string | null } = {},
): boolean {
  if (!fiches) return true;
  return regleDemandeOrdonnance(regleDeLaLigne({ nom: plateforme, ficheId: o.ficheId ?? null }, o.mutuelle ?? null, commeFiches(fiches)));
}

export type FacturePortailLue = { owner_id?: string | null; dossier_id?: string | null; statut: string; details?: unknown };
/** Un dossier lu pour la garde (même magasin) : ses champs (mutuelle, plateforme) et son étape. */
export type DossierOrdonnance = { id: string; owner_id?: string | null; champs?: unknown; etape?: string | null };
/** Une prise en charge du dossier (organisme, plateforme) : pour la mutuelle et le portail du dossier. */
export type PecOrdonnance = PecMission & { dossier_id?: string | null; owner_id?: string | null; created_at?: string | null };
/**
 * Pourquoi l'ordonnance d'un dossier est gardée : `plateforme`, le portail où la facture reste à faire ; `parRegle` :
 * aucune facture n'est encore enregistrée, mais la règle du dossier dit que l'opticien facturera lui-même sur ce portail
 * (la facture apparaît à la fin de la mission) : gardée au plus le délai de conservation habituel.
 */
export type GardeOrdonnance = { plateforme: string; parRegle: boolean };

/** Clé d'un dossier d'un magasin (un dossier n'est jamais confondu avec celui d'un autre magasin). */
export const cleDossier = (ownerId: unknown, dossierId: unknown) => `${String(ownerId ?? "")}:${String(dossierId ?? "")}`;

/** Une facture encore « à facturer par vous sur X » : brouillon compris (le logiciel ne l'a pas encore confirmée), jamais annulée. */
const aFacturerSurPortail = (f: FacturePortailLue) => f.statut !== "annulee" && objet(f.details).envoi_mutuelle === "a_faire" && factureParPortailOpticien(f.details);
const ETAPES_FINIES = ["clos", "sans_suite"];

/**
 * Les dossiers (clé cleDossier) dont l'ordonnance temporaire est gardée :
 *  - une facture du même magasin encore « à facturer sur X » (émise ou encore brouillon), et X demande l'ordonnance
 *    pour ce dossier (ficheDemandeOrdonnance, avec la mutuelle du dossier) ;
 *  - ou (`parRegle`) aucune facture du dossier encore (hors annulées), dossier ni clos ni sans suite, et la règle du
 *    dossier (regleFacturationPortail sur ses champs et sa prise en charge) dit « l'opticien facture lui-même sur X »,
 *    X demandant l'ordonnance : la facture n'est pas encore enregistrée à la fin de la mission.
 * `factures` : toutes les factures lues des dossiers concernés. `fiches` null (catalogue illisible) : tout dossier qui a
 * une facture à facturer sur un portail est gardé.
 */
export function dossiersOrdonnanceGardee(
  factures: readonly FacturePortailLue[], fiches: readonly (FichePortail | CarteFacturationPortail)[] | null | undefined,
  o: { dossiers?: readonly DossierOrdonnance[]; pecs?: readonly PecOrdonnance[]; cartes?: readonly CarteFacturationPortail[] | null } = {},
): Map<string, GardeOrdonnance> {
  const sortie = new Map<string, GardeOrdonnance>();
  const dossiers = new Map((o.dossiers ?? []).filter((d) => d.owner_id).map((d) => [cleDossier(d.owner_id, d.id), d]));
  const pecsDe = (cle: string) => (o.pecs ?? []).filter((p) => cleDossier(p.owner_id, p.dossier_id) === cle);
  for (const f of factures) {
    if (!f.owner_id || !f.dossier_id || !aFacturerSurPortail(f)) continue;
    const cle = cleDossier(f.owner_id, f.dossier_id);
    if (sortie.has(cle)) continue;
    const plateforme = plateformeDeFacture(f.details);
    const ficheId = texte(objet(objet(f.details).portail).fiche_id) || null;
    const mutuelle = mutuelleDuDossier(dossiers.get(cle)?.champs, pecsDe(cle));
    if (ficheDemandeOrdonnance(plateforme, fiches, { ficheId, mutuelle })) sortie.set(cle, { plateforme, parRegle: false });
  }
  // Pas encore de facture : la règle du dossier (comme preparerFacture, lib/facture-emission.ts)
  if (fiches && o.cartes) {
    const avecFacture = new Set(factures.filter((f) => f.statut !== "annulee").map((f) => cleDossier(f.owner_id, f.dossier_id)));
    for (const [cle, d] of dossiers) {
      if (sortie.has(cle) || avecFacture.has(cle) || ETAPES_FINIES.includes(String(d.etape ?? ""))) continue;
      const pecs = pecsDe(cle).sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
      const regle = regleFacturationPortail(nomsDuDossier(d.champs, pecs[0] ?? null), o.cartes);
      if (!regle) continue;
      const mutuelle = mutuelleDuDossier(d.champs, pecs);
      if (ficheDemandeOrdonnance(regle.plateforme, fiches, { ficheId: ficheIdDeRegle(regle, o.cartes), mutuelle })) {
        sortie.set(cle, { plateforme: regle.plateforme, parRegle: true });
      }
    }
  }
  return sortie;
}

/**
 * L'ordonnance `doc` est-elle gardée à ce passage ? Une garde « par la règle » (pas encore de facture) ne dure pas plus
 * que le délai de conservation habituel compté depuis l'arrivée du document (`joursConservation`).
 */
export function ordonnanceGardee(
  doc: { owner_id?: unknown; dossier_id?: unknown; created_at?: unknown }, gardes: ReadonlyMap<string, GardeOrdonnance>,
  maintenant: number, joursConservation: number,
): boolean {
  const g = gardes.get(cleDossier(doc.owner_id, doc.dossier_id));
  if (!g) return false;
  if (!g.parRegle) return true;
  const arrivee = Date.parse(String(doc.created_at ?? ""));
  return Number.isFinite(arrivee) && maintenant - arrivee < joursConservation * 86_400_000;
}

/**
 * Les dossiers (clé cleDossier) dont une facture a été facturée par l'opticien sur un portail (« Facturé sur X »), avec
 * le portail et la date du dépôt (la plus récente) : pour dire pourquoi une ordonnance gardée est supprimée.
 */
export function facturesPortailFaites(factures: readonly FacturePortailLue[]): Map<string, { plateforme: string; envoyeeLe: string }> {
  const sortie = new Map<string, { plateforme: string; envoyeeLe: string }>();
  for (const f of factures) {
    const d = objet(f.details);
    const le = typeof d.envoyee_le === "string" ? d.envoyee_le.slice(0, 10) : "";
    if (!f.owner_id || !f.dossier_id || ["brouillon", "annulee"].includes(f.statut) || d.envoi_mutuelle !== "envoyee" || !le || !factureParPortailOpticien(d)) continue;
    const cle = cleDossier(f.owner_id, f.dossier_id);
    if ((sortie.get(cle)?.envoyeeLe ?? "") < le) sortie.set(cle, { plateforme: plateformeDeFacture(d), envoyeeLe: le });
  }
  return sortie;
}

/**
 * La note du dossier quand une ordonnance temporaire est supprimée au bout du délai : « après 5 jours », sauf si elle
 * a été gardée au-delà pour le dépôt sur un portail (délai passé avant le « Facturé sur X ») : la note le dit.
 */
export function noteOrdonnanceSupprimee(nom: string, o: { expireLe?: string | null; facture?: { plateforme: string; envoyeeLe: string } | null }): string {
  const expire = typeof o.expireLe === "string" ? o.expireLe.slice(0, 10) : "";
  const f = o.facture;
  if (f && expire && f.envoyeeLe >= expire) {
    return `« ${nom} » supprimée de Miya après « Facturé sur ${f.plateforme} » le ${f.envoyeeLe.split("-").reverse().join("/")} (gardée jusque-là pour le dépôt sur le portail).`;
  }
  return `« ${nom} » supprimée de Miya après 5 jours (délai de conservation).`;
}
