// Fiche dossier : ce qui s'affiche dans les six onglets, calculé à partir de ce qui est déjà enregistré.
// Fonctions pures (aucune lecture en base, aucune écriture). Règle commune : rien d'inventé, une information
// absente s'affiche « non renseigné ».
import { ETAPES, ETAPE_LIBELLE } from "./dossiers";
import { commandeDeLaPaire, garantieConfirmee, type SuiviVente } from "./vente-suivi";
import { estMissionFacturation, factureNonEnvoyee, jourParis, libelleFactureNonEnvoyee, plateformeAFacturer, type MissionAFacturer } from "./facture-logiciel";
import { operationDuType, operationsDuSavoir } from "./garde-mission";
import { PARCOURS } from "./departs";
import { faitCommande, faitDesChamps } from "./detail-dossier";
import { pauseDeLaMission, phrasePause, STATUT_EN_PAUSE } from "./mission-pause";
import { estGenreDocument, genreDuNom, libelleGenre } from "./nom-document";

export const NON_RENSEIGNE = "non renseigné";
/** Facture en brouillon : préparée par Miya, pas encore créée dans le logiciel du magasin (lib/facture-emission.ts). */
export const FACTURE_PREPAREE = "Facture préparée, à confirmer dans le logiciel";

export type LigneInfo = { label: string; valeur: string; absent?: boolean; detail?: string };

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const objet = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const ligne = (label: string, valeur: unknown, detail?: string): LigneInfo => {
  const v = texte(valeur);
  return v ? { label, valeur: v, ...(detail ? { detail } : {}) } : { label, valeur: NON_RENSEIGNE, absent: true, ...(detail ? { detail } : {}) };
};

/**
 * Montant en euros. Les champs du dossier sont du texte libre (« 1 250 », « 250 € », « 1.250,50 ») : espaces et
 * symbole € sont ignorés ; un texte qui reste illisible s'affiche tel quel (il est enregistré, donc pas « non renseigné »).
 */
export const euro = (v: unknown) => {
  const brut = texte(v);
  if (!brut) return NON_RENSEIGNE;
  let s = brut.replace(/[\s\u00a0\u202f€]/g, "");
  // Écriture française : la virgule est la décimale, les points séparent les milliers
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  const n = s ? Number(s) : NaN;
  return Number.isFinite(n) ? n.toLocaleString("fr-FR", { style: "currency", currency: "EUR" }) : brut;
};
export const jour = (v: unknown) => {
  const d = typeof v === "string" && v ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : NON_RENSEIGNE;
};

// ---------------------------------------------------------------- Documents

export const FILTRES_DOCUMENTS = [
  { id: "tous", label: "Tous" }, { id: "manquants", label: "Manquants" },
  { id: "imprimer", label: "À imprimer" }, { id: "signer", label: "À faire signer" },
] as const;
export type FiltreDocuments = (typeof FILTRES_DOCUMENTS)[number]["id"];

export type ClasseDocument = { genre: string | null; aImprimer: boolean; aFaireSigner: boolean };

/**
 * Range un document d'après son genre enregistré (colonne `genre`, documents rangés depuis le 23/12), sinon d'après
 * son nom (anciens noms « Ordonnance - scan.jpg » comme nouveaux noms « MARTIN SOPHIE ORDOS LUNETTES 2026.jpg »,
 * lib/nom-document.ts) et sa provenance. Aucune colonne ne dit « à imprimer » ou « à signer » : la règle est
 * volontairement simple et lisible.
 *  - à faire signer : un devis qui n'est pas encore signé, un mandat, un document nommé « à signer » ;
 *  - à imprimer : fiche atelier, accord, devis à signer, facture, et tout ce que Miya a créé elle-même.
 */
export function classerDocument(doc: { nom: string; source?: string | null; genre?: string | null }): ClasseDocument {
  const n = doc.nom.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const signe = /\bsigne(e|s|es)?\b/.test(n);
  // Genre enregistré (« autre » compris) : il l'emporte sur le nom ; sans genre, le nom décide
  const genre = libelleGenre(estGenreDocument(doc.genre) ? doc.genre : genreDuNom(doc.nom));
  const aFaireSigner = !signe && (genre === "Devis" || genre === "Mandat" || /a (faire )?signer/.test(n));
  const aImprimer = aFaireSigner || genre === "Fiche atelier" || genre === "Accord PEC" || genre === "Facture" || doc.source === "genere";
  return { genre, aImprimer, aFaireSigner };
}

/** Documents que Miya attend pour ce dossier (liste écrite quand le dossier passe « En attente de document »). */
export function documentsManquants(attente: unknown): string[] {
  const liste = objet(attente).documents;
  return Array.isArray(liste) ? liste.map(texte).filter(Boolean) : [];
}

/** Délai existant de la plateforme (lib/attente.ts) : sans document, le dossier est classé « Sans suite ». */
export const JOURS_SANS_SUITE = 15;

// ---------------------------------------------------------------- Parcours

export type EtapeParcours = { id: string; libelle: string; blocage?: string };
export type EtatParcours = {
  cle: "pret" | "lancee" | "en_cours" | "bloque" | "termine";
  libelle: string;
  ton: "" | "attention" | "succes";
  /** Ce qui se passe, ou ce qui manque pour un parcours bloqué. */
  detail: string;
};

/**
 * « prevue » n'est pas un statut de la base : c'est une mission « à valider » prévue à une date, pas encore partie
 * (prevueLe, lib/mission-prevue.ts). L'appelant la passe ainsi pour qu'elle ne soit pas dite « à valider ».
 */
export const STATUT_PREVUE = "prevue";
/**
 * « reglee » n'est pas non plus un statut de la base : c'est une mission arrêtée (échec, besoin de vous…) que le dossier
 * a dépassée sans elle (missionReglee). Son vrai statut reste en base ; la fiche la voit comme finie.
 */
export const STATUT_REGLEE = "reglee";
const MISSION_ACTIVE = ["a_valider", "en_attente", "en_cours", "prise_en_main", STATUT_PREVUE];
const MISSION_BLOQUEE = ["besoin_humain", "attente_document", "pause_budget", "echec", "annulee"];
export const MISSION_LIBELLE: Record<string, string> = {
  a_valider: "à valider", en_attente: "en attente", en_cours: "en cours", prise_en_main: "prise en main",
  terminee: "terminée", echec: "échec", besoin_humain: "besoin de vous", attente_document: "en attente de document",
  annulee: "annulée", pause_budget: "en pause (budget)", [STATUT_EN_PAUSE]: "en pause",
  [STATUT_PREVUE]: "prévue à une date", [STATUT_REGLEE]: "réglée par vous",
};
/** Le même état, dit dans une phrase : « Une mission a besoin de vous. » plutôt que « est besoin de vous ». */
const MISSION_PHRASE: Record<string, string> = {
  a_valider: "attend votre validation", en_attente: "attend son tour", en_cours: "est en cours", prise_en_main: "est entre vos mains",
  terminee: "est terminée", echec: "a échoué", besoin_humain: "a besoin de vous", attente_document: "attend un document",
  annulee: "a été annulée", pause_budget: "est en pause (budget atteint)", [STATUT_EN_PAUSE]: "est en pause",
  [STATUT_PREVUE]: "attend son jour de départ",
  [STATUT_REGLEE]: "a été réglée par vous",
};
const phraseMission = (statut: string) => MISSION_PHRASE[statut] ?? `est ${MISSION_LIBELLE[statut] ?? statut}`;

