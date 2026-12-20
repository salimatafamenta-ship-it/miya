// Ce qu'une mission lancée depuis un dossier emporte : le dossier mis en texte pour le robot, les noms que le
// dossier donne (mutuelle, plateforme) et les choix de la vente. Fonctions pures : aucune lecture de base ici.
import { CHAMPS, ETAPE_LIBELLE } from "./dossiers";
import { consigneCommande, estChoixVente } from "./vente";
import { siteNomme } from "./versions-action";

export type DossierMission = { titre: string; type?: string | null; etape?: string | null; champs?: unknown };
export type PecMission = {
  statut?: string | null; numero_pec?: string | null; organisme?: string | null; plateforme?: string | null;
  montant_demande?: number | string | null; montant_accorde?: number | string | null;
  date_validite?: string | null; motif?: string | null; updated_at?: string | null;
  /** « details.etat_envoi » (convention commune) : où en est le dépôt de la demande. */
  details?: unknown;
};
export type PieceMission = { id: string; nom: string };

/** Au plus ce nombre de pièces est joint à une mission (les plus récentes) ; le reste est signalé au robot. */
export const MAX_PIECES_MISSION = 30;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const dit = (v: unknown): string => (typeof v === "string" || typeof v === "number" ? String(v).trim() : "");
const STATUT_PEC: Record<string, string> = {
  a_envoyer: "à envoyer", envoyee: "envoyée", accordee: "accordée", refusee: "refusée",
  annulation_demandee: "annulation demandée", annulee: "annulée",
};
/** État d'un envoi (« details.etat_envoi »), avec les libellés affichés à l'opticien. */
const ETAT_ENVOI: Record<string, string> = {
  prepare: "Préparé", attente_verification: "En attente de vérification", envoi_a_verifier: "Envoi à vérifier", envoye: "Envoyé",
};
const jour = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/**
 * La mutuelle et la plateforme que le dossier nomme : ses champs, les choix de la vente, puis sa dernière demande
 * de prise en charge. Une réponse d'attente (« Je ne sais pas », « Autre », « tiers payant ») ne nomme rien.
 */
export function nomsDuDossier(champs: unknown, pec?: PecMission | null): { plateformes: string[]; mutuelles: string[] } {
  const c = objet(champs), vente = objet(c.vente);
  const ajouter = (liste: string[], v: unknown) => {
    const t = dit(v);
    if (t.length > 2 && siteNomme(t) && !liste.some((x) => x.toLowerCase() === t.toLowerCase())) liste.push(t);
  };
  const mutuelles: string[] = [], plateformes: string[] = [];
  ajouter(mutuelles, c.mutuelle); ajouter(mutuelles, vente.mutuelle); ajouter(mutuelles, pec?.organisme);
  ajouter(plateformes, vente.plateforme);
  // Une demande à plateforme incertaine garde le nom de la mutuelle à cette place : ce n'est pas une plateforme nommée
  if (!mutuelles.some((m) => m.toLowerCase() === dit(pec?.plateforme).toLowerCase())) ajouter(plateformes, pec?.plateforme);
  return { plateformes, mutuelles };
}

/** Les choix de la vente tels qu'ils partent dans « donnees.vente », avec la mutuelle du dossier. */
export function venteDuDossier(champs: unknown): Record<string, unknown> | undefined {
  const c = objet(champs);
  if (!c.vente || typeof c.vente !== "object" || Array.isArray(c.vente)) return undefined;
  const mutuelle = dit(c.mutuelle);
  return { ...(c.vente as Record<string, unknown>), ...(mutuelle ? { mutuelle } : {}) };
}

