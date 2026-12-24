// « Que manque-t-il ? » (cahier, sections 2 et 5) : les questions utiles d'un parcours pour un dossier existant.
// Chaque réponse appartient à un seul champ (identifiant stable), réutilisé par tous les parcours concernés.
// On ne pose que ce qui manque : une réponse déjà connue (dossier, choix de la vente, demande de prise en charge,
// réglage du magasin) est montrée, jamais redemandée. Une réponse donnée pour une tâche précédente n'est reprise que
// si elle décrit le dossier (stable, ou préférence du magasin pour ce dossier) : elle reste modifiable et elle est
// écrite dans la nouvelle mission. Une réponse propre à une demande (quelle PEC, quel motif…) est reposée. Les questions
// d'arbitrage ne sont pas posées d'avance : Miya les pose pendant la mission si la règle ne suffit pas.
// Fonctions pures : aucune lecture de base ici.
import type { CleParcours } from "./tache-confier";
import { COUVERTURES, RESPONSABLES_VERRES } from "./vente";
import { libelleOperation, type Decision } from "./autorisations";

export type TypeQuestion = "choix" | "multi" | "texte" | "date" | "nombre" | "pec";
export type QuestionTache = {
  /** Identifiant du champ, partagé entre parcours. */
  id: string;
  parcours: readonly CleParcours[];
  label: string;
  type: TypeQuestion;
  options?: readonly string[];
  /** « vente » : propre au dossier ; « magasin » : préférence du magasin, relue avant d'être demandée. */
  source: "vente" | "magasin";
  /** Réglage du magasin qui répond à cette question (identifiant de « Mes habitudes et autorisations »). */
  reglage?: string;
  /** Posée seulement si une autre réponse a cette valeur. */
  si?: { question: string; valeur: string };
  /** Posée seulement pour une vente CMU / C2S. */
  c2s?: boolean;
  /**
   * Autorisation du magasin : montrée, jamais demandée ni modifiable ici (une réponse du formulaire ne peut pas
   * donner à Miya plus que ce que le magasin a autorisé). Elle se change dans « Mes habitudes et autorisations ».
   */
  fixe?: boolean;
  /** Réponse qui décrit le dossier et non une demande : reprise d'une tâche à l'autre (comme les préférences du magasin). */
  stable?: boolean;
  aide?: string;
};

const q = (id: string, parcours: CleParcours[], label: string, type: TypeQuestion, plus: Partial<QuestionTache> = {}): QuestionTache =>
  ({ id, parcours, label, type, source: "vente", ...plus });