// ---------------------------------------------------------------- Mission réglée sans elle

/**
 * Statuts d'une mission arrêtée : elle attend l'opticien ou a échoué. Seule une mission arrêtée peut être « réglée » ;
 * jamais une mission qui tourne, attend son tour, attend une validation ou est prévue à une date. Une mission en pause
 * attend « Reprendre » : elle peut aussi être réglée (« C'est réglé », ou dossier allé plus loin sans elle).
 */
export const STATUTS_ARRETES = ["echec", "besoin_humain", "attente_document", "pause_budget", STATUT_EN_PAUSE] as const;

/**
 * Pourquoi une mission arrêtée ne compte plus : « opticien » (il l'a dit : « C'est réglé », ou dans la conversation),
 * « facture » (la facture du dossier est entièrement faite), « dossier » (le dossier est allé plus loin).
 */
export type MissionReglee = { raison: string; par: "opticien" | "facture" | "dossier" };

/**
 * L'étape du dossier à partir de laquelle une mission est dépassée, d'après son opération principale (lib/garde-mission.ts).
 * « En attente de document » n'est jamais « plus loin ». Une opération absente de cette table (devis, annulation,
 * modification ou dérogation d'une PEC, parcours de suivi, tâche du magasin…) n'est réglée que par l'opticien ou un
 * dossier fini.
 * Le seuil d'une demande de prise en charge est « Commandé », pas « Devis » : le site met lui-même le dossier au devis
 * en créant la mission « Dossier PEC complet » (lib/missions.ts), et plusieurs départs le créent au devis avant toute
 * demande (lib/departs.ts). « Devis » ne prouve donc pas que la demande est faite.
 */
export const ETAPE_QUI_REGLE: Readonly<Record<string, string>> = {
  // Demande de prise en charge : réglée quand le dossier est commandé ou plus loin
  "auto.pec": "commande",
  // Commande : réglée quand le dossier est à facturer ou plus loin
  "auto.commande": "a_facturer", "auto.commande_lentilles": "a_facturer",
  // Relance et lettrage des paiements : réglés quand le dossier est payé ou clos
  "auto.relance": "paye", "auto.lettrage": "paye",
};
/** Un dossier fini : plus aucune mission arrêtée n'y attend rien. */
const DOSSIER_FINI = ["paye", "clos", "sans_suite"];
/**
 * Ce qui se lance justement sur un dossier fini (annuler une prise en charge quand le client renonce, répondre à un
 * contrôle de la mutuelle après le paiement) : un dossier fini ne les règle pas, seul l'opticien le peut.
 */
const OPERATIONS_APRES_LA_FIN = ["auto.annuler_pec"];
const PARCOURS_APRES_LA_FIN: readonly string[] = [PARCOURS.annuler_pec, PARCOURS.controle];

/** Une mission telle que la fiche la lit (colonnes et lectures à plat de `donnees`). */
export type MissionAReglee = Omit<MissionAFacturer, "type"> & {
  type?: string | null; statut: string; created_at?: string | null;
  /** Dernière mise à jour de la mission : une reprise la change, le marquage « réglée » non (voir regleeEnregistree). */
  updated_at?: string | null;
  /** Référence Miya de la facture d'une mission « Facturer et télétransmettre » (`donnees.numero`). */
  numero?: string | null;
  /** Résultat de la mission (`resultat.raison` d'une mission annulée par « Changer de tâche » ou « Annuler »). */
  resultat?: unknown;
  /** `donnees.reglee`, lu à plat (sinon lu dans `donnees`). */
  reglee?: unknown;
};
export type FactureReelle = { numero: string; statut: string; details?: unknown; created_at?: string | null };
export type DossierReel = { etape: string; factures?: readonly FactureReelle[] };

const instant = (v: unknown) => { const t = typeof v === "string" && v ? new Date(v).getTime() : NaN; return Number.isNaN(t) ? null : t; };

/**
 * Ce que l'opticien (ou un bouton de facture) a écrit dans `donnees.reglee`, ou null. Le marquage ne touche pas à
 * `updated_at` ; toute reprise de la mission le met à jour. Une mission mise à jour après son marquage est donc
 * repartie depuis (même par un chemin qui n'a pas retiré la marque) : la marque ne compte plus, son nouvel arrêt
 * s'affiche.
 */
export function regleeEnregistree(v: unknown, misAJour?: string | null): MissionReglee | null {
  if (!v) return null;
  const r = objet(v);
  const le = instant(r.le), maj = instant(misAJour);
  if (le !== null && maj !== null && maj > le) return null;
  const facture = texte(r.facture);
  // Facture faite dans le logiciel, à facturer par l'opticien sur le portail de la plateforme (« Facturé sur le
  // logiciel, pas sur la plateforme ») : le travail continue dans « À facturer sur les plateformes »
  const plateforme = texte(r.plateforme);
  if (r.par === "facture" && facture && plateforme) return { raison: `À facturer par vous sur ${plateforme}`, par: "facture" };
  if (r.par === "facture" && facture) return { raison: `Facture n° ${facture} enregistrée`, par: "facture" };
  return { raison: "Réglé par vous", par: "opticien" };
}

/**
 * Seulement ce que `donnees.reglee` dit d'une mission arrêtée (sans lire le dossier) : pour les listes de missions,
 * qui n'ont ni l'étape ni les factures du dossier sous la main. La fiche du dossier utilise missionReglee.
 */
export function regleeDite(m: { statut: string; donnees?: unknown; updated_at?: string | null }): MissionReglee | null {
  return (STATUTS_ARRETES as readonly string[]).includes(m.statut) ? regleeEnregistree(objet(m.donnees).reglee, m.updated_at) : null;
}

/** L'opération principale d'une mission : parcours publié (`donnees.savoir_faire_id`) ou ancienne mission d'assistant. */
export function operationPrincipale(m: { type?: string | null; savoir_faire_id?: string | null; donnees?: unknown }): string | null {
  if (m.type === "executer_savoir_faire") {
    const savoir = texte(m.savoir_faire_id ?? objet(m.donnees).savoir_faire_id);
    return savoir ? operationsDuSavoir({ id: savoir }).principale : null;
  }
  return m.type ? operationDuType(m.type) : null;
}

const rang = (etape: string) => (ETAPES as readonly string[]).indexOf(etape);
/** Le dossier est-il à cette étape ou plus loin ? « En attente de document » ne l'est jamais. */
const etapeAtteinte = (etape: string, seuil: string) => etape !== "attente_document" && rang(etape) >= 0 && rang(seuil) >= 0 && rang(etape) >= rang(seuil);

/** Statuts d'une facture qui ne peuvent venir que d'un envoi fait (envoyée, payée, en retard de paiement). */
const FACTURE_PARTIE = ["envoyee", "payee", "payee_partiel", "en_retard"];

