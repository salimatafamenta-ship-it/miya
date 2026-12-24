// Liste « Dossiers » : l'état de traitement d'une demande de prise en charge, calculé uniquement à partir
// de ce qui est enregistré (étape du dossier, choix de la vente, dernière demande, missions, attente de document).
// Fonctions pures : aucune lecture en base ici. La règle d'or : sans preuve de dépôt, jamais « Envoyé en attente ».
import { PARCOURS, choixDepuisAncien } from "./departs";
import { estEnPause } from "./mission-pause";
import { attenteFacturationLunettes, dossierFerme, libelleAttente, phraseDeblocage } from "./pec-mixte";

export type EtatTraitement = "preparation" | "a_completer" | "pret_a_envoyer" | "envoye_attente" | "accord_recu" | "refus" | "a_reprendre";
type Ton = "" | "attention" | "succes" | "danger";

/** Les sept états, dans l'ordre du cahier. « ton » est la couleur de la pastille (classes .chip existantes). */
export const ETATS_TRAITEMENT: { id: EtatTraitement; libelle: string; ton: Ton }[] = [
  { id: "preparation", libelle: "Préparation", ton: "" },
  { id: "a_completer", libelle: "À compléter", ton: "attention" },
  { id: "pret_a_envoyer", libelle: "Prêt à envoyer", ton: "" },
  { id: "envoye_attente", libelle: "Envoyé en attente", ton: "" },
  { id: "accord_recu", libelle: "Accord reçu", ton: "succes" },
  { id: "refus", libelle: "Refus", ton: "danger" },
  { id: "a_reprendre", libelle: "À reprendre", ton: "attention" },
];
/** Valeur du filtre pour les dossiers qui n'ont aucune demande de prise en charge à suivre. */
export const SANS_DEMANDE = "sans_demande";
export const LIBELLE_SANS_DEMANDE = "Sans demande";

/** Dernière demande de prise en charge du dossier (ligne de `prises_en_charge`, avec les deux clés de `details`). */
export type DemandePec = {
  statut: string; plateforme?: string | null; organisme?: string | null; numero_pec?: string | null;
  montant_accorde?: number | string | null; motif?: string | null; date_validite?: string | null;
  /** `details.etat_envoi` : prepare, attente_verification, envoi_a_verifier, envoye. */
  etat_envoi?: string | null;
  /** `details.preuve` : { type: numero | capture | document, valeur, date }. */
  preuve?: unknown;
  created_at?: string | null; updated_at?: string | null;
};
export type MissionDossier = {
  id: string; type?: string | null; titre?: string | null; statut: string; resultat?: unknown;
  created_at: string; updated_at?: string | null;
  /** `donnees.savoir_faire_id` : le parcours exécuté (missions « executer_savoir_faire »). */
  savoir_faire_id?: string | null;
  /**
   * Mission « à valider » prévue à une date et pas encore partie : « Prévue le … » (prevueLe, lib/mission-prevue.ts,
   * calculé par l'appelant). Elle n'attend pas l'opticien : elle attend son jour.
   */
  prevue?: string | null;
  /**
   * Mission arrêtée réglée (même règle que la fiche du dossier : lib/fiche-dossier.ts, missionReglee), calculé par
   * l'appelant. Elle n'attend plus l'opticien : l'état du dossier se lit alors par son étape.
   */
  reglee?: boolean;
};
export type EntreeEtat = {
  etape: string;
  /** `dossiers.champs` (les 12 champs + `vente`). */
  champs?: unknown;
  /** `dossiers.attente` : documents manquants, depuis quand. */
  attente?: unknown;
  pec?: DemandePec | null;
  /** Toutes les missions du dossier, dans n'importe quel ordre. */
  missions?: MissionDossier[];
};
export type Echeance = { date: string; motif: string };
export type EtatDossier = {
  /** null : aucune demande de prise en charge à suivre pour ce dossier. */
  etat: EtatTraitement | null;
  libelle: string; ton: Ton;
  /** Pourquoi cet état, en une phrase. */
  raison: string;
  dernierResultat: string | null;
  prochainGeste: string;
  echeance: Echeance | null;
};

