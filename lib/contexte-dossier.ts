// Ce qu'une mission lancée depuis un dossier emporte : le dossier mis en texte pour le robot, les noms que le
// dossier donne (mutuelle, plateforme) et les choix de la vente. Fonctions pures : aucune lecture de base ici.
import { CHAMPS, ETAPE_LIBELLE } from "./dossiers";
import { libelleEtapeDossier, plateformeAFacturer } from "./facture-logiciel";
import { MODE_SANS_ENVOI, consigneCommande, estChoixVente } from "./vente";
import { siteNomme } from "./versions-action";
import { plateformeDuFormulaire } from "./sites-dossier";
import { etatEnvoi } from "./statut-demande";
import { lignesQuestionsDuDossier } from "./formulaire-vente";
import { CLE_DOSSIER_QUESTIONS, lignesQuestionsTache, reponsesTacheEnregistrees } from "./formulaire-taches";
import { QUESTIONS_TACHES, lignesReponses } from "./tache-questions";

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
  const infos = informationsDuDepart(c);
  const info = (cle: string) => infos.find(([k]) => k.toLowerCase() === cle)?.[1];
  ajouter(mutuelles, c.mutuelle); ajouter(mutuelles, vente.mutuelle); ajouter(mutuelles, info("mutuelle")); ajouter(mutuelles, pec?.organisme);
  // « Autre » dans la vente : le nom lu sur la carte est la plateforme du dossier (23/12)
  ajouter(plateformes, plateformeDuFormulaire(vente)); ajouter(plateformes, info("plateforme"));
  // Une demande à plateforme incertaine garde le nom de la mutuelle à cette place : ce n'est pas une plateforme nommée
  if (!mutuelles.some((m) => m.toLowerCase() === dit(pec?.plateforme).toLowerCase())) ajouter(plateformes, pec?.plateforme);
  return { plateformes, mutuelles };
}

/**
 * Les informations demandées au départ du parcours et saisies par l'opticien (« Points de départ » d'un dossier
 * existant, ou départ de la vente) : paires clé, valeur non vides, sans doublon de clé.
 */
export function informationsDuDepart(champs: unknown): [string, string][] {
  const c = objet(champs);
  const r: [string, string][] = [];
  for (const source of [objet(objet(c.parcours_points).informations), objet(objet(c.vente).informations)]) {
    for (const [k, v] of Object.entries(source)) {
      const cle = k.trim(), valeur = dit(v);
      if (cle && valeur && !r.some(([x]) => x.toLowerCase() === cle.toLowerCase())) r.push([cle, valeur]);
    }
  }
  return r;
}
const NOM_INFO: Record<string, string> = { telephone: "Téléphone", mutuelle: "Mutuelle", plateforme: "Plateforme", notes: "Notes" };

/** Les choix de la vente tels qu'ils partent dans « donnees.vente », avec la mutuelle du dossier. */
export function venteDuDossier(champs: unknown): Record<string, unknown> | undefined {
  const c = objet(champs);
  if (!c.vente || typeof c.vente !== "object" || Array.isArray(c.vente)) return undefined;
  const mutuelle = dit(c.mutuelle);
  // « Préparer sans envoyer » vaut pour la mission lancée à ce moment-là, jamais pour les suivantes du dossier
  const { mode, ...vente } = c.vente as Record<string, unknown>;
  return { ...vente, ...(mode !== undefined && mode !== MODE_SANS_ENVOI ? { mode } : {}), ...(mutuelle ? { mutuelle } : {}) };
}

/** En tête des réponses gardées dans le dossier : une mission confiée ensuite porte aussi ses propres réponses, plus récentes. */
const PRIORITE_DEMANDE = "si la demande de cette mission répond autrement, c'est sa réponse qui compte";

/**
 * Les réponses aux questions ajoutées par la créatrice dans « Dossier existant », gardées dans le dossier
 * (champs.questions_ajoutees_taches) : libellé, réponse et consigne pour Miya.
 */
export function lignesQuestionsTachesDuDossier(champs: unknown): string | null {
  const t = lignesQuestionsTache(reponsesTacheEnregistrees(objet(champs)[CLE_DOSSIER_QUESTIONS]));
  return t ? t.replace(/^[^\n]*/, `Informations ajoutées par l'opticien lors de tâches précédentes sur ce dossier (${PRIORITE_DEMANDE}) :`) : null;
}

/**
 * Les réponses données pour une tâche précédente et gardées dans le dossier (champs.reponses_taches, écrites par
 * retenirReponses, lib/tache-serveur.ts) : seulement celles qui décrivent le dossier (questions « stables »). Une
 * réponse propre à une demande (quelle PEC, quel motif…) ou une préférence du magasin n'est pas reprise.
 */
export function lignesReponsesTaches(champs: unknown): string | null {
  const brut = objet(objet(champs).reponses_taches);
  const stables = Object.fromEntries(Object.entries(brut).flatMap(([id, v]) => {
    if (!QUESTIONS_TACHES.some((q) => q.id === id && q.stable === true)) return [];
    const valeur = dit(v && typeof v === "object" && !Array.isArray(v) ? (v as { valeur?: unknown }).valeur : v);
    return valeur ? [[id, valeur]] : [];
  }));
  const lignes = lignesReponses(stables);
  return lignes.length ? [`Réponses déjà données pour ce dossier lors de tâches précédentes (${PRIORITE_DEMANDE}) :`, ...lignes.map((l) => `- ${l.question} : ${l.valeur}`)].join("\n") : null;
}