/**
 * Une facture entièrement faite, avec une preuve réelle : envoyée à la mutuelle ou facturée sur la plateforme
 * (`details.envoi_mutuelle = "envoyee"`), ou un statut qui suppose l'envoi (envoyée, payée, en retard). « Émise »
 * seule ne suffit pas : une vente avec garanties a sa facture « émise » par Miya AVANT la mission qui doit la créer
 * dans le logiciel (lib/facture-emission.ts), et « la facture existe dans le logiciel » ne dit rien de sa
 * télétransmission. Jamais une facture « pas encore envoyée » ni « à facturer sur une plateforme ».
 */
function factureEntierementFaite(f: FactureReelle): boolean {
  if (["brouillon", "annulee"].includes(f.statut) || factureNonEnvoyee([f]) || plateformeAFacturer(f)) return false;
  return objet(f.details).envoi_mutuelle === "envoyee" || FACTURE_PARTIE.includes(f.statut);
}

/**
 * La facture du dossier qui fait le travail d'une mission de facturation : entièrement faite (factureEntierementFaite)
 * et liée à cette mission (même numéro, `details.mission_id`), ou enregistrée ou envoyée depuis son lancement (une
 * facture enregistrée avant la mission puis envoyée après compte : c'est le travail que la mission devait finir).
 * La plus récente d'abord.
 */
export function factureFaitePour(m: MissionAReglee & { id?: string }, factures: readonly FactureReelle[]): FactureReelle | null {
  const numeros = [texte(m.numero), texte(objet(m.donnees).numero)].filter(Boolean);
  const lancee = m.created_at ? jourParis(m.created_at) : "";
  const liee = (f: FactureReelle) => {
    const d = objet(f.details);
    if (m.id && texte(d.mission_id) === m.id) return true;
    if (numeros.some((n) => n === f.numero || n === texte(d.numero_logiciel))) return true;
    if (!f.created_at || !m.created_at || f.created_at >= m.created_at) return true;
    return !!texte(d.envoyee_le) && texte(d.envoyee_le) >= lancee;
  };
  return [...factures].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))
    .find((f) => factureEntierementFaite(f) && liee(f)) ?? null;
}

/**
 * Une mission arrêtée est-elle réglée, le dossier ayant avancé sans elle ? Rend la raison, sinon null. Dans cet ordre :
 * a) l'opticien l'a dit (`donnees.reglee`) ;
 * b) le dossier est payé, clos ou sans suite (sauf une annulation de PEC ou une réponse à un contrôle, qui se lancent
 *    justement après la fin du dossier) ;
 * c) mission de facturation : une facture entièrement faite (voir factureFaitePour). Tant que l'envoi reste à faire, la
 *    mission n'est PAS réglée : sa carte et « Reprendre » restent, c'est ainsi que Miya finit l'envoi ;
 * d) autre mission : le dossier a atteint l'étape de ETAPE_QUI_REGLE pour son opération principale. Jamais une mission
 *    « besoin de vous » : sa question reste posée tant que l'opticien n'y a pas répondu ou n'a pas dit « C'est réglé ».
 * Le statut de la mission n'est jamais changé : un échec reste un échec, la fiche le voit seulement comme réglé.
 */
export function missionReglee(m: MissionAReglee & { id?: string }, dossier: DossierReel): MissionReglee | null {
  // Annulée par l'opticien avant que Miya commence, ou remplacée par « Changer de tâche » : rien n'attend, ce n'est
  // pas un blocage (le dossier ne doit pas afficher « Parcours bloqué »)
  if (m.statut === "annulee") {
    const raison = texte(objet(m.resultat).raison);
    return /^(Remplacée par|Annulée par l’opticien avant)/.test(raison) ? { raison: raison.replace(/[ .:]+rien n’a été fait\.?$/, ""), par: "opticien" } : null;
  }
  if (!(STATUTS_ARRETES as readonly string[]).includes(m.statut)) return null;
  const dite = regleeEnregistree(m.reglee ?? objet(m.donnees).reglee, m.updated_at);
  if (dite) return dite;
  const operation = operationPrincipale(m);
  const apresLaFin = (!!operation && OPERATIONS_APRES_LA_FIN.includes(operation))
    || (m.type === "executer_savoir_faire" && PARCOURS_APRES_LA_FIN.includes(texte(m.savoir_faire_id ?? objet(m.donnees).savoir_faire_id)));
  if (apresLaFin) return null;
  if (DOSSIER_FINI.includes(dossier.etape)) return { raison: `Dossier classé « ${ETAPE_LIBELLE[dossier.etape]} »`, par: "dossier" };
  if (estMissionFacturation({ ...m, type: m.type ?? "" })) {
    const f = factureFaitePour(m, dossier.factures ?? []);
    return f ? { raison: `Facture n° ${f.numero} enregistrée`, par: "facture" } : null;
  }
  if (m.statut === "besoin_humain") return null;
  const seuil = operation ? ETAPE_QUI_REGLE[operation] : undefined;
  return seuil && etapeAtteinte(dossier.etape, seuil)
    ? { raison: `Dossier passé à « ${ETAPE_LIBELLE[dossier.etape]} »`, par: "dossier" } : null;
}

const minusculeDevant = (s: string) => s.charAt(0).toLocaleLowerCase("fr") + s.slice(1);
/** « réglée par vous », ou « réglée : facture n° 5438 enregistrée ». */
export const libelleReglee = (r: MissionReglee) => (r.par === "opticien" ? MISSION_LIBELLE[STATUT_REGLEE] : `réglée : ${minusculeDevant(r.raison)}`);
/** « a été réglée par vous », ou « a été réglée : dossier passé à « Commandé » ». */
export const phraseReglee = (r: MissionReglee) => (r.par === "opticien" ? MISSION_PHRASE[STATUT_REGLEE] : `a été réglée : ${minusculeDevant(r.raison)}`);

/**
 * Où en est le parcours : « Parcours prêt » (rien de lancé) se distingue d'une « Mission lancée ».
 * `etapes` vide = vente sans parcours détaillé : seules les missions du dossier comptent.
 */