/** Délai après lequel un dossier en attente de document est classé « Sans suite » (même règle que lib/attente.ts). */
export const JOURS_AVANT_SANS_SUITE = 15;
/** Étapes qui viennent après la demande : sans demande enregistrée, il n'y a rien à suivre côté prise en charge. */
const ETAPES_APRES_DEMANDE = ["commande", "a_facturer", "facture", "paye", "clos", "sans_suite"];
/**
 * Étapes où le dossier a dépassé la commande : une vieille demande notée envoyée sans preuve n'y est plus « à reprendre ».
 * « Commandé » n'en fait pas partie : on peut commander avant la réponse de la mutuelle, l'envoi reste alors à vérifier.
 */
const ETAPES_APRES_COMMANDE = ["a_facturer", "facture", "paye", "clos", "sans_suite"];
/** Missions de rangement ou de formation : elles ne disent rien de la demande. */
export const MISSIONS_HORS_DEMANDE = ["archiver_document", "apprentissage"];
/** Missions qui n'envoient jamais de demande de prise en charge : commande, facture, annulation. */
const TYPES_SANS_ENVOI = ["commander_verres", "facturer_logiciel", "annuler_pec"];
/** Parcours publiés qui n'envoient aucune demande (devis, commande, facture, suivis, contrôle, annulation). */
const PARCOURS_SANS_ENVOI: string[] = [
  PARCOURS.devis, PARCOURS.annuler_pec, PARCOURS.commander, PARCOURS.controle, PARCOURS.facturer,
  PARCOURS.suivi_commandes, PARCOURS.suivi_paiements, PARCOURS.suivi_pec, PARCOURS.ventes_a_facturer,
];
/** La mission a pu déposer une demande (dans le doute, oui : mieux vaut vérifier que renvoyer en double). */
const peutAvoirEnvoye = (m: MissionDossier) => !TYPES_SANS_ENVOI.includes(texte(m.type)) && !PARCOURS_SANS_ENVOI.includes(texte(m.savoir_faire_id));
const ENVOI_A_VERIFIER = "Envoi à vérifier";
const ISSUES_PEC = ["envoyee", "accordee", "refusee", "annulee"];
/** Statuts de mission où Miya attend un geste de l'opticien. */
export const MISSION_ATTEND_OPTICIEN = ["prise_en_main", "besoin_humain", "a_valider", "attente_document", "pause_budget"];
/** Motif court affiché quand Miya n'a rien noté de plus précis (les mêmes mots servent à la raison de l'état). */
const MOTIFS_ATTENTE = {
  prise_en_main: "Miya vous demande de prendre la main",
  besoin_humain: "Miya a besoin de vous",
  pause_budget: "En pause : plafond de dépense atteint",
} as const;
const motifAValider = (m: MissionDossier) => `La mission${texte(m.titre) ? ` « ${court(m.titre, 60)} »` : ""} attend votre validation pour partir`;
/** Une mission prévue à une date : « La mission « … » est prévue le lundi 22 décembre 2026 ». */
const motifPrevue = (m: MissionDossier) => `La mission${texte(m.titre) ? ` « ${court(m.titre, 60)} »` : ""} est ${texte(m.prevue).replace(/^Prévue/, "prévue")}`;
const estPrevueDossier = (m: MissionDossier) => m.statut === "a_valider" && !!texte(m.prevue);

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
/** Une phrase courte pour une cellule : première ligne, coupée proprement. */
export function court(v: unknown, max = 140): string {
  const t = texte(v).replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}