/** La dernière demande de prise en charge du dossier, en une ligne. */
export function lignePec(pec: PecMission | null | undefined): string | null {
  if (!pec) return null;
  const euros = (v: unknown) => (dit(v) ? `${dit(v)} €` : "");
  const etat = dit(objet(pec.details).etat_envoi);
  // Le même libellé que l'écran : sans preuve de dépôt, un envoi n'est jamais « Envoyé »
  const envoi = ETAT_ENVOI[etat] ? etatEnvoi({ statut: dit(pec.statut), details: pec.details }).libelle : null;
  const details = [
    `statut « ${STATUT_PEC[pec.statut ?? ""] ?? (dit(pec.statut) || "inconnu")} »`,
    envoi && `envoi « ${envoi} »`,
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
/** Une facture du dossier, telle que la mission la reçoit (numéro, état, envoi à la mutuelle). */
export type FactureMission = { numero: string; statut: string; details?: unknown };

export function contexteDossier(d: { dossier: DossierMission; pec?: PecMission | null; pieces?: readonly PieceMission[]; piecesNonJointes?: number; factures?: readonly FactureMission[] }): string {
  const champs = objet(d.dossier.champs), vente = objet(champs.vente);
  const { plateformes, mutuelles } = nomsDuDossier(champs, d.pec);
  const remplis = CHAMPS.filter((c) => c.id !== "mutuelle" && dit(champs[c.id])).map((c) => `- ${c.label} : ${dit(champs[c.id])}`);
  const v = estChoixVente(champs.vente) ? champs.vente : null;
  const choix = v ? [
    `équipement ${v.equipement}`,
    v.typeOptique && `type ${v.typeOptique}`,
    `couverture ${v.couverture}`,
    // Équipement mixte (lib/pec-mixte.ts) : lunettes et lentilles dans ce seul dossier, pas de sous-dossier lentilles
    v.avecLentilles && (vente.mixte === true ? "lunettes et lentilles dans ce seul dossier (équipement mixte, une seule demande)" : "avec un sous-dossier lentilles"),
    v.garanties && (v.garanties.apres === "directe"
      ? "recherche des garanties demandée, puis facturation" : "recherche des garanties demandée, puis attendre l'accord de l'opticien avant de facturer"),
  ].filter(Boolean).join(" ; ") : "";
  const depart = dit(objet(vente.point).nom);
  const infos = informationsDuDepart(champs).map(([k, v]) => `- ${NOM_INFO[k.toLowerCase()] ?? k} : ${v}`);
  const pieces = d.pieces ?? [];
  return [
    `Client : ${d.dossier.titre}`,
    dit(d.dossier.type) && `Type de dossier : ${dit(d.dossier.type)}`,
    dit(d.dossier.etape) && `Étape du dossier dans Miya : ${libelleEtapeDossier(dit(d.dossier.etape), ETAPE_LIBELLE, d.factures ?? [])}`,
    ...lignesFactures(d.factures ?? []),
    `Mutuelle : ${mutuelles.join(", ") || "non indiquée dans le dossier (à lire sur la carte du client ou dans le logiciel)"}`,
    `Plateforme de tiers payant : ${plateformes.join(", ") || "non indiquée dans le dossier (à lire sur la carte du client, sans en choisir une au hasard)"}`,
    remplis.length ? `Champs du dossier :\n${remplis.join("\n")}` : "",
    infos.length ? `Informations données au départ du parcours :\n${infos.join("\n")}` : "",
    choix && `Choix de la vente : ${choix}.`,
    depart && `Point de départ choisi à la vente : ${depart}.`,
    lignesQuestionsDuDossier(d.dossier.champs),
    // Formulaires de tâche (« Dossier existant ») : réponses aux questions ajoutées par la créatrice, avec leur consigne
    lignesQuestionsTachesDuDossier(champs),
    lignesReponsesTaches(champs),
    v ? consigneCommande(v) : null,
    lignePec(d.pec),
    pieces.length
      ? `Pièces du dossier jointes à la mission (ouvrables depuis ton dossier de téléchargement) : ${pieces.map((p) => p.nom).join(" ; ")}` +
        (d.piecesNonJointes ? `. ${d.piecesNonJointes} pièce(s) plus ancienne(s) restent dans le dossier, non jointes.` : "")
      : "Pièces du dossier : aucune pièce enregistrée dans Miya.",
  ].filter(Boolean).join("\n");
}

/**
 * Les factures émises du dossier, dites au robot : leur numéro, et si elles sont déjà envoyées à la mutuelle. Une facture
 * enregistrée dans Miya existe dans le logiciel : ne jamais la refaire ; « pas encore envoyée » : l'envoi reste à faire.
 * Une facture que l'opticien facture lui-même sur une plateforme (Mercer Pro Santé) : ni envoi ni facturation sur le portail.
 */
export function lignesFactures(factures: readonly FactureMission[]): string[] {
  return factures.filter((f) => !["brouillon", "annulee"].includes(f.statut) && f.numero).slice(0, 3).map((f) => {
    const aFacturerSur = plateformeAFacturer(f);
    if (aFacturerSur) {
      return `Facture n°${f.numero} déjà faite dans le logiciel (ne jamais la refaire) : à facturer sur ${aFacturerSur} par l'opticien lui-même ; ne l'envoie pas et ne la facture pas sur le portail.`;
    }
    const envoi = (f.details && typeof f.details === "object" ? (f.details as Record<string, unknown>).envoi_mutuelle : undefined);
    const etat = envoi === "a_faire" ? " : pas encore envoyée à la mutuelle" : envoi === "envoyee" ? " : déjà envoyée à la mutuelle" : "";
    return `Facture n°${f.numero} déjà faite dans le logiciel (ne jamais la refaire)${etat}.`;
  });
}