export function etatParcours(o: {
  etapes: readonly EtapeParcours[];
  statuts: ReadonlyMap<string, string>;
  confirmees: ReadonlySet<string>;
  /** Statuts de toutes les missions du dossier, de la plus récente à la plus ancienne (« prevue » pour une mission prévue). */
  missionsDossier?: readonly string[];
  /** Missions prévues à une date : identifiant → « Prévue le … », de la plus récente à la plus ancienne. */
  prevues?: ReadonlyMap<string, string>;
  /** Raison de la plus récente mission du dossier quand elle est réglée (vente sans parcours détaillé). */
  regleeDerniere?: string | null;
}): EtatParcours {
  // Une mission prévue : « Prévue le … », jamais « à valider » (elle attend son jour, pas l'opticien)
  const prevue = (detail: string): EtatParcours => ({ cle: "lancee", libelle: "Mission prévue", ton: "", detail });
  // Une mission en pause n'est ni bloquée ni urgente : elle attend « Reprendre », d'où elle s'était arrêtée
  const enPause = (sujet: string): EtatParcours => ({ cle: "lancee", libelle: "Mission en pause", ton: "",
    detail: `${sujet} est en pause : cliquez sur « Reprendre » pour que Miya continue d’où elle s’est arrêtée.` });
  if (!o.etapes.length) {
    const missions = o.missionsDossier ?? [];
    const derniere = missions[0];
    if (!derniere) return { cle: "pret", libelle: "Parcours prêt", ton: "", detail: "Aucune mission n’est lancée pour l’instant." };
    // Une mission plus ancienne qui attend l'opticien bloque aussi le dossier (un vieil échec ou une annulation, non)
    const attend = missions.find((s) => MISSION_BLOQUEE.includes(s) && s !== "echec" && s !== "annulee");
    if (attend) {
      return { cle: "bloque", libelle: "Parcours bloqué", ton: "attention", detail: `Une mission ${phraseMission(attend)}.` };
    }
    // La dernière mission s'est arrêtée mais le dossier a avancé sans elle : c'est réglé, et aucune autre mission n'attend
    if (derniere === STATUT_REGLEE) {
      return { cle: "termine", libelle: "Réglé", ton: "succes", detail: `${(o.regleeDerniere ?? "").trim() || "Réglé par vous"}.` };
    }
    if (derniere === STATUT_PREVUE) return prevue(`${[...(o.prevues?.values() ?? [])][0] ?? "Mission prévue à une date"}.`);
    if (derniere === STATUT_EN_PAUSE) return enPause("La mission");
    if (MISSION_ACTIVE.includes(derniere)) {
      return { cle: "lancee", libelle: "Mission lancée", ton: derniere === "a_valider" || derniere === "prise_en_main" ? "attention" : "",
        detail: `Mission ${MISSION_LIBELLE[derniere] ?? derniere}.` };
    }
    if (MISSION_BLOQUEE.includes(derniere)) {
      return { cle: "bloque", libelle: "Parcours bloqué", ton: "attention", detail: `La dernière mission ${phraseMission(derniere)}.` };
    }
    return { cle: "termine", libelle: "Mission terminée", ton: "succes", detail: "La dernière mission est terminée." };
  }
  // Une étape dont la mission est réglée (le dossier a avancé sans elle) compte comme faite
  const suivante = o.etapes.find((e) => !o.confirmees.has(e.id) && o.statuts.get(e.id) !== "terminee" && o.statuts.get(e.id) !== STATUT_REGLEE);
  if (!suivante) return { cle: "termine", libelle: "Parcours terminé", ton: "succes", detail: "Toutes les étapes sont réalisées." };
  if (suivante.blocage) {
    return { cle: "bloque", libelle: "Parcours bloqué", ton: "attention", detail: `« ${suivante.libelle} » : ${suivante.blocage}` };
  }
  const statut = o.statuts.get(suivante.id);
  if (statut && MISSION_BLOQUEE.includes(statut)) {
    return { cle: "bloque", libelle: "Parcours bloqué", ton: "attention",
      detail: `« ${suivante.libelle} » : la mission ${phraseMission(statut)}.` };
  }
  if (statut === STATUT_PREVUE) return prevue(`« ${suivante.libelle} » : ${(o.prevues?.get(suivante.id) ?? "prévue à une date").replace(/^Prévue/, "prévue")}.`);
  if (statut === STATUT_EN_PAUSE) return enPause(`« ${suivante.libelle} »`);
  if (statut) {
    return { cle: "lancee", libelle: "Mission lancée", ton: statut === "a_valider" || statut === "prise_en_main" ? "attention" : "",
      detail: `« ${suivante.libelle} » : mission ${MISSION_LIBELLE[statut] ?? statut}.` };
  }
  const commence = o.etapes.some((e) => o.confirmees.has(e.id) || o.statuts.has(e.id));
  return commence
    ? { cle: "en_cours", libelle: "Parcours en cours", ton: "", detail: `Étape suivante : ${suivante.libelle}.` }
    : { cle: "pret", libelle: "Parcours prêt", ton: "", detail: `Rien n’est encore lancé. Première étape : ${suivante.libelle}.` };
}

// ---------------------------------------------------------------- Mission qui attend l'opticien

export type MissionFiche = {
  id: string; titre: string; statut: string; journal?: unknown; resultat?: unknown;
  /** Mission « à valider » prévue à une date (« Prévue le … ») : elle n'attend pas l'opticien, elle attend son jour. */
  prevue?: string | null;
  /** Le robot a bloqué la reprise : une action sensible a peut-être déjà été faite. */
  repriseAVerifier?: boolean;
};
export type Blocage = {
  id: string; titre: string; statut: string;
  /** Pourquoi la mission attend. */
  motif: string;
  /** Dernière étape notée par le robot avant de s'arrêter. */
  etape: string | null;
  /** Le compte rendu complet de Miya (`resultat.resume`, sinon sa raison), à lire en entier sur demande. */
  compteRendu?: string | null;
  /** Commandes qui existent déjà pour cet état (aucune n'est inventée ici). */
  commandes: ("repondre" | "prendre_la_main" | "rendre_la_main" | "reprendre" | "verifier_reprendre" | "valider" | "ajouter_document")[];
};

const QUESTION = /^🙋 (?:Claude|Miya) vous passe la main : /;
const STATUTS_BLOCAGE = ["a_valider", "prise_en_main", "besoin_humain", "attente_document", "pause_budget", STATUT_EN_PAUSE];

/**
 * Une mission attend-elle l'opticien ? Rend le motif, l'étape exacte et les commandes disponibles ; sinon null.
 * « reglee » : la mission est réglée (missionReglee), elle n'attend plus rien.
 */