/** Le répertoire, dans l'ordre des parcours du cahier. */
export const QUESTIONS_TACHES: readonly QuestionTache[] = [
  // 1. Devis · Estimation des remboursements
  q("devis.objectif", ["devis"], "Que voulez-vous obtenir ?", "choix", { options: ["Devis seul", "Devis avec estimation", "Estimation sur un devis existant"] }),
  q("devis.equipement", ["devis"], "Quel équipement faut-il chiffrer ?", "choix", { options: ["Reprendre le devis du logiciel", "Proposer selon mes grilles", "Fixer certains articles"] }),
  q("devis.articles", ["devis"], "Quels articles faut-il fixer ?", "texte", { si: { question: "devis.equipement", valeur: "Fixer certains articles" } }),
  q("garanties.recherche", ["devis"], "Comment rechercher les garanties ?", "choix", { options: ["Tableau fourni", "Recherche par Miya", "Ne pas rechercher pour ce devis"] }),
  // 2, 5, 7. La demande de prise en charge concernée, s'il y en a plusieurs
  q("pec.choisie", ["annuler_pec", "refaire_pec", "refus"], "Quelle demande est concernée ?", "pec"),
  // 2. Annuler une prise en charge
  q("annulation.motif", ["annuler_pec"], "Pourquoi faut-il l’annuler ?", "choix", { options: ["Abandon", "Doublon", "Équipement modifié", "Erreur", "Autre motif"] }),
  q("annulation.precision", ["annuler_pec"], "Précisez le motif.", "texte", { si: { question: "annulation.motif", valeur: "Autre motif" } }),
  q("annulation.suite", ["annuler_pec"], "Quelle suite souhaitez-vous après annulation ?", "choix", { options: ["Arrêter ici", "Corriger la vente et refaire la demande"] }),
  // 3. Commander les verres
  q("commande.qui", ["commander"], "Qui commande cet équipement ?", "choix", { source: "magasin", reglage: "commande.qui", options: ["Miya", "L’opticien", "Déjà commandé", "En attente"] }),
  q("commande.attente", ["commander"], "Qu’attend-on pour commander ?", "choix", { options: ["Accord PEC", "Instruction de l’opticien", "Date ou condition précisée"], si: { question: "commande.qui", valeur: "En attente" } }),
  q("commande.c2s", ["commander"], "Quand commander en C2S ?", "choix", { source: "magasin", options: ["Avant facturation", "Après paiement effectif de la Sécu"], c2s: true }),
  // 4. Demander une dérogation
  q("derogation.motif", ["derogation"], "Quel motif justifie la dérogation ?", "texte", { aide: "Le motif du refus, ou un des motifs prévus par la plateforme." }),
  q("derogation.renouvellement", ["derogation"], "Quelle date de renouvellement a été communiquée ?", "date", { aide: "Laissez vide si elle est inconnue." }),
  // 5. Modifier et refaire une PEC
  q("modification.motif", ["refaire_pec"], "Pourquoi faut-il modifier la demande ?", "texte"),
  q("modification.objet", ["refaire_pec"], "Que faut-il corriger ?", "multi", { options: ["Monture", "Verre droit", "Verre gauche", "Lentilles", "Quantité", "Prix", "Remise", "Autre"] }),
  q("modification.valeur", ["refaire_pec"], "Quelle est la nouvelle valeur validée ?", "texte", { aide: "Référence, correction validée, quantité ou remise selon la ligne." }),
  q("modification.suite", ["refaire_pec"], "Quelle suite est prévue ?", "choix", { options: ["Refaire la demande après correction", "Préparer et attendre ma validation"] }),
  // 6. Répondre à un contrôle de mutuelle
  q("controle.echeance", ["controle"], "Quelle est la date limite indiquée ?", "date", { aide: "Laissez vide si aucune date n’est indiquée : Miya n’en invente pas." }),
  // 7. Résoudre un refus de PEC
  q("refus.motif", ["refus"], "Quel est le motif exact du refus ?", "texte", { aide: "Laissez vide s’il est inconnu : Miya le cherche dans la réponse." }),
  // 8. Vente prête à facturer
  q("facture.qui", ["facturer"], "Qui doit émettre la facture ?", "choix", { source: "magasin", reglage: "auto.facture", fixe: true }),
  q("facture.devis_signe", ["facturer"], "Le devis signé est-il exigé pour facturer ?", "choix", { source: "magasin", reglage: "devis_signe", options: ["Selon les exigences applicables", "Toujours", "Non si aucune exigence"] }),
  q("teletransmission.qui", ["facturer"], "Qui effectue la télétransmission à la Sécu ?", "choix", { source: "magasin", reglage: "auto.teletransmission", fixe: true }),
  // 9. Suivi · Commandes à recevoir
  q("commande.suivie", ["suivi_commandes"], "Quelle commande faut-il suivre ?", "texte", { aide: "Fournisseur, référence, date, articles." }),
  q("commande.livraison", ["suivi_commandes"], "Quelle date de livraison a été annoncée ?", "date", { aide: "Laissez vide si elle est inconnue." }),
  // 10. Suivi · Paiements et relances
  q("paiement.frequence", ["suivi_paiements"], "Quand vérifier les règlements ?", "texte", { source: "magasin", reglage: "paiement_frequence" }),
  q("facture.envoi_mutuelle", ["suivi_paiements"], "Quelle est la date d’envoi de la facture à la mutuelle ?", "date", { aide: "Laissez vide si l’envoi n’est pas confirmé." }),
  // 11. Suivi · Prises en charge en attente
  q("pec.envoyee", ["suivi_pec"], "Quelle demande a déjà été envoyée ?", "texte", { aide: "Plateforme, référence, date ou accusé de dépôt." }),
  // 12. Suivi manuel · Ventes à facturer
  q("classement.quand", ["ventes_a_facturer"], "Quand classer cette vente dans « À facturer » ?", "choix", { source: "magasin", reglage: "facturer_quand", options: ["Dès accord", "Dans X jours", "À réception complète", "Sur consigne"] }),
  q("classement.jours", ["ventes_a_facturer"], "Combien de jours après l’accord ?", "nombre", { aide: "Jours du lundi au vendredi.", si: { question: "classement.quand", valeur: "Dans X jours" } }),
  q("classement.consigne", ["ventes_a_facturer"], "Quelle consigne doit déclencher le classement ?", "texte", { si: { question: "classement.quand", valeur: "Sur consigne" } }),
  // 13. Lentilles seules sur demande
  q("lentilles.quantite", ["lentilles"], "Quelle quantité souhaitez-vous ?", "texte", { source: "magasin", reglage: "lentilles.quantite", aide: "« Miya calcule selon le réglage du magasin » ou un nombre de boîtes par œil." }),
  q("lentilles.stock", ["lentilles"], "Faut-il vérifier le stock avant commande ?", "choix", { source: "magasin", reglage: "lentilles_stock", options: ["Oui", "Non"] }),
  // 14. Lunettes ou lentilles avec PEC
  q("vente.equipement", ["vente_pec"], "Quels équipements souhaitez-vous traiter ?", "choix", { stable: true, options: ["Lunettes", "Lentilles", "Les deux"] }),
  q("vente.type_lunettes", ["vente_pec"], "Quel type de dossier lunettes ?", "choix", { stable: true, options: ["Nouvelle ordonnance", "Renouvellement adapté", "Dérogation"] }),
  q("vente.couverture", ["vente_pec"], "Quelle couverture s’applique ?", "choix", { stable: true, options: ["Mutuelle avec tiers payant", "Mutuelle sans tiers payant", "CMU / C2S"] }),
  q("apres_accord", ["vente_pec"], "Que confiez-vous à Miya après l’accord ?", "choix", { source: "magasin", reglage: "apres_accord", options: ["Finaliser la vente selon mandat", "Préparer et attendre"] }),
  // 15. Renouvellement adapté
  q("ra.ordonnance", ["ra"], "Où se trouve l’ordonnance d’origine ?", "choix", { stable: true, options: ["Visite antérieure", "Pièce existante", "Joindre l’original", "À retrouver"] }),
  q("ra.corrections", ["ra"], "Quelles sont les nouvelles corrections validées ?", "texte", { stable: true, aide: "Par œil. Les valeurs d’origine sont gardées à part." }),
];

