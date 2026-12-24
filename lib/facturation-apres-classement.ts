// La facturation lancée par Miya le jour où ELLE classe un dossier « À facturer » après l'accord (demande de l'opticienne
// du 24/12 : « LA PROGRAMMATION DES FACTURE AUSSI » ; proposition acceptée : « Oui ajoute le »).
//
// - Seulement un dossier classé par Miya au passage horaire (lib/a-facturer-apres-accord-serveur.ts) : le classement pose
//   la marque champs.facturation_auto = { etat: "a_lancer", classe_le } en même temps que l'étape. Un dossier classé par
//   l'opticienne ou par le robot n'a pas cette marque : aucune facturation n'est lancée pour lui.
// - Une seule fois par dossier : la marque passe à « faite » AVANT le lancement, et n'est jamais remise à « a_lancer »,
//   même si la mission échoue ou est annulée (l'opticienne la relance à la main).
// - Jamais si le dossier a une facture (quel que soit son statut), un n° de facture, une facture notée à la vente
//   (« Facture existante »), un document rangé comme « Facture », une mission de facturation (quel que soit son
//   statut : une facture a pu être faite dans le logiciel), une autre étape que « À facturer », s'il est à la corbeille,
//   ou si l'opticienne a changé l'étape à la main depuis le classement. Seule une facture notée à la vente ou un document
//   « Facture » est dit dans la conversation (Miya l'a deviné : l'opticienne peut lancer la facturation elle-même) ;
//   sinon le dossier reste simplement « À facturer ».
// - L'autorisation « Facturer le dossier » du magasin décide, rendue plus prudente par les choix de la vente (« Qui fait
//   la suite » de Nouvelle vente, « Validation avant envoi », autorisations figées à la vente), comme pour une vente
//   lancée depuis « À facturer » (autorisationsDuChoix, lib/departs.ts) : « Miya le fait seule » → la mission part ;
//   « Miya prépare, je valide » → elle attend dans « Validations nécessaires » ; « Jamais Miya » (ou « Je m'en occupe »
//   pour cette vente) → aucune mission, aucune tâche, aucun message : le dossier reste simplement « À facturer ».
// Fonctions pures, testées dans tests/facturation-apres-classement.test.ts.
import { CORRECTION_ETAPE, RATTRAPAGE_JOURS, factureNoteeALaVente, type CorrectionLue } from "./a-facturer-apres-accord";
import { decisionPour, libelleOperation, reponseOperation, type Decision } from "./autorisations";
import { autorisationsDuChoix, consignesDuChoix, type SuitesVente } from "./departs";
import { estMissionFacturation, type MissionAFacturer } from "./facture-logiciel";
import { classerDocument } from "./fiche-dossier";
import { autorisationsDeLaVente } from "./robot-garde";
import { QUI_FAIT, SUITES_APRES_ACCORD } from "./vente";

/** Où la marque est gardée dans `dossiers.champs` (clé réservée : jamais un champ de la fiche). */
export const CLE_FACTURATION_AUTO = "facturation_auto";
/** L'opération dont l'autorisation décide (« Facturer le dossier », lib/inscription.ts OPERATIONS). */
export const OPERATION_FACTURER = "auto.facture";

export type RaisonSansLancement =
  /** La marque se lit mal (date du classement absente) : dans le doute, rien n'est lancé. */
  | "illisible"
  | "supprime" | "etape" | "trop_ancien" | "facture" | "mission" | "manuel"
  /**
   * Après la décision de lancer : « Jamais Miya » (magasin), « Je m'en occupe » choisi pour cette vente (vente), accès au
   * logiciel manquant, mission non créée, ou déjà en cours.
   */
  | "jamais" | "vente" | "acces" | "non_creee" | "deja_en_cours";

/** La marque posée par le classement : la facturation reste à lancer. */
export type MarqueALancer = { etat: "a_lancer"; classe_le: string };
/** La marque finale : la facturation a été lancée (mission_id) ou ne le sera pas (raison). Jamais relancée. */
export type MarqueFaite = {
  etat: "faite"; classe_le: string | null; le: string; autorisation?: Decision; mission_id?: string; raison?: RaisonSansLancement;
};
export type MarqueFacturation = MarqueALancer | MarqueFaite;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const instant = (v: unknown): number | null => { const t = Date.parse(texte(v)); return Number.isNaN(t) ? null : t; };