export function blocageMission(m: MissionFiche, o: { manquants?: string[]; derniere?: boolean; reglee?: boolean } = {}): Blocage | null {
  if (o.reglee) return null;
  // Un échec ne compte que pour la mission la plus récente du dossier (les anciennes ont été remplacées)
  if (!STATUTS_BLOCAGE.includes(m.statut) && !(m.statut === "echec" && o.derniere)) return null;
  if (m.statut === "a_valider" && m.prevue) return null;
  const journal = (Array.isArray(m.journal) ? m.journal : []).map((e) => texte(objet(e).texte)).filter(Boolean);
  const question = [...journal].reverse().find((t) => QUESTION.test(t))?.replace(QUESTION, "") ?? null;
  const etape = [...journal].reverse().find((t) => !QUESTION.test(t)) ?? null;
  const r = objet(m.resultat);
  const raison = texte(r.raison) || texte(r.erreur) || texte(r.resume);
  const base = { id: m.id, titre: m.titre, statut: m.statut, etape, compteRendu: texte(r.resume) || raison || null };
  // Mission en pause (ou son repli « besoin de vous » avant la mise à jour de la base) : seulement « Reprendre »
  const pause = pauseDeLaMission(m);
  if (pause) {
    // « J'ai vérifié, reprendre » ne vaut que pour le repli « besoin de vous » ; une mission « en_pause » reprend, et le
    // robot demande alors la vérification s'il le faut
    return pause.repli && m.repriseAVerifier
      ? { ...base, statut: STATUT_EN_PAUSE, motif: "Avant de reprendre, vérifiez sur la plateforme le résultat de la dernière opération : elle a peut-être déjà été faite.",
        commandes: ["verifier_reprendre"] }
      : { ...base, statut: STATUT_EN_PAUSE, motif: phrasePause(pause), compteRendu: null, commandes: ["reprendre"] };
  }
  switch (m.statut) {
    case "a_valider":
      return { ...base, motif: "Cette mission attend votre validation avant de partir.", commandes: ["valider"] };
    case "prise_en_main":
      return { ...base, motif: question ? `Miya vous a passé la main : ${question}` : "Miya vous a passé la main.",
        commandes: ["prendre_la_main", "rendre_la_main", "repondre"] };
    case "attente_document":
      return { ...base, motif: o.manquants?.length ? `Il manque : ${o.manquants.join(", ")}.` : raison || "Miya attend un document pour continuer.",
        commandes: ["ajouter_document", "reprendre"] };
    case "pause_budget":
      return { ...base, motif: "La mission est en pause : son plafond de dépense est atteint. Rien n’est perdu.", commandes: ["reprendre"] };
    case "echec":
      return { ...base, motif: raison ? `La mission s’est arrêtée : ${raison}` : "La mission s’est arrêtée sans aboutir.", commandes: ["reprendre", "repondre"] };
    default:
      return m.repriseAVerifier
        ? { ...base, motif: "Avant de reprendre, vérifiez sur la plateforme le résultat de la dernière opération : elle a peut-être déjà été faite.",
          commandes: ["verifier_reprendre", "repondre"] }
        : { ...base, motif: question ? `Miya a besoin de vous : ${question}` : raison || "Miya a besoin de vous pour continuer.",
          commandes: ["repondre", "reprendre"] };
  }
}

// ---------------------------------------------------------------- Vue d'ensemble

const EMOJIS = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
/** Fin de phrase : ponctuation suivie d'un espace ou de la fin du texte. */
const FIN_PHRASE = /[.!?…]+(?=\s|$)/g;
/** Pas de fin de phrase avant ce nombre de caractères (« M. », « n° 3. » en tête de texte). */
const PHRASE_MIN = 15;
/** Abréviation suivie de son point : civilité, titre, « réf. », « cf. », ou une initiale (« J. Martin »). */
const ABREVIATION = /(?:^|[\s(«'’])(?:M|MM|Mme|Mmes|Mlle|Dr|Pr|Me|St|Ste|réf|Réf|ref|Ref|ex|Ex|cf|Cf|env|Env|tél|Tél|[A-Z])\.$/u;
/** Un retour à la ligne termine la phrase si elle a déjà au moins ce nombre de caractères (compte rendu en liste). */
const LIGNE_MIN = 40;

/**
 * Une phrase courte pour une ligne d'affichage : la première phrase du texte, émojis retirés, espaces normalisés,
 * coupée sur un espace (jamais au milieu d'un mot, d'un nombre « 1 250,00 € » ni d'une date « 22/12/2026 »), avec
 * « … » seulement si elle a été coupée. Au plus `max` caractères, « … » compris.
 */
export function phraseCourte(texteBrut: string | null | undefined, max = 140): string {
  const lignes = (texteBrut ?? "").replace(EMOJIS, " ").split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, " ").trim().replace(/^[-•*]\s+/, "")).filter(Boolean);
  let t = "";
  for (const l of lignes) {
    if (t.length >= LIGNE_MIN) break;
    t = t ? `${t} ${l}` : l;
  }
  for (const m of t.matchAll(FIN_PHRASE)) {
    const fin = (m.index ?? 0) + m[0].length;
    // Le point d'une abréviation (« M. Martin », « Dr. Durand », « réf. ») ne termine pas la phrase
    if (m[0] === "." && ABREVIATION.test(t.slice(0, fin))) continue;
    if (fin >= PHRASE_MIN) { t = t.slice(0, fin); break; }
  }
  if (t.length <= max) return t;
  // Coupure sur un espace qui ne sépare ni un nombre de son unité ou de ses milliers, ni « n° » de son numéro
  const coupable = (i: number) => t[i] === " " && !(/\d/.test(t[i - 1] ?? "") && /[\d€%]/.test(t[i + 1] ?? "")) && t[i - 1] !== "°";
  let i = max - 1;
  while (i > 0 && !coupable(i)) i--;
  const debut = (i > 0 ? t.slice(0, i) : t.slice(0, max - 1)).replace(/[\s,;:.\-–—(«]+$/u, "");
  return `${debut}…`;
}

/** Un nom à afficher dans une phrase : « demande Almerys », jamais « demande  ». */
const nomDemande = (p: { organisme?: string | null; plateforme?: string | null }) => texte(p.organisme) || texte(p.plateforme);
const PEC_ETAT: Record<string, string> = {
  a_envoyer: "à envoyer", envoyee: "envoyée", accordee: "accordée", refusee: "refusée",
  annulation_demandee: "annulation demandée", annulee: "annulée",
};
const dateCourte = (v: unknown) => { const j = jour(v); return j === NON_RENSEIGNE ? "" : j; };

export type FactureEtat = FactureReelle & { date_emission?: string | null };
export type PecEtat = {
  statut: string; organisme?: string | null; plateforme?: string | null; numero_pec?: string | null;
  date_validite?: string | null; created_at?: string | null;
};

/** Le fait le plus utile sur la facture la plus récente du dossier (sans répéter ce que l'étiquette dit déjà), ou "". */
function faitFacture(f: FactureEtat, etiquette: string): string {
  if (f.statut === "brouillon") return `facture ${f.numero} préparée, à confirmer dans le logiciel`;
  const d = objet(f.details);
  const emise = dateCourte(f.date_emission ?? d.emise_le);
  const base = `facture n° ${f.numero}${emise ? ` du ${emise}` : ""}`;
  const plateforme = plateformeAFacturer(f);
  if (f.statut === "payee") return `${base}, payée`;
  if (plateforme) return etiquette.includes(plateforme) ? base : `${base}, à facturer sur ${plateforme}`;
  if (d.envoi_mutuelle === "a_faire") return /pas encore envoy/.test(etiquette) ? base : `${base}, pas encore envoyée`;
  const envoyee = dateCourte(d.envoyee_le);
  if (d.envoi_mutuelle === "envoyee") {
    const ou = d.transmission === "portail_opticien" ? `facturée sur ${texte(objet(d.portail).plateforme) || "la plateforme"}` : "envoyée";
    return `${base}, ${ou}${envoyee ? ` le ${envoyee}` : ""}`;
  }
  if (f.statut === "envoyee") return `${base}, envoyée`;
  if (f.statut === "payee_partiel") return `${base}, payée en partie`;
  if (f.statut === "en_retard") return `${base}, en retard de paiement`;
  return base;
}

/** Le fait le plus utile sur la demande de prise en charge la plus récente, ou "". */
function faitPec(p: PecEtat): string {
  const nom = nomDemande(p);
  const etat = PEC_ETAT[p.statut] ?? p.statut;
  const numero = texte(p.numero_pec);
  const validite = p.statut === "accordee" ? dateCourte(p.date_validite) : "";
  return `demande${nom ? ` ${nom}` : ""} ${etat}${numero ? ` (n° ${numero})` : ""}${validite ? `, valable jusqu’au ${validite}` : ""}`;
}

const recentes = <T extends { created_at?: string | null }>(l: readonly T[]) =>
  [...l].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));