export type PecResume = { id: string; organisme?: string | null; plateforme?: string | null; numero_pec?: string | null; statut?: string | null; motif?: string | null; created_at?: string | null };

export type ContexteQuestions = {
  /** Les choix de la vente (dossiers.champs.vente), s'il y en a. */
  vente?: Record<string, unknown> | null;
  /** Les demandes de prise en charge du dossier, la plus récente d'abord. */
  pecs?: readonly PecResume[];
  /** Les réglages du magasin (reponsesDepuis(parametres).reponses). */
  magasin?: Readonly<Record<string, unknown>>;
  /** Les réponses déjà données pour ce dossier (dossiers.champs.reponses_taches). */
  dossier?: Readonly<Record<string, unknown>>;
  /** Les réponses en cours de saisie (pour les questions « posée seulement si »). */
  saisies?: Readonly<Record<string, string>>;
};

export const libellePec = (p: PecResume) => [p.organisme || p.plateforme || "Demande", p.numero_pec && `n° ${p.numero_pec}`,
  p.created_at && `du ${p.created_at.slice(0, 10).split("-").reverse().join("/")}`].filter(Boolean).join(" · ");

const texte = (v: unknown): string => (Array.isArray(v) ? v.map(String).join(", ") : typeof v === "string" || typeof v === "number" ? String(v) : "").trim();