/** La marque du dossier, telle qu'elle est (null : aucune). */
export function marqueFacturation(champs: unknown): Record<string, unknown> | null {
  const m = objet(champs)[CLE_FACTURATION_AUTO];
  return m && typeof m === "object" && !Array.isArray(m) ? m as Record<string, unknown> : m == null ? null : {};
}

/**
 * Les champs du dossier au moment où Miya le classe « À facturer » : la facturation est à lancer. Un dossier qui a déjà
 * une marque (classé une première fois avant un changement de tâche, par exemple) la garde : une seule fois par dossier.
 */
export function champsAvecFacturationALancer(champs: unknown, maintenant: Date): Record<string, unknown> {
  const c = objet(champs);
  if (c[CLE_FACTURATION_AUTO] != null) return { ...c };
  const marque: MarqueALancer = { etat: "a_lancer", classe_le: maintenant.toISOString() };
  return { ...c, [CLE_FACTURATION_AUTO]: marque };
}

/** Les champs du dossier avec la marque finale (les autres clés restent telles quelles). */
export function champsAvecFacturationFaite(champs: unknown, marque: MarqueFaite): Record<string, unknown> {
  return { ...objet(champs), [CLE_FACTURATION_AUTO]: marque };
}

/** La marque finale, à partir de la marque « a_lancer » lue. */
export function marqueFaite(champs: unknown, maintenant: Date, o: Omit<MarqueFaite, "etat" | "classe_le" | "le">): MarqueFaite {
  const classe = texte(marqueFacturation(champs)?.classe_le);
  return { etat: "faite", classe_le: classe || null, le: maintenant.toISOString(), ...o };
}

/** Une mission du dossier telle que la lecture la rend (toutes, quel que soit leur statut). */
export type MissionDuDossierLue = MissionAFacturer & { id?: string; statut?: string | null };
/** Un document du dossier tel que la lecture le rend (genre : seulement après la migration du 23/12). */
export type DocumentDuDossierLu = { id: string; nom: string; type?: string | null; genre?: string | null };
export type DossierALancer = {
  etape: string | null | undefined;
  champs: unknown;
  supprime_le?: string | null;
  /** Toutes les factures du dossier, quel que soit leur statut (brouillon et annulée comprises). */
  factures: readonly unknown[];
  /** Toutes les missions du dossier. */
  missions: readonly MissionDuDossierLue[];
  /** Les corrections d'étape faites par l'opticienne (« Correction — Étape : … »). */
  corrections: readonly CorrectionLue[];
  /** Les documents du dossier (un document rangé comme « Facture » dit que la facture est déjà faite). */
  documents?: readonly DocumentDuDossierLu[];
};
/** Ce qui dit que la facture existe déjà : Miya (facture ou n° de facture du dossier), la vente, ou un document. */
export type PreuveFacture = { genre: "miya" } | { genre: "vente"; numero: string } | { genre: "document"; nom: string };
export type DecisionLancement =
  | { lancer: true; classe_le: string }
  /** finale : écrire la marque « faite » avec cette raison ; sinon rien à écrire (déjà faite, ou pas de marque). */
  | { lancer: false; raison: RaisonSansLancement | "deja"; finale: boolean; preuve?: PreuveFacture };

/**
 * Un document du dossier rangé comme « Facture » : son genre enregistré, sinon son nom, lu comme la fiche du dossier et
 * le robot le lisent (classerDocument ; « Facture_5409.pdf » : le tiret bas colle au mot, lu comme une espace, comme
 * lib/facture-pdf.ts). PDF ou image (une facture scannée compte aussi).
 */
export const documentFacture = (d: DocumentDuDossierLu): boolean =>
  classerDocument({ nom: texte(d.nom).replace(/_+/g, " "), genre: d.genre ?? null }).genre === "Facture";

/**
 * La facture du dossier est-elle déjà faite ? Une facture enregistrée dans Miya (quel que soit son statut) ou un n° de
 * facture dans la fiche, une facture notée à la vente, ou un document du dossier rangé comme « Facture ». null : rien
 * ne le dit.
 */
export function factureDejaFaite(champs: unknown, factures: readonly unknown[], documents: readonly DocumentDuDossierLu[]): PreuveFacture | null {
  if (texte(objet(champs).numero_facture) || factures.length) return { genre: "miya" };
  const vente = factureNoteeALaVente(champs);
  if (vente !== null) return { genre: "vente", numero: vente };
  const doc = documents.find(documentFacture);
  return doc ? { genre: "document", nom: texte(doc.nom) } : null;
}