/**
 * « État » de « Où en est le dossier », en une phrase courte, d'après le dossier réel : l'étiquette de l'étape
 * (« Facturé · pas encore envoyé » d'abord, sinon celle de l'étape) et le fait le plus utile (facture, sinon demande
 * de prise en charge, sinon la première phrase de l'ancien résumé). « Miya n'a encore rien fait sur ce dossier. »
 * seulement sans aucune mission, facture ni prise en charge.
 */
export function etatDuDossier(o: {
  etape: string; factures?: readonly FactureEtat[]; pecs?: readonly PecEtat[]; resume?: string | null; missions?: number; max?: number;
  /** Les champs du dossier et son type : la commande ou l'accord qui y sont notés (lib/detail-dossier.ts, faitDesChamps). */
  champs?: unknown; type?: string | null;
}): string {
  const factures = recentes(o.factures ?? []);
  const pecs = recentes(o.pecs ?? []);
  const etiquette = (o.etape === "facture" ? libelleFactureNonEnvoyee(factures) : null) ?? ETAPE_LIBELLE[o.etape] ?? o.etape;
  const facture = factures.find((f) => f.statut !== "annulee");
  const pec = pecs.find((p) => p.statut !== "annulee") ?? pecs[0];
  // Ce que les champs disent (facture notée, commande, accord) passe avant la demande, qui dit moins sur la suite :
  // « lentilles à commander, demande … accordée »
  const deChamps = facture ? "" : faitDesChamps(o.champs, o.type);
  // Commande passée ou reçue : la demande accordée n'est pas répétée (son détail est dans l'échéance et l'onglet
  // Prise en charge, et un accord est acquis avant toute commande), pour que la ligne tienne en entier
  const commandePassee = ["commandee", "recue"].includes(faitCommande(o.champs, o.type)?.etat ?? "") && deChamps.startsWith("commande");
  const demande = !pec || pec.statut === "accordee" && (deChamps.startsWith("accord") || commandePassee) ? "" : faitPec(pec);
  const fait = facture ? faitFacture(facture, etiquette)
    : [deChamps, demande].filter(Boolean).join(", ")
      || phraseCourte(o.resume, 100).replace(/[.!?…]+$/, "");
  const rien = !(o.missions ?? 0) && !factures.length && !pecs.length;
  const phrase = rien && !fait ? `${etiquette} · Miya n'a encore rien fait sur ce dossier.` : `${etiquette}${fait ? ` · ${fait}` : ""}.`;
  return phraseCourte(phrase, o.max ?? 160);
}

export type ProchaineAction = { texte: string; cible: "conversation" | "documents" | "parcours" | "taches" | "facturation" | null };
/** Longueur d'une question ou d'un motif d'arrêt dans « Prochaine action » (une ligne sur un écran de bureau). */
const ACTION_MAX = 90;

/**
 * Quand rien n'attend l'opticien : ce que l'étape du dossier laisse à faire. Une facture à finir (sur la plateforme,
 * ou à envoyer) passe avant l'étape, quelle qu'elle soit : un dossier passé « Clos » alors que sa facture reste à
 * facturer sur la plateforme le dit (même phrase que la ligne « État »). Sinon : facturé, attendre le paiement ; payé
 * ou clos : rien.
 */
function actionDeLEtape(etape: string | undefined, factures: readonly FactureEtat[]): string {
  const actives = recentes(factures).filter((f) => !["brouillon", "annulee"].includes(f.statut));
  const surPlateforme = actives.find((f) => plateformeAFacturer(f));
  if (surPlateforme) return `Facturer la facture n° ${surPlateforme.numero} sur ${plateformeAFacturer(surPlateforme)}.`;
  const aEnvoyer = actives.find((f) => factureNonEnvoyee([f]));
  if (aEnvoyer) return `Envoyer la facture n° ${aEnvoyer.numero} à la mutuelle.`;
  if (etape === "facture") return "Attendre le paiement de la mutuelle.";
  if (etape && DOSSIER_FINI.includes(etape)) return "Rien à faire.";
  return "Aucune action en attente.";
}

/**
 * La prochaine action, dans cet ordre : question en attente, document manquant, mission bloquée, facture que Miya doit
 * envoyer elle-même, parcours, ce que les champs imposent (commande à passer ou attendue, facture à faire), tâche, puis
 * ce que l'étape laisse à faire. Toujours une phrase courte (phraseCourte) : le détail est ailleurs sur la fiche.
 */
export function prochaineAction(o: {
  question?: string | null; blocage?: Blocage | null; manquants?: string[];
  /**
   * Une facture laissée à Miya (lib/envoi-par-miya.ts) : « Miya doit envoyer la facture n° … sur X. », « Vérifier sur X
   * que la facture n° … est bien déposée. », « Ajouter l'accès X dans « Sites & accès » … ».
   */
  envoiMiya?: string | null;
  etapeSuivante?: string | null; premiereTache?: string | null;
  /** Ce que les champs du dossier imposent (« Commander les lentilles : l'accord est reçu. », lib/detail-dossier.ts). */
  selonChamps?: string | null;
  /** Étape du dossier et ses factures : ce qui reste quand rien n'attend l'opticien. */
  etape?: string; factures?: readonly FactureEtat[];
  /**
   * Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts, prochaineActionAttente) : « Attendre la
   * facturation des lunettes (Korelio), ou cliquer « Les lunettes sont facturées ». » Absent : rien ne change.
   */
  attenteLunettes?: string | null;
}): ProchaineAction {
  // Une question ou un motif d'arrêt tient sur une ligne : le texte entier est sur la carte de la mission
  if (o.question) return { texte: phraseCourte(`Répondre à Miya : ${o.question}`, ACTION_MAX), cible: "conversation" };
  if (o.manquants?.length) return { texte: phraseCourte(`Ajouter ${o.manquants.join(", ")} dans « Documents ».`), cible: "documents" };
  if (o.blocage) return { texte: phraseCourte(o.blocage.motif, ACTION_MAX), cible: o.blocage.commandes.includes("repondre") ? "conversation" : null };
  if (o.attenteLunettes) return { texte: phraseCourte(o.attenteLunettes, ACTION_MAX), cible: null };
  if (o.envoiMiya) return { texte: phraseCourte(o.envoiMiya, ACTION_MAX), cible: "facturation" };
  if (o.etapeSuivante) return { texte: phraseCourte(`Étape suivante du parcours : ${o.etapeSuivante}.`), cible: "parcours" };
  if (o.selonChamps) return { texte: phraseCourte(o.selonChamps), cible: null };
  if (o.premiereTache) return { texte: phraseCourte(o.premiereTache), cible: "taches" };
  return { texte: actionDeLEtape(o.etape, o.factures ?? []), cible: null };
}