/** Réponse déjà enregistrée dans le dossier pour une tâche précédente : { valeur } ou la valeur seule. */
const reponseDossier = (d: ContexteQuestions["dossier"], id: string) => {
  const v = d?.[id];
  return texte(v && typeof v === "object" && !Array.isArray(v) ? (v as { valeur?: unknown }).valeur : v);
};

export const ORIGINE_DEJA_DONNEE = "Réponse déjà donnée pour ce dossier";

/** Une réponse donnée pour une tâche précédente peut-elle être reprise ? Seulement si elle décrit le dossier. */
export const reprisable = (qn: QuestionTache) => !qn.fixe && qn.type !== "pec" && (qn.stable === true || qn.source === "magasin");

/** Ce que le dossier sait déjà pour cette question, et d'où vient la réponse ; null si elle manque. */
export function valeurConnue(qn: QuestionTache, c: ContexteQuestions): { valeur: string; origine: string } | null {
  const vente = c.vente ?? {};
  const pecs = c.pecs ?? [];
  // Une réponse propre à une demande précédente (quelle PEC, quel motif, quelle commande…) n'est jamais reprise
  const deja = reprisable(qn) ? reponseDossier(c.dossier, qn.id) : "";
  if (deja) return { valeur: deja, origine: ORIGINE_DEJA_DONNEE };
  const commande = vente.commande as { responsable?: string } | null | undefined;
  switch (qn.id) {
    case "pec.choisie":
      // Une seule demande (ou aucune dans Miya) : rien à choisir
      if (pecs.length <= 1) return { valeur: pecs[0] ? libellePec(pecs[0]) : "Aucune demande enregistrée dans Miya : Miya la retrouve sur la plateforme", origine: "Dossier" };
      return null;
    case "refus.motif": {
      const refus = pecs.find((p) => p.statut === "refusee" && texte(p.motif));
      return refus ? { valeur: texte(refus.motif), origine: "Réponse de la plateforme" } : null;
    }
    case "pec.envoyee": {
      const p = pecs.find((x) => (x.statut === "envoyee" || x.statut === "accordee") && (x.numero_pec || x.organisme));
      return p ? { valeur: libellePec(p), origine: "Dossier" } : null;
    }
    case "commande.qui":
      if (commande?.responsable) return { valeur: commande.responsable, origine: "Choix de la vente" };
      break;
    case "garanties.recherche":
      if (vente.garanties) return { valeur: "Recherche par Miya", origine: "Choix de la vente" };
      break;
    case "vente.equipement":
      if (texte(vente.equipement)) return { valeur: vente.avecLentilles ? "Les deux" : texte(vente.equipement), origine: "Choix de la vente" };
      break;
    case "vente.type_lunettes":
      if (texte(vente.typeOptique)) return { valeur: texte(vente.typeOptique), origine: "Choix de la vente" };
      if (texte(vente.equipement) === "Lentilles") return { valeur: "Sans objet (lentilles)", origine: "Choix de la vente" };
      break;
    case "vente.couverture":
      if (texte(vente.couverture)) return { valeur: texte(vente.couverture), origine: "Choix de la vente" };
      break;
  }
  if (qn.source === "magasin" && qn.reglage) {
    const v = texte(c.magasin?.[qn.reglage]);
    if (v) return { valeur: v, origine: qn.fixe ? "Vos autorisations" : "Réglage du magasin" };
  }
  if (qn.fixe) return { valeur: "Selon vos autorisations, dans « Mes habitudes et autorisations »", origine: "Vos autorisations" };
  return null;
}