/**
 * L'opticienne a-t-elle changé l'étape à la main depuis le classement (ce jour-là, à cette heure-là, compte) ?
 * « Changer d'étape » et le glisser-déposer écrivent une correction ; la conversation écrit champs.etape_changee.
 * Un changement dans n'importe quel sens compte : elle a repris la main.
 */
export function etapeChangeeALaMainDepuis(classeLe: number, champs: unknown, corrections: readonly CorrectionLue[]): boolean {
  const depuis = (v: unknown) => { const t = instant(v); return t !== null && t >= classeLe; };
  if (corrections.some((c) => texte(c.texte).startsWith(CORRECTION_ETAPE) && depuis(c.created_at))) return true;
  const marque = objet(objet(champs).etape_changee);
  return (marque.par === "opticien" || marque.par === "conversation") && depuis(marque.le);
}

/**
 * Faut-il lancer la facturation de ce dossier maintenant ? Seulement s'il porte la marque « a_lancer » posée par le
 * classement de Miya, est toujours « À facturer », hors corbeille, sans facture ni mission de facturation, sans
 * changement d'étape à la main depuis le classement, dans les RATTRAPAGE_JOURS qui suivent le classement.
 */
export function decisionLancement(d: DossierALancer, maintenant: Date): DecisionLancement {
  const champs = objet(d.champs);
  const marque = marqueFacturation(champs);
  if (!marque || texte(marque.etat) !== "a_lancer") return { lancer: false, raison: "deja", finale: false };
  const classeLe = instant(marque.classe_le);
  if (classeLe === null) return { lancer: false, raison: "illisible", finale: true };
  if (texte(d.supprime_le)) return { lancer: false, raison: "supprime", finale: true };
  if (texte(d.etape) !== "a_facturer") return { lancer: false, raison: "etape", finale: true };
  // Passage horaire arrêté longtemps : une facturation n'est jamais lancée d'office des semaines après le classement
  if (maintenant.getTime() - classeLe > RATTRAPAGE_JOURS * 86_400_000) return { lancer: false, raison: "trop_ancien", finale: true };
  const preuve = factureDejaFaite(champs, d.factures, d.documents ?? []);
  if (preuve) return { lancer: false, raison: "facture", finale: true, preuve };
  if (d.missions.some((m) => estMissionFacturation(m))) return { lancer: false, raison: "mission", finale: true };
  if (etapeChangeeALaMainDepuis(classeLe, champs, d.corrections)) return { lancer: false, raison: "manuel", finale: true };
  return { lancer: true, classe_le: new Date(classeLe).toISOString() };
}

const ORDRE: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };
const DECISIONS: readonly string[] = ["seule", "valider", "jamais"];
/** Une ligne d'autorisation, au format de `champs.vente.autorisations` (Nouvelle vente). */
export type LigneAutorisation = { operation: string; decision: Decision; exception?: string };
export type DecisionsFacturation = {
  /** « Facturer le dossier » pour ce dossier : la décision du magasin, ou celle de la vente si elle est plus prudente. */
  principale: Decision;
  /** « Facturer le dossier » selon le magasin seul. */
  magasin: Decision;
  /** Les opérations du parcours pour lesquelles la vente est plus prudente que le magasin (rien : le magasin décide). */
  plusPrudentes: Partial<Record<string, Decision>>;
  /** Les lignes d'autorisation de cette vente pour les opérations du parcours de facturation, « Facturer » en tête. */
  lignes: LigneAutorisation[];
  /** Pourquoi la vente rend « Facturer le dossier » plus prudente, en clair ; null : c'est le magasin qui décide. */
  pourquoi: string | null;
};

/**
 * Ce que Miya a le droit de faire pour facturer CE dossier : les autorisations du magasin, rendues plus prudentes (jamais
 * moins) par les choix de la vente, exactement comme une vente lancée depuis « À facturer » (autorisationsDuChoix,
 * lib/departs.ts : « Qui fait la suite » et « Validation avant envoi »), puis par les autorisations figées à la vente
 * (champs.vente.autorisations, que le robot applique aussi). Un dossier sans vente : le magasin seul.
 */