/** L'échéance la plus utile parmi ce qui est enregistré (document attendu, validité d'un accord, échéance d'une facture). */
export function echeanceDossier(o: {
  etape: string; attente?: unknown;
  pecs?: { statut: string; date_validite?: string | null; organisme?: string | null }[];
  factures?: { numero: string; statut: string; echeance?: string | null }[];
}): string {
  const depuis = texte(objet(o.attente).depuis);
  if (o.etape === "attente_document" && depuis && !Number.isNaN(new Date(depuis).getTime())) {
    const limite = new Date(new Date(depuis).getTime() + JOURS_SANS_SUITE * 86400_000).toISOString();
    return `Sans document, classé « Sans suite » le ${jour(limite)}.`;
  }
  const accord = (o.pecs ?? []).find((p) => p.statut === "accordee" && p.date_validite);
  if (accord) return `Accord ${texte(accord.organisme) || "de prise en charge"} valable jusqu’au ${jour(accord.date_validite)}.`;
  const facture = (o.factures ?? []).find((f) => !["payee", "annulee", "brouillon"].includes(f.statut) && f.echeance);
  if (facture) return `Facture ${facture.numero} à régler avant le ${jour(facture.echeance)}.`;
  return NON_RENSEIGNE;
}

// ---------------------------------------------------------------- Équipements

export type VueCourte = { id: "ordonnance" | "monture_verres" | "lentilles" | "commande"; titre: string; lignes: LigneInfo[] };

const mesures = (o: unknown) => {
  const c = objet(o);
  const parts = [texte(c.sphere), texte(c.cylindre) && `(${texte(c.cylindre)})`, texte(c.axe) && `${texte(c.axe)}°`,
    texte(c.addition) && `add ${texte(c.addition)}`].filter(Boolean);
  return parts.join(" ");
};

/**
 * Vues courtes de l'onglet Équipements, à partir de `champs`, `champs.vente` et `champs.vente_suivi`.
 * OD puis OG, toujours dans cet ordre.
 */
export function vuesEquipement(o: {
  type: string | null; champs: unknown;
  sousDossiers?: { type: string }[]; documents?: { nom: string; genre?: string | null }[];
}): VueCourte[] {
  const champs = objet(o.champs);
  const vente = objet(champs.vente);
  const commande = objet(vente.commande);
  const type = o.type ?? "Lunettes";
  const lentillesSeules = type === "Lentilles";
  const vues: VueCourte[] = [];

  const ordonnance = (o.documents ?? []).find((d) => classerDocument(d).genre === "Ordonnance");
  const infos = objet(vente.informations);
  vues.push({ id: "ordonnance", titre: "Ordonnance", lignes: [
    ...(lentillesSeules ? [] : [ligne("Type de dossier", vente.typeOptique)]),
    ligne("Ordonnance jointe", ordonnance?.nom, ordonnance ? undefined : "L’ordonnance est rangée dans votre logiciel puis supprimée de Miya."),
    ligne("OD", texte(infos.od) || texte(vente.od) || texte(champs.od)),
    ligne("OG", texte(infos.og) || texte(vente.og) || texte(champs.og)),
  ] });

  if (!lentillesSeules) {
    vues.push({ id: "monture_verres", titre: "Monture et verres", lignes: [
      ligne("Monture", champs.monture),
      { ...ligne("Prix monture", champs.prix_monture), ...(texte(champs.prix_monture) ? { valeur: euro(champs.prix_monture) } : {}) },
      ligne("Verres", champs.verres),
      ligne("Transition", [texte(champs.transition), texte(champs.transition) === "Oui" && texte(champs.couleur)].filter(Boolean).join(" · ")),
      ...lignesPaires(champs),
    ] });
  }

  const sousLentilles = (o.sousDossiers ?? []).filter((s) => s.type === "Lentilles").length;
  if (lentillesSeules || vente.avecLentilles === true || sousLentilles > 0) {
    vues.push({ id: "lentilles", titre: "Lentilles", lignes: [
      ligne("Dossier", lentillesSeules ? "Ce dossier concerne les lentilles."
        : sousLentilles ? `${sousLentilles} sous-dossier${sousLentilles > 1 ? "s" : ""} lentilles (liste ci-dessus)` : "Lentilles demandées avec les lunettes"),
      ...(lentillesSeules ? [ligne("Lentilles", champs.verres)] : []),
    ] });
  }

  if (!lentillesSeules || texte(commande.responsable)) {
    vues.push({ id: "commande", titre: "Commande", lignes: [ligne("Qui commande les verres", commande.responsable), ...lignesCommande(champs)] });
  }
  return vues;
}

const pairesVendues = (champsDossier: unknown) => {
  const paires = objet(objet(objet(champsDossier).vente).commande).paires;
  return (Array.isArray(paires) ? paires : []).map(objet);
};

/** Les paires choisies à la vente (`champs.vente.commande.paires`) : correction, transition, antireflet, consignes. */
export function lignesPaires(champsDossier: unknown): LigneInfo[] {
  return pairesVendues(champsDossier).map((p, i) => ligne(`Paire ${i + 1}`, [
    p.source === "ordonnance" ? "Correction de l’ordonnance" : `Autre correction · OD ${mesures(p.od) || NON_RENSEIGNE} · OG ${mesures(p.og) || NON_RENSEIGNE}`,
    texte(p.transition) && `Transition ${texte(p.transition).toLocaleLowerCase("fr")}${texte(p.couleur) ? ` ${texte(p.couleur).toLocaleLowerCase("fr")}` : ""}`,
    texte(p.antireflet), texte(p.instructions),
  ].filter(Boolean).join(" · ")));
}

/** La commande de chaque paire, d'après le suivi de la vente (référence confirmée, sinon « Commande à confirmer »). */
export function lignesCommande(champsDossier: unknown): LigneInfo[] {
  const champs = objet(champsDossier);
  const suivi = objet(champs.vente_suivi) as SuiviVente;
  return pairesVendues(champs).map((p, i) => {
    const c = commandeDeLaPaire(suivi, p.id, i + 1);
    return c
      ? ligne(`Paire ${i + 1}`, `Commande confirmée · référence ${c.reference}${c.confirmeeLe ? ` · le ${jour(c.confirmeeLe)}` : ""}`)
      : ligne(`Paire ${i + 1}`, "Commande à confirmer");
  });
}

/** Garanties vérifiées et parts enregistrées, pour l'onglet Prise en charge. */
export function vuesPriseEnCharge(champsDossier: unknown): { garanties: LigneInfo[] | null; tiersPayant: LigneInfo[] } {
  const champs = objet(champsDossier);
  const vente = objet(champs.vente);
  const suivi = objet(champs.vente_suivi) as SuiviVente;
  const bilan = garantieConfirmee.safeParse(suivi.garanties);
  const montant = (label: string, v: unknown) => (texte(v) ? { label, valeur: euro(v) } : ligne(label, ""));
  return {
    garanties: vente.garanties ? [
      bilan.success ? { label: "Remboursement vérifié", valeur: euro(bilan.data.remboursementCentimes / 100) }
        : ligne("Remboursement vérifié", suivi.garanties && "indisponibles" in suivi.garanties ? "Garanties indisponibles ou contradictoires" : ""),
      bilan.success ? { label: "Reste à charge vérifié", valeur: euro(bilan.data.resteCentimes / 100) } : ligne("Reste à charge vérifié", ""),
      ligne("Après les garanties", objet(vente.garanties).apres === "validation" ? "Attendre votre validation avant de facturer"
        : objet(vente.garanties).apres === "directe" ? "Facturer après vérification des conditions" : ""),
    ] : null,
    tiersPayant: [
      ligne("Couverture", vente.couverture), ligne("Mutuelle", champs.mutuelle), ligne("Plateforme", vente.plateforme),
      ligne("N° PEC", champs.numero_pec), montant("Part Sécu", champs.part_secu), montant("Part mutuelle", champs.part_mutuelle),
      montant("Reste à charge", champs.reste_a_charge),
    ],
  };
}