/** La vente est-elle en CMU / C2S ? */
const enC2S = (c: ContexteQuestions) => texte(c.vente?.couverture) === COUVERTURES[0] || /c2s|cmu|css/i.test(reponseDossier(c.dossier, "vente.couverture"));

/** La question s'applique-t-elle (condition « posée seulement si », vente C2S) ? */
function applicable(qn: QuestionTache, c: ContexteQuestions, connues: Map<string, string>): boolean {
  if (qn.c2s && !enC2S(c)) return false;
  if (qn.si) {
    const v = c.saisies?.[qn.si.question] || connues.get(qn.si.question) || "";
    if (qn.si.question === "commande.qui" && v === RESPONSABLES_VERRES[3]) return qn.si.valeur === "En attente";
    return v === qn.si.valeur;
  }
  return true;
}

export type QuestionsUtiles = {
  /** Les questions à poser (rien de connu). */
  aPoser: QuestionTache[];
  /** Ce qui est déjà connu : montré, pas redemandé. Une préférence du magasin peut être changée pour ce dossier. */
  connues: { question: QuestionTache; valeur: string; origine: string }[];
};

/** Les questions utiles d'un parcours pour ce dossier. */
export function questionsUtiles(parcours: CleParcours | null, c: ContexteQuestions): QuestionsUtiles {
  const res: QuestionsUtiles = { aPoser: [], connues: [] };
  if (!parcours) return res;
  const connues = new Map<string, string>();
  const liste = QUESTIONS_TACHES.filter((qn) => qn.parcours.includes(parcours));
  for (const qn of liste) {
    const v = valeurConnue(qn, c);
    if (v) connues.set(qn.id, v.valeur);
  }
  for (const qn of liste) {
    if (!applicable(qn, c, connues)) continue;
    const v = valeurConnue(qn, c);
    if (v) res.connues.push({ question: qn, ...v });
    else res.aPoser.push(qn);
  }
  return res;
}

/**
 * Les réponses retenues pour la mission : seulement des questions de ce parcours ; un choix hors de la liste est
 * écarté ; une demande « pec » doit être une demande de ce dossier. Une réponse vide n'est pas enregistrée.
 */
export function reponsesRetenues(parcours: CleParcours | null, brutes: Readonly<Record<string, unknown>>, pecs: readonly PecResume[] = []): Record<string, string> {
  const res: Record<string, string> = {};
  if (!parcours) return res;
  for (const qn of QUESTIONS_TACHES.filter((x) => x.parcours.includes(parcours) && !x.fixe)) {
    const b = brutes[qn.id];
    const valeurs = (Array.isArray(b) ? b : [b]).map((x) => texte(x).slice(0, 500)).filter(Boolean);
    if (!valeurs.length) continue;
    if (qn.type === "pec") {
      const p = pecs.find((x) => x.id === valeurs[0]);
      if (p) res[qn.id] = libellePec(p);
      continue;
    }
    if (qn.type === "choix" && !qn.options?.includes(valeurs[0])) continue;
    if (qn.type === "multi") { const ok = valeurs.filter((v) => qn.options?.includes(v)); if (ok.length) res[qn.id] = ok.join(", "); continue; }
    if (qn.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(valeurs[0])) continue;
    if (qn.type === "nombre" && !/^\d{1,4}$/.test(valeurs[0])) continue;
    res[qn.id] = valeurs[0];
  }
  return res;
}

/**
 * « Dans X jours » avec son nombre de jours : c'est le site qui passe le dossier « À facturer » le jour venu (passage
 * horaire, lib/a-facturer-apres-accord.ts) ; le robot le lit à côté de la réponse et ne programme rien.
 */
export const CLASSEMENT_FAIT_PAR_MIYA = " (Miya passe elle-même le dossier « À facturer » le jour venu : rien à programmer, ni dans Miya ni dans le logiciel)";