export function decisionsFacturation(champs: unknown, parametres: Record<string, unknown> | null | undefined, autonomie: string | null | undefined): DecisionsFacturation {
  const vente = objet(objet(champs).vente), fiche = objet(vente.fiche);
  const suites = Object.fromEntries(Object.entries(objet(objet(fiche.apresAccord).suites))
    .filter(([, v]) => DECISIONS.includes(texte(v))).map(([k, v]) => [k, texte(v)])) as SuitesVente;
  const validerAvantEnvoi = objet(fiche.exceptions).validerAvantEnvoi === true;
  const figees = autorisationsDeLaVente({ vente });
  const plusPrudentes: Partial<Record<string, Decision>> = {};
  const lignes = autorisationsDuChoix("facturer", { equipement: texte(vente.equipement), suites, validerAvantEnvoi }, parametres, autonomie).lignes
    .map((l): LigneAutorisation => {
      const figee = figees[l.operation];
      const avecFigee = figee && ORDRE[figee] < ORDRE[l.decision] ? { decision: figee, exception: "choix enregistré pour cette vente" } : null;
      const decision = avecFigee?.decision ?? l.decision, exception = avecFigee?.exception ?? l.exception;
      if (ORDRE[decision] < ORDRE[decisionPour(l.operation, parametres, autonomie)]) plusPrudentes[l.operation] = decision;
      return { operation: l.operation, decision, ...(exception ? { exception } : {}) };
    });
  const magasin = decisionPour(OPERATION_FACTURER, parametres, autonomie);
  const principale = plusPrudentes[OPERATION_FACTURER] ?? magasin;
  // La raison, la plus parlante d'abord : « Émission de la facture » choisie pour la vente, « Validation avant envoi »,
  // puis les autorisations figées à la vente
  const suite = suites.facture as Decision | undefined;
  const nomSuite = SUITES_APRES_ACCORD.find((x) => x.id === "facture")?.label ?? "Émission de la facture";
  const pourquoi = principale === magasin ? null
    : suite === principale ? `votre choix pour cette vente : « ${nomSuite} » : « ${QUI_FAIT.find((q) => q.id === suite)?.label ?? suite} »`
    : validerAvantEnvoi && principale === "valider" ? "la « Validation avant envoi » demandée pour cette vente"
    : "les autorisations enregistrées pour cette vente dans « Nouvelle vente »";
  return { principale, magasin, plusPrudentes, lignes, pourquoi };
}

/**
 * Les choix de la vente tels que la mission les emporte (`donnees.vente`, lus par le robot avant chaque geste qui engage,
 * lib/robot-garde.ts autorisationsDeLaVente) : les lignes du parcours de facturation en tête, puis les autres lignes déjà
 * figées à la vente. null quand la vente ne change rien au magasin (la mission emporte la vente du dossier, comme avant).
 */
export function venteAvecAutorisations(vente: Record<string, unknown> | undefined, d: DecisionsFacturation): Record<string, unknown> | null {
  if (!vente || !Object.keys(d.plusPrudentes).length) return null;
  const ops = new Set(d.lignes.map((l) => l.operation));
  const autres = Array.isArray(vente.autorisations) ? vente.autorisations.filter((l) => !ops.has(texte(objet(l).operation))) : [];
  return { ...vente, autorisations: [...d.lignes, ...autres] };
}

/**
 * La consigne ajoutée à la mission lancée d'office (lisible par tout robot, même pas encore à jour) : une facture a pu
 * être faite dans le logiciel sans laisser de trace dans Miya ; la même que pour une vente lancée depuis « À facturer ».
 */
export const CONSIGNE_LANCEMENT_AUTO =
  `Lancement automatique par Miya, le jour où le dossier est passé « À facturer » : ${consignesDuChoix("facturer")[0]}`;

/** Le réglage qui a décidé, en clair : le choix de la vente, la réponse de l'opticienne, sinon le réglage général du magasin. */
function reglage(parametres: Record<string, unknown> | null | undefined, pourquoi: string | null | undefined): string {
  if (texte(pourquoi)) return `selon ${texte(pourquoi)}`;
  const reponse = reponseOperation(parametres, OPERATION_FACTURER);
  const nom = libelleOperation(OPERATION_FACTURER);
  return reponse
    ? `selon votre réglage « ${nom} » : « ${reponse} »`
    : `selon le réglage général du magasin (vous n'avez pas encore répondu pour « ${nom} » dans « Mes habitudes et autorisations »)`;
}