// ---------------------------------------------------------------- Facturation et paiements

export type FactureFiche = {
  numero: string; statut: string; date_emission?: string | null; echeance?: string | null;
  montant_ttc?: number | string | null; montant_paye?: number | string | null; details?: unknown;
};
export type PaiementFiche = { montant: number | string; payeur?: string | null; mode?: string | null; date_paiement?: string | null };
export type RelanceFiche = { titre: string; statut: string; created_at: string };

const PAYEUR: Record<string, string> = { client: "client", secu: "Sécurité sociale", mutuelle: "mutuelle" };

/** Classement du dossier (son étape) : une seule ligne pour toutes les factures. */
export const classementDossier = (etape: string): LigneInfo =>
  ligne("Classement", ETAPE_LIBELLE[etape] ? `Dossier classé « ${ETAPE_LIBELLE[etape]} »` : "");

/** Émission, envoi, télétransmission, règlements et relances d'une facture : uniquement ce qui est enregistré. */
export function etapesFacture(f: FactureFiche, o: {
  paiements?: PaiementFiche[]; relances?: RelanceFiche[];
  /** Mission « Facturer et télétransmettre » de cette facture, s'il y en a une. */
  mission?: { statut: string; resultat?: unknown } | null;
} = {}): LigneInfo[] {
  const details = objet(f.details);
  const paiements = o.paiements ?? [];
  const total = Number(f.montant_ttc), paye = Number(f.montant_paye);
  const resultat = objet(o.mission?.resultat);

  const emission = f.statut === "brouillon" ? ligne("Émission", FACTURE_PREPAREE, o.mission?.statut === "terminee"
      ? "Mission terminée sans numéro de facture du logiciel : vérifiez la facture dans le logiciel du magasin, puis indiquez son numéro ci-dessous"
      : o.mission?.statut === "echec" ? "La mission de facturation a échoué : relancez-la, ou indiquez ci-dessous le numéro si vous avez créé la facture vous-même"
      : !o.mission || o.mission.statut === "annulee" ? "Aucune mission ne la crée dans le logiciel : indiquez ci-dessous son numéro une fois la facture créée"
      : "Elle sera émise quand le logiciel du magasin lui aura donné son numéro")
    : f.date_emission ? ligne("Émission", `Émise le ${jour(f.date_emission)}${texte(details.numero_logiciel) ? ` · n° du logiciel ${texte(details.numero_logiciel)}` : ""}`,
      f.echeance ? `Échéance le ${jour(f.echeance)}` : undefined)
    : ligne("Émission", "");
  const envoi = f.statut === "envoyee" ? ligne("Envoi", "Envoyée", "Date d’envoi non renseignée") : ligne("Envoi", "");
  // La mission « Facturer et télétransmettre » existe pour toute facture ; ses consignes ne demandent la télétransmission
  // que si `details.teletransmission` est vrai (lib/missions.ts) : sinon, elle n'en fait pas
  const teletransmission = details.teletransmission === false || (o.mission && !details.teletransmission)
    ? ligne("Télétransmission", "Non prévue pour cette facture")
    : o.mission
    ? ligne("Télétransmission", o.mission.statut === "terminee"
      ? `Mission « Facturer et télétransmettre » terminée${texte(resultat.numero) ? ` · n° ${texte(resultat.numero)}` : ""}`
      : `Mission « Facturer et télétransmettre » ${MISSION_LIBELLE[o.mission.statut] ?? o.mission.statut}`, texte(resultat.resume) || undefined)
    : details.teletransmission === true ? ligne("Télétransmission", "Prévue pour cette facture", "Aucune confirmation enregistrée")
    : ligne("Télétransmission", "");
  const reglements = paiements.length
    ? ligne("Règlements", paiements.map((p) => [jour(p.date_paiement), euro(p.montant), PAYEUR[texte(p.payeur)] ?? texte(p.payeur), texte(p.mode)]
      .filter((x) => x && x !== NON_RENSEIGNE).join(" · ")).join(" ; "),
      Number.isFinite(total) && Number.isFinite(paye) ? `Payé ${euro(paye)} sur ${euro(total)} · reste ${euro(Math.max(0, Math.round((total - paye) * 100) / 100))}` : undefined)
    : Number.isFinite(paye) && paye > 0 ? ligne("Règlements", `Payé ${euro(paye)}`, "Détail des règlements non renseigné")
    : ligne("Règlements", "Aucun règlement enregistré");
  const relances = (o.relances ?? []).length
    ? ligne("Relances", (o.relances ?? []).map((r) => `${jour(r.created_at)} · ${r.statut === "fait" ? "faite" : "à faire"}`).join(" ; "))
    : ligne("Relances", "Aucune relance enregistrée");
  return [emission, envoi, teletransmission, reglements, relances];
}

// ---------------------------------------------------------------- Parcours bloqué : le bouton qui résout

export type Resolution = {
  /** Sans `onglet` ni `href` : rien que l'opticien puisse faire lui-même (affiché sans bouton). */
  libelle: string;
  /** Rubrique de la fiche à ouvrir, ou page de Miya (`href`) quand la solution est ailleurs. */
  onglet?: "vue-ensemble" | "documents" | "conversation";
  href?: string;
  /** Placer le curseur dans la zone d'écriture de la conversation. */
  saisie?: boolean;
};

/**
 * Ce que l'opticien peut faire pour débloquer une étape du parcours, d'après le motif écrit par
 * `lib/points-depart.ts` (accès manquant, méthode non formée, information manquante, choix de vente absents…).
 * Sans motif reconnu : écrire à Miya dans la conversation du dossier.
 * Le plan est figé à la création du dossier : corriger le problème ne le recalcule pas (la fiche le dit).
 */
export function resolutionBlocage(blocage: string): Resolution {
  const b = blocage.toLowerCase();
  // Méthode non formée par la créatrice (ou plateforme sans accès) : l'opticien ne peut pas la former lui-même
  if (/m[ée]thode/.test(b)) return { libelle: "À former par l’équipe Miya" };
  if (/acc[eè]s/.test(b)) return { libelle: "Ajouter l’accès manquant", href: "/espace/acces" };
  // L'information vient des choix de la vente (pas des 12 champs) : c'est à Miya qu'on la donne
  if (/information manquante/.test(b)) return { libelle: "Donner l’information à Miya", onglet: "conversation", saisie: true };
  if (/document|pi[eè]ce/.test(b)) return { libelle: "Ajouter le document", onglet: "documents" };
  return { libelle: "Écrire à Miya", onglet: "conversation", saisie: true };
}