/** Les réponses en lignes pour le robot : la question, puis la réponse. */
export function lignesReponses(reponses: Readonly<Record<string, string>>): { question: string; valeur: string }[] {
  return Object.entries(reponses).flatMap(([id, valeur]) => {
    const qn = QUESTIONS_TACHES.find((x) => x.id === id);
    if (!qn) return [];
    const v = qn.type === "date" ? valeur.split("-").reverse().join("/") : valeur;
    const parMiya = id === "classement.quand" && /dans\s*x\s*jours/i.test(valeur) && /^\d{1,2}$/.test(String(reponses["classement.jours"] ?? "").trim());
    return [{ question: qn.label, valeur: parMiya ? `${v}${CLASSEMENT_FAIT_PAR_MIYA}` : v }];
  });
}

/**
 * Les réponses reprises d'une tâche précédente (ORIGINE_DEJA_DONNEE) qui s'appliquent à ce parcours : elles ne sont
 * pas des champs postés, elles sont donc ajoutées à la demande pour être écrites dans la nouvelle mission.
 */
export function reponsesDejaDonnees(parcours: CleParcours | null, c: ContexteQuestions): Record<string, string> {
  return Object.fromEntries(questionsUtiles(parcours, c).connues.filter((x) => x.origine === ORIGINE_DEJA_DONNEE).map((x) => [x.question.id, x.valeur]));
}

/**
 * Une réponse posée (ou modifiée « pour ce dossier ») vide garde la réponse déjà donnée ; une réponse saisie la remplace.
 */
export function avecReponsesDejaDonnees(brutes: Readonly<Record<string, unknown>>, deja: Readonly<Record<string, string>>): Record<string, unknown> {
  const res: Record<string, unknown> = { ...brutes };
  for (const [id, v] of Object.entries(deja)) {
    const b = brutes[id];
    if (!(Array.isArray(b) ? b : [b]).some((x) => texte(x))) res[id] = v;
  }
  return res;
}

/** Les réponses qui demandent à Miya une opération, et les opérations qu'elles engagent. */
const REPONSES_QUI_ENGAGENT: readonly { question: string; valeur: string; operations: readonly string[] }[] = [
  { question: "commande.qui", valeur: "Miya", operations: ["auto.commande"] },
  { question: "apres_accord", valeur: "Finaliser la vente selon mandat", operations: ["auto.commande", "auto.facture"] },
];

/**
 * Une réponse du formulaire ne donne jamais à Miya plus que ce que le magasin a autorisé. Une réponse qui confie une
 * opération réglée sur « Je m'en occupe » est refusée (message pour l'opticien) ; réglée sur « Miya prépare, je
 * valide », elle est écrite pour le robot avec cette limite. Une décision absente compte comme « valider ».
 */
export function concilierReponses(
  reponses: Readonly<Record<string, string>>, decisions: Readonly<Record<string, Decision>>,
): { reponses: Record<string, string>; refus: string | null } {
  const res: Record<string, string> = { ...reponses };
  for (const r of REPONSES_QUI_ENGAGENT) {
    if (reponses[r.question] !== r.valeur) continue;
    const qn = QUESTIONS_TACHES.find((x) => x.id === r.question)!;
    const jamais = r.operations.filter((op) => (decisions[op] ?? "valider") === "jamais");
    if (jamais.length) {
      return { reponses: res, refus: `Vous avez répondu « Je m’en occupe » pour « ${jamais.map(libelleOperation).join(" » et « ")} » : ` +
        `Miya ne peut pas le faire. Changez la réponse à « ${qn.label} », ou cette autorisation dans « Mes habitudes et autorisations ».` };
    }
    const valider = r.operations.filter((op) => (decisions[op] ?? "valider") === "valider");
    if (valider.length) {
      res[r.question] = `${r.valeur}, en s’arrêtant avant de valider pour demander l’accord de l’opticien pour : ` +
        `${valider.map(libelleOperation).join(", ")} (autorisations du magasin)`;
    }
  }
  return { reponses: res, refus: null };
}