/**
 * La note écrite dans la conversation du dossier quand la mission est créée (null pour tout autre cas : « Jamais
 * Miya », facture déjà faite… n'ont pas de message, ou ont déjà le leur). `portail` : la plateforme où l'opticienne
 * dépose elle-même la facture (règle de la mission, lib/facturation-portail.ts). `pourquoi` : le choix de la vente qui a
 * rendu Miya plus prudente (decisionsFacturation).
 */
export function noteFacturationLancee(o: {
  titre: string; statut: string | null | undefined; parametres: Record<string, unknown> | null | undefined; portail?: string | null;
  pourquoi?: string | null;
}): string | null {
  const depot = texte(o.portail)
    ? ` Sur ${texte(o.portail)}, c'est vous qui déposez la facture : Miya la fait dans votre logiciel, puis le dossier vous attend dans « À facturer sur les plateformes ».`
    : "";
  if (o.statut === "a_valider") {
    return `Facturation à valider : maintenant que le dossier est « À facturer », Miya attend votre feu vert pour lancer « ${o.titre} », ${reglage(o.parametres, o.pourquoi)}. ` +
      "Vous la trouvez dans « À traiter », rubrique « Validations nécessaires ». Une fois lancée, Miya prépare la facture et s'arrête avant de la valider : " +
      `rien ne part sans votre accord.${depot}`;
  }
  if (o.statut === "en_attente") {
    return `Facturation lancée par Miya : maintenant que le dossier est « À facturer », Miya fait la facture (« ${o.titre} »), ${reglage(o.parametres, o.pourquoi)}. ` +
      `Vous suivez la mission depuis ce dossier.${depot}`;
  }
  return null;
}

/**
 * La note quand Miya ne lance pas la facturation parce qu'une facture semble déjà faite d'après la vente ou un document
 * du dossier (Miya le devine : l'opticienne vérifie et peut la lancer elle-même). null pour une facture enregistrée
 * dans Miya (visible dans le dossier : rien à dire).
 */
export function noteFactureDejaFaite(preuve: PreuveFacture | undefined, titre: string): string | null {
  const suite = ` Si elle n'est pas encore faite dans votre logiciel, lancez « ${titre} » depuis ce dossier.`;
  if (preuve?.genre === "vente") {
    return `Facturation non lancée par Miya : une facture est notée pour cette vente${preuve.numero ? ` (n° ${preuve.numero})` : ""}.${suite}`;
  }
  if (preuve?.genre === "document") return `Facturation non lancée par Miya : le dossier contient déjà une facture (« ${preuve.nom} »).${suite}`;
  return null;
}

/** Ce que le passage horaire a fait, en une ligne (journal du passage). */
export type BilanFacturation = {
  /** Dossiers qui attendaient leur facturation au début du passage. */
  en_attente: number;
  /** Missions parties tout de suite (« Miya le fait seule »). */
  lancees: number;
  /** Missions « à valider » (« Miya prépare, je valide »). */
  a_valider: number;
  /** « Jamais Miya », ou « Je m'en occupe » pour cette vente : aucune mission, aucun message. */
  jamais: number;
  /** Dossiers revus sans lancement (facture, mission, étape changée, accès manquant…). */
  sans_lancement: number;
  /** Laissés au passage suivant (limite du passage, dossier qui bouge, lecture impossible) : jamais perdus. */
  reportees: number;
  /** Le parcours « Facturation · Vente prête à facturer » : publié, absent (ou non publié), ou illisible. */
  parcours: "publie" | "absent" | "illisible" | "non_lu";
};

export const bilanVide = (): BilanFacturation => ({ en_attente: 0, lancees: 0, a_valider: 0, jamais: 0, sans_lancement: 0, reportees: 0, parcours: "non_lu" });

export function texteBilanFacturation(b: BilanFacturation): string {
  if (b.parcours === "absent") return `parcours de facturation absent ou non publie : rien lance, ${b.reportees} dossier(s) en attente`;
  if (b.parcours === "illisible") return `parcours de facturation illisible : rien lance, ${b.reportees} dossier(s) en attente`;
  return `${b.lancees} lancee(s), ${b.a_valider} a valider, ${b.jamais} jamais Miya, ${b.sans_lancement} sans lancement, ` +
    `${b.reportees} reportee(s) au passage suivant, sur ${b.en_attente} en attente`;
}