/** Une date « AAAA-MM-JJ » qui existe au calendrier, sinon "" (le compte rendu de Miya est un texte libre). */
export function dateDuJour(v: unknown): string {
  const t = texte(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return "";
  const d = new Date(`${t}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === t ? t : "";
}
const jour = (iso: unknown) => {
  const d = new Date(texte(iso));
  return Number.isNaN(d.getTime()) ? "" : new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Paris" }).format(d);
};
const euros = (v: unknown) => {
  const n = Number(String(v ?? "").replace(",", "."));
  return v == null || v === "" || !Number.isFinite(n) ? "" : new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR" }).format(n);
};
const parDateDecroissante = (a: MissionDossier, b: MissionDossier) => (b.created_at ?? "").localeCompare(a.created_at ?? "") || b.id.localeCompare(a.id);

const fiche = (etat: EtatTraitement | null, raison: string, prochainGeste: string, dernierResultat: string | null = null, echeance: Echeance | null = null): EtatDossier => {
  const e = ETATS_TRAITEMENT.find((x) => x.id === etat);
  return { etat, libelle: e?.libelle ?? LIBELLE_SANS_DEMANDE, ton: e?.ton ?? "", raison, prochainGeste, dernierResultat, echeance };
};

export type Preuve = { type: "numero" | "capture" | "document"; valeur: string; date?: string };
/**
 * Preuve de dépôt d'une demande : `details.preuve` (numéro, capture ou document), sinon le numéro enregistré
 * sur la demande. La dernière capture d'écran d'une mission n'est pas une preuve.
 */
export function preuveDeDepot(pec: Pick<DemandePec, "preuve" | "numero_pec"> | null | undefined): Preuve | null {
  const p = objet(pec?.preuve);
  const type = texte(p.type);
  if ((type === "numero" || type === "capture" || type === "document") && texte(p.valeur)) {
    return { type, valeur: texte(p.valeur), ...(texte(p.date) ? { date: texte(p.date) } : {}) };
  }
  return texte(pec?.numero_pec) ? { type: "numero", valeur: texte(pec?.numero_pec) } : null;
}
const libellePreuve = (p: Preuve) => (p.type === "numero" ? `n° ${p.valeur}` : p.type === "capture" ? "capture de confirmation" : "document de dépôt");

/** La mission la plus récente qui concerne la demande (ni rangement de documents, ni essai de formation). */
export function missionDeReference(missions: MissionDossier[] | null | undefined): MissionDossier | null {
  return [...(missions ?? [])].sort(parDateDecroissante).find((m) => !MISSIONS_HORS_DEMANDE.includes(texte(m.type))) ?? null;
}

/** Ce que dit une demande enregistrée. null : elle est seulement préparée, on regarde alors les missions. */
function selonDemande(pec: DemandePec, source: "demande" | "mission"): EtatDossier | null {
  const numero = texte(pec.numero_pec);
  const suffixe = source === "mission" ? " D'après le compte rendu de Miya : la demande n'est pas encore enregistrée dans « Prises en charge »." : "";
  if (pec.statut === "accordee") {
    const montant = euros(pec.montant_accorde);
    return fiche("accord_recu", `Accord enregistré${numero ? ` (n° ${numero})` : ""}.${suffixe}`,
      "Poursuivre le dossier selon vos règles. Un accord ne vaut ni commande ni facture.",
      `Accord reçu${numero ? ` · n° ${numero}` : ""}${montant ? ` · ${montant} accordés` : ""}`,
      dateDuJour(pec.date_validite) ? { date: dateDuJour(pec.date_validite), motif: "Fin de validité de l'accord" } : null);
  }
  if (pec.statut === "refusee") {
    const motif = court(pec.motif, 120);
    return fiche("refus", `${motif ? `Motif : ${motif}` : "Motif non précisé."}${suffixe}`,
      "Corriger et renvoyer la demande, ou préparer une dérogation.", `Demande refusée${motif ? ` · ${motif}` : ""}`);
  }
  if (pec.statut === "annulee") {
    return fiche("a_reprendre", `La dernière demande a été annulée.${suffixe}`, "Refaire une demande si le client poursuit.", "Demande annulée");
  }
  if (pec.statut === "annulation_demandee") {
    return fiche("a_reprendre", "Annulation demandée, pas encore confirmée.", "Vérifier sur la plateforme que l'annulation est bien enregistrée.", "Annulation demandée");
  }
  // Le statut « envoyée » noté sur la demande (par l'opticien ou Miya) passe avant un état d'envoi plus ancien
  // (« préparé », « en attente de vérification ») : la fiche du site ne met pas `details` à jour quand on note l'envoi.
  const envoi = texte(pec.etat_envoi);
  if (envoi === "attente_verification" && pec.statut !== "envoyee") {
    return fiche("a_reprendre", "En attente de vérification : contrôlez la demande avant tout nouvel envoi.",
      "Vérifier la demande sur la plateforme, puis répondre à Miya dans la conversation.", "En attente de vérification");
  }
  if (envoi === "envoi_a_verifier" || envoi === "envoye" || pec.statut === "envoyee") {
    const preuve = envoi === "envoi_a_verifier" ? null : preuveDeDepot(pec);
    if (!preuve) {
      return fiche("a_reprendre", `Envoi à vérifier : aucune preuve de dépôt enregistrée (numéro, accusé ou capture).${suffixe}`,
        "Vérifier sur la plateforme que la demande est bien déposée, puis noter son numéro dans la fiche. Ne pas renvoyer à l'aveugle.", ENVOI_A_VERIFIER);
    }
    const quand = jour(preuve.date ?? pec.updated_at);
    return fiche("envoye_attente", `Preuve de dépôt : ${libellePreuve(preuve)}.${suffixe}`,
      "Attendre la réponse de la mutuelle. Vous pouvez traiter le dossier suivant.",
      `Demande envoyée${quand ? ` le ${quand}` : ""}${preuve.type === "numero" ? ` · n° ${preuve.valeur}` : ""}`);
  }
  return null;
}

/**
 * État de traitement d'un dossier. Ordre des règles :
 * 1. la dernière demande enregistrée (accord, refus, annulation, envoi avec ou sans preuve) ;
 * 2. à défaut de demande, le compte rendu de la dernière mission terminée qui porte un résultat de prise en charge ;
 * 3. un document manquant, puis la mission la plus récente quand elle attend l'opticien ou a échoué ;
 * 4. ce que l'opticien a indiqué à la création (« Accord déjà reçu », « PEC envoyée ») ;
 * 5. la mission en file ou en cours, puis l'étape du dossier.
 */
export function etatDuDossier(e: EntreeEtat): EtatDossier {
  const champs = objet(e.champs);
  const vente = objet(champs.vente);
  const missions = [...(e.missions ?? [])].sort(parDateDecroissante);
  const ref = missionDeReference(missions);
  // Une mission arrêtée réglée n'attend plus rien : ni « Miya a besoin de vous », ni « La mission a échoué »
  const arretee = ref?.reglee ? null : ref;
  const res = objet(ref?.resultat);
  const compteRendu = court(res.resume ?? res.raison ?? res.erreur) || null;
  const preparee = !!e.pec;

  // 1 et 2. Ce qui est enregistré sur la demande, ou noté par Miya en fin de mission. Un dossier déjà à facturer,
  // facturé, payé ou clos n'est pas présenté comme une demande à reprendre parce qu'un ancien envoi est sans preuve.
  const selonEtape = (r: EtatDossier | null) => (r?.etat === "a_reprendre" && r.dernierResultat === ENVOI_A_VERIFIER && ETAPES_APRES_COMMANDE.includes(e.etape)
    ? fiche(null, "Ancienne demande notée envoyée sans preuve de dépôt enregistrée : le dossier a déjà avancé.", "Suivre le dossier par son étape.", "Envoi non confirmé")
    : r);
  if (e.pec) {
    const r = selonEtape(selonDemande(e.pec, "demande"));
    if (r) return r;
  } else {
    const issue = missions.find((m) => m.statut === "terminee" && ISSUES_PEC.includes(texte(objet(m.resultat).statut_pec)));
    if (issue) {
      const r = objet(issue.resultat);
      const virtuelle: DemandePec = {
        // Compte rendu du robot à jour : seul `numero_pec` est un n° de PEC (`numero` peut être celui d'une facture)
        statut: texte(r.statut_pec), numero_pec: texte("numero_pec" in r ? r.numero_pec : r.numero), motif: texte(r.motif), updated_at: issue.updated_at ?? issue.created_at,
        montant_accorde: typeof r.montant_accorde === "number" ? r.montant_accorde : null, date_validite: dateDuJour(r.date_validite) || null,
      };
      const etat = selonEtape(selonDemande(virtuelle, "mission"));
      if (etat) return etat;
    }
  }

  // 3. Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : aucune demande ne part encore
  // (jamais pour un dossier « Clos » ou « Sans suite » : sa demande lentilles ne partira pas)
  const lunettes = e.etape === "attente_document" || dossierFerme(e.etape) ? null : attenteFacturationLunettes(e.attente);
  if (lunettes) {
    // Le statut demandé par l'opticienne (« En attente de facturation des lunettes ») ; le filtre le range en préparation
    return { ...fiche("preparation", `${libelleAttente(lunettes)}${lunettes.plateforme ? ` (${lunettes.plateforme})` : ""} : la demande lentilles ne part pas encore.`,
      phraseDeblocage(lunettes), null), libelle: libelleAttente(lunettes), ton: "attention" };
  }
  // Document manquant : le dossier ou la mission l'attend
  const attente = objet(e.attente);
  if (e.etape === "attente_document" || arretee?.statut === "attente_document") {
    const documents = [attente.documents, res.documents].flatMap((d) => (Array.isArray(d) ? d.map(texte).filter(Boolean) : []));
    const liste = [...new Set(documents)].join(", ");
    const depuis = new Date(texte(attente.depuis));
    const limite = e.etape === "attente_document" && !Number.isNaN(depuis.getTime())
      ? { date: new Date(depuis.getTime() + JOURS_AVANT_SANS_SUITE * 86400_000).toISOString().slice(0, 10), motif: "Classé « Sans suite » sans le document" } : null;
    return fiche("a_completer", liste ? `Document manquant : ${liste}.` : "Un document manque pour continuer.",
      "Ajouter le document dans la fiche : Miya reprend toute seule.", compteRendu, limite);
  }
  // Mission en pause (ou son repli « besoin de vous » avant la mise à jour de la base) : rien n'est perdu, elle attend « Reprendre »
  if (arretee && estEnPause(arretee)) {
    return fiche("a_reprendre", "La mission est en pause : ce que Miya a déjà fait est gardé.",
      "Cliquer sur « Reprendre » : Miya continue d'où elle s'est arrêtée.", compteRendu);
  }
  if (arretee && ["prise_en_main", "besoin_humain"].includes(arretee.statut)) {
    const motif = arretee.statut === "besoin_humain" ? court(res.raison) || `${MOTIFS_ATTENTE.besoin_humain}.` : `${MOTIFS_ATTENTE.prise_en_main}.`;
    return fiche("a_reprendre", motif, "Répondre à Miya dans la conversation du dossier.", "Miya s'est arrêtée et attend votre réponse");
  }
  if (arretee?.statut === "pause_budget") {
    return fiche("a_reprendre", `${MOTIFS_ATTENTE.pause_budget}.`, "Reprendre la mission depuis la page des missions.", compteRendu);
  }
  if (arretee?.statut === "echec") {
    return fiche("a_reprendre", compteRendu ? `La mission a échoué : ${compteRendu}` : "La mission a échoué.",
      "Vérifier ce qui a été fait sur la plateforme, puis relancer la mission.", compteRendu);
  }
  if (ref?.statut === "annulee") {
    return fiche("a_reprendre", "La mission a été arrêtée avant la fin.", "Vérifier ce qui a été fait avant de relancer.", compteRendu);
  }

  // 4. Ce que l'opticien a indiqué à la création du dossier
  const choix = choixDepuisAncien(texte(objet(vente.point).id))?.id;
  const reference = texte(champs.numero_pec);
  if (choix === "accord_recu") {
    return fiche("accord_recu", "Accord indiqué par vous à la création du dossier, pas encore vérifié par Miya.",
      "Poursuivre le dossier selon vos règles. Un accord ne vaut ni commande ni facture.",
      `Accord indiqué à la création${reference ? ` · n° ${reference}` : ""}`);
  }
  if (choix === "pec_envoyee" && reference) {
    return fiche("envoye_attente", `Demande indiquée comme envoyée, référence n° ${reference}.`,
      "Attendre la réponse de la mutuelle. Vous pouvez traiter le dossier suivant.", `Demande déjà envoyée · n° ${reference}`);
  }

  // 5. Mission prête, en file ou en cours
  if (ref && estPrevueDossier(ref)) {
    return fiche("preparation", `${motifPrevue(ref)}.`,
      "Rien à faire d’ici là : elle partira d’elle-même ce jour-là. Vous pouvez aussi la lancer plus tôt depuis sa page.", null);
  }
  if (ref?.statut === "a_valider") {
    return fiche("pret_a_envoyer", `${motifAValider(ref)}.`, "Valider la mission pour la lancer.", null);
  }
  if (ref?.statut === "en_attente" || ref?.statut === "en_cours") {
    return fiche("preparation", ref.statut === "en_cours" ? "Miya travaille sur ce dossier." : "La mission attend son tour dans la file de Miya.",
      "Rien à faire pour l'instant. Vous pouvez traiter le dossier suivant.", null);
  }
  if (choix === "pec_envoyee") {
    return fiche("a_reprendre", "Demande indiquée comme envoyée, sans numéro ni accusé enregistré.",
      "Noter la référence de la demande dans la fiche, ou demander à Miya de consulter la réponse.", compteRendu);
  }
  if (ref?.statut === "terminee") {
    if (preparee) return fiche("pret_a_envoyer", "Demande préparée, envoi non enregistré.", "Envoyer la demande, puis noter l'envoi dans la fiche.", compteRendu);
    if (texte(vente.mode) === "preparer_sans_envoyer") {
      return fiche("pret_a_envoyer", "Préparé sans envoi, comme vous l'avez demandé.", "Vérifier la préparation, puis confier l'envoi à Miya.", compteRendu);
    }
    // Seulement si la mission a pu déposer une demande : une étape de processus, un devis ou une commande n'envoient rien
    if (e.etape === "pec_a_faire" && peutAvoirEnvoye(ref)) {
      return fiche("a_reprendre", "Miya a terminé sans enregistrer d'envoi ni de numéro de demande.",
        "Vérifier sur la plateforme si la demande est partie avant de relancer.", compteRendu);
    }
  }
  if (preparee) return fiche("pret_a_envoyer", "Demande préparée, pas encore envoyée.", "Envoyer la demande, ou la confier à Miya depuis la fiche.", null);

  // Pas de demande à suivre : vente sans tiers payant, ou dossier déjà plus loin sans demande enregistrée
  if (/sans tiers payant/i.test(texte(vente.couverture))) {
    return fiche(null, "Vente sans tiers payant : pas de demande de prise en charge.", "Suivre le dossier par son étape.", compteRendu);
  }
  if (ETAPES_APRES_DEMANDE.includes(e.etape)) {
    return fiche(null, "Aucune demande de prise en charge enregistrée pour ce dossier.", "Suivre le dossier par son étape.", compteRendu);
  }
  return fiche("preparation", ref ? "Aucune demande de prise en charge n'a encore été lancée." : "Dossier créé : rien n'a encore été confié à Miya.",
    "Confier la demande à Miya depuis la fiche du dossier.", compteRendu);
}

// ---------------------------------------------------------------- Plateforme

/** Clé de comparaison d'un nom de plateforme : sans majuscules, accents ni espaces en trop. */
export const clePlateforme = (nom: string) => nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const PLATEFORMES_VIDES = ["", "je ne sais pas", "tiers payant", "a identifier", "je ne sais pas / a identifier"];
/**
 * Plateforme d'un dossier : celle de la dernière demande, sinon celle choisie à la vente.
 * null quand elle n'est pas connue (le filtre range alors le dossier sous « Non renseignée »).
 */
export function plateformeDuDossier(champs: unknown, pec?: Pick<DemandePec, "plateforme"> | null): string | null {
  for (const nom of [texte(pec?.plateforme), texte(objet(objet(champs).vente).plateforme)]) {
    if (!PLATEFORMES_VIDES.includes(clePlateforme(nom))) return nom;
  }
  return null;
}
export const PLATEFORME_NON_RENSEIGNEE = "non_renseignee";

// ---------------------------------------------------------------- File de Miya

export type FileDossier =
  | { genre: "opticien"; missionId: string; motif: string; /** Statut de la mission (à valider, en pause…). */ statut: string }
  | { genre: "en_cours"; missionId: string }
  | { genre: "file"; missionId: string; position: number | null }
  /** Mission prévue à une date : elle attend son jour, pas l'opticien. « libelle » : « Prévue le … ». */
  | { genre: "prevue"; missionId: string; libelle: string }
  /** Mission en pause : ni bloquée ni urgente, elle attend « Reprendre ». */
  | { genre: "pause"; missionId: string }
  | null;

/** Position de chaque mission « en attente » du magasin, par ancienneté (1 = la prochaine à partir). */
export function positionsDansLaFile(enAttente: { id: string; created_at: string }[]): Map<string, number> {
  const tri = [...enAttente].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? "") || a.id.localeCompare(b.id));
  return new Map(tri.map((m, i) => [m.id, i + 1]));
}

/**
 * Où en est Miya sur ce dossier : elle attend l'opticien (motif court), elle travaille, ou la mission attend
 * son tour (position dans la file du magasin). `motifs` : question posée par Miya pour une mission en prise en main.
 */
export function fileDuDossier(
  missions: MissionDossier[] | null | undefined, positions: Map<string, number>,
  o: { attente?: unknown; motifs?: Map<string, string> } = {},
): FileDossier {
  const liste = [...(missions ?? [])].sort(parDateDecroissante);
  const bloquee = liste.find((m) => MISSION_ATTEND_OPTICIEN.includes(m.statut) && !estPrevueDossier(m) && !m.reglee && !estEnPause(m));
  if (bloquee) {
    const res = objet(bloquee.resultat);
    const documents = [res.documents, objet(o.attente).documents].flatMap((d) => (Array.isArray(d) ? d.map(texte).filter(Boolean) : []));
    const motif = {
      prise_en_main: court(o.motifs?.get(bloquee.id), 110) || MOTIFS_ATTENTE.prise_en_main,
      besoin_humain: court(res.raison, 110) || MOTIFS_ATTENTE.besoin_humain,
      a_valider: motifAValider(bloquee),
      attente_document: documents.length ? `Document manquant : ${court([...new Set(documents)].join(", "), 90)}` : "Un document manque pour continuer",
      pause_budget: MOTIFS_ATTENTE.pause_budget,
    }[bloquee.statut] ?? "Miya attend votre réponse";
    return { genre: "opticien", missionId: bloquee.id, motif, statut: bloquee.statut };
  }
  const active = liste.find((m) => m.statut === "en_cours");
  if (active) return { genre: "en_cours", missionId: active.id };
  // Position inconnue (file non chargée) : la mission reste signalée « en attente », sans numéro inventé
  const rang = (m: MissionDossier) => positions.get(m.id) ?? Number.MAX_SAFE_INTEGER;
  const enFile = liste.filter((m) => m.statut === "en_attente").sort((a, b) => rang(a) - rang(b))[0];
  if (enFile) return { genre: "file", missionId: enFile.id, position: positions.get(enFile.id) ?? null };
  const enPause = liste.find((m) => estEnPause(m) && !m.reglee);
  if (enPause) return { genre: "pause", missionId: enPause.id };
  const prevue = liste.find(estPrevueDossier);
  return prevue ? { genre: "prevue", missionId: prevue.id, libelle: texte(prevue.prevue) } : null;
}

// ---------------------------------------------------------------- Lignes et compteur

type LigneBase = { id: string; parent_id?: string | null };
/**
 * Une ligne par dossier, chaque dossier une seule fois : un sous-dossier se range sous son dossier principal
 * quand celui-ci est dans la liste, sinon il a sa propre ligne. Le compteur de la page est le nombre de lignes.
 */
export function lignesDossiers<T extends LigneBase>(dossiers: T[]): { d: T; niveau: number }[] {
  const uniques = [...new Map(dossiers.map((d) => [d.id, d])).values()];
  const ids = new Set(uniques.map((d) => d.id));
  const enfants = new Map<string, T[]>();
  for (const d of uniques) {
    if (d.parent_id && d.parent_id !== d.id && ids.has(d.parent_id)) enfants.set(d.parent_id, [...(enfants.get(d.parent_id) ?? []), d]);
  }
  const lignes: { d: T; niveau: number }[] = [];
  const vus = new Set<string>();
  const poser = (d: T, niveau: number) => {
    if (vus.has(d.id)) return;
    vus.add(d.id);
    lignes.push({ d, niveau });
    for (const enfant of enfants.get(d.id) ?? []) poser(enfant, niveau + 1);
  };
  for (const d of uniques) if (!d.parent_id || d.parent_id === d.id || !ids.has(d.parent_id)) poser(d, 0);
  // Rattachements en boucle (ne devrait pas arriver) : ces dossiers gardent quand même leur ligne
  for (const d of uniques) poser(d, 0);
  return lignes;
}