/** La dernière demande de prise en charge du dossier, en une ligne. */
export function lignePec(pec: PecMission | null | undefined): string | null {
  if (!pec) return null;
  const euros = (v: unknown) => (dit(v) ? `${dit(v)} €` : "");
  const etat = dit(objet(pec.details).etat_envoi);
  const details = [
    `statut « ${STATUT_PEC[pec.statut ?? ""] ?? (dit(pec.statut) || "inconnu")} »`,
    ETAT_ENVOI[etat] && `envoi « ${ETAT_ENVOI[etat]} »`,
    dit(pec.numero_pec) && `n° ${dit(pec.numero_pec)}`,
    dit(pec.organisme) && `organisme ${dit(pec.organisme)}`,
    siteNomme(pec.plateforme) && `plateforme ${dit(pec.plateforme)}`,
    euros(pec.montant_demande) && `montant demandé ${euros(pec.montant_demande)}`,
    euros(pec.montant_accorde) && `montant accordé ${euros(pec.montant_accorde)}`,
    jour(pec.date_validite) && `valable jusqu'au ${jour(pec.date_validite)}`,
    dit(pec.motif) && `motif : ${dit(pec.motif)}`,
    jour(pec.updated_at) && `mise à jour le ${jour(pec.updated_at)}`,
  ].filter(Boolean).join(", ");
  return `Dernière demande de prise en charge de ce dossier : ${details}.` +
    (pec.statut === "envoyee" || pec.statut === "accordee" || (!!ETAT_ENVOI[etat] && etat !== "prepare")
      ? " Ne refais pas cette demande : consulte d'abord son état sur le site ou dans le logiciel." : "");
}

/**
 * Le dossier mis en texte pour le robot : client, type, étape, mutuelle et plateforme, champs remplis, choix de
 * la vente, dernière demande de prise en charge et pièces jointes. Rien n'est inventé : une information absente
 * du dossier est dite absente, jamais remplacée.
 */
export function contexteDossier(d: { dossier: DossierMission; pec?: PecMission | null; pieces?: readonly PieceMission[]; piecesNonJointes?: number }): string {
  const champs = objet(d.dossier.champs), vente = objet(champs.vente);
  const { plateformes, mutuelles } = nomsDuDossier(champs, d.pec);
  const remplis = CHAMPS.filter((c) => c.id !== "mutuelle" && dit(champs[c.id])).map((c) => `- ${c.label} : ${dit(champs[c.id])}`);
  const v = estChoixVente(champs.vente) ? champs.vente : null;
  const choix = v ? [
    `équipement ${v.equipement}`,
    v.typeOptique && `type ${v.typeOptique}`,
    `couverture ${v.couverture}`,
    v.avecLentilles && "avec un sous-dossier lentilles",
    v.garanties && (v.garanties.apres === "directe"
      ? "recherche des garanties demandée, puis facturation" : "recherche des garanties demandée, puis attendre l'accord de l'opticien avant de facturer"),
  ].filter(Boolean).join(" ; ") : "";
  const depart = dit(objet(vente.point).nom);
  const pieces = d.pieces ?? [];
  return [
    `Client : ${d.dossier.titre}`,
    dit(d.dossier.type) && `Type de dossier : ${dit(d.dossier.type)}`,
    dit(d.dossier.etape) && `Étape du dossier dans Miya : ${ETAPE_LIBELLE[dit(d.dossier.etape)] ?? dit(d.dossier.etape)}`,
    `Mutuelle : ${mutuelles.join(", ") || "non indiquée dans le dossier (à lire sur la carte du client ou dans le logiciel)"}`,
    `Plateforme de tiers payant : ${plateformes.join(", ") || "non indiquée dans le dossier (à lire sur la carte du client, sans en choisir une au hasard)"}`,
    remplis.length ? `Champs du dossier :\n${remplis.join("\n")}` : "",
    choix && `Choix de la vente : ${choix}.`,
    depart && `Point de départ choisi à la vente : ${depart}.`,
    v ? consigneCommande(v) : null,
    lignePec(d.pec),
    pieces.length
      ? `Pièces du dossier jointes à la mission (ouvrables depuis ton dossier de téléchargement) : ${pieces.map((p) => p.nom).join(" ; ")}` +
        (d.piecesNonJointes ? `. ${d.piecesNonJointes} pièce(s) plus ancienne(s) restent dans le dossier, non jointes.` : "")
      : "Pièces du dossier : aucune pièce enregistrée dans Miya.",
  ].filter(Boolean).join("\n");
}
