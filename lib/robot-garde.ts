// Garde-fous du robot avant un geste qui engage le magasin : envoyer, modifier ou annuler une demande de prise
// en charge, commander, facturer, télétransmettre, envoyer une facture, relancer.
// Fonctions pures (testées dans tests/robot-garde.test.ts), appelées par worker/robot.ts juste avant le clic.
// Ces règles ne font que restreindre : elles n'autorisent jamais ce que le magasin n'a pas confié à Miya.
import { decisionPour, libelleOperation, type Decision } from "./autorisations";
import { PARCOURS } from "./departs";
import { MODE_SANS_ENVOI } from "./vente";

/** Les opérations de l'inscription (lib/inscription.ts, OPERATIONS) qu'un clic du robot peut engager. */
export type Operation =
  | "auto.pec" | "auto.modifier_pec" | "auto.annuler_pec" | "auto.derogation"
  | "auto.commande" | "auto.commande_lentilles" | "auto.relance_fournisseur"
  | "auto.facture" | "auto.teletransmission" | "auto.envoi_facture" | "auto.relance";

/** Ce que le robot sait au moment de cliquer. */
export type ContexteGeste = {
  /** Texte du bouton visé (ou du bouton d'envoi du formulaire pour la touche Entrée). */
  libelle: string;
  /** Type de l'accès ouvert : « logiciel », « portail_mutuelle », « verrier » ou autre. */
  typeSite: string;
  typeMission: string;
  /** Parcours publié suivi par la mission (donnees.savoir_faire_id), s'il y en a un. */
  parcours?: string | null;
  titreMission?: string;
  /** Titre de la fenêtre, du formulaire et de la page où se trouve le bouton. */
  ecran?: string;
  /** Un champ mot de passe est visible dans le formulaire du bouton. */
  connexion?: boolean;
  /** Le robot vient de saisir le mot de passe : le geste suivant est la connexion. */
  apresMotDePasse?: boolean;
  /** Le robot a ouvert la modification d'une demande existante plus tôt dans la mission. */
  modification?: boolean;
  /** La mission facture dans le logiciel (estMissionDeFacturation, lib/robot-onglets.ts). */
  facturation?: boolean;
};

/** Un geste qui engage : les opérations possibles, et si le bouton nomme lui-même l'opération. */
export type Geste = { operations: Operation[]; sur: boolean };

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[’'`]/g, " ").replace(/\s+/g, " ").trim();

// Verbes qui font partir quelque chose, verbes qui confirment, verbes qui ne comptent qu'avec leur objet
const ENVOI = /\b(envoyer|envoyez|envoie|envoi|transmettre|transmettez|soumettre|soumettez|deposer|deposez)\b/;
const ACCORD = /\b(valider|validez|valide|confirmer|confirmez|confirme|terminer|finaliser)\b/;
const NOMME = /\b(command(er|ez)|factur(er|ez)|teletransmet(tre|tez)|relanc(er|ez)|annul(er|ez))\b/;
const AVEC_OBJET = /\b(creer|emettre|generer|etablir|editer|enregistrer|passer|lancer|transformer)\b/;
const FAIBLE = /^(oui|ok|d accord|continuer|suivant|accepter|j accepte)$/;
// Sur une plateforme ou chez un verrier, ces boutons peuvent aussi bien garder un brouillon que tout envoyer : doute
const DOUTEUX = /\b(enregistrer|enregistrez|signer|signez|cloturer|declarer)\b/;
const SUPPRIMER = /\b(supprimer|supprimez)\b/;
// « Demander la prise en charge », « Faire / lancer la demande » : la demande part peut-être, on reste prudent.
// « Créer la demande » et « Nouvelle demande » ouvrent le formulaire : ils n'engagent rien.
const DEMANDER = /\b(demander|demandez)\b/;
const FAIRE_DEMANDE = /\b(faire|faites|lancer|lancez)\b.{0,20}\bdemande\b/;
// « Demander » tout court : comme « Valider », l'opération se lit sur l'écran (« Demander un code » n'est pas concerné)
const DEMANDER_SEUL = /^(demander|demandez)( maintenant)?[.!]?$/;
const CONNEXION = /\b(connexion|connecter|connectez|identification|identifier|identifiez|authentification|login|ouvrir (la |une )?session)\b/;

type Objets = {
  teletrans: boolean; facture: boolean; commande: boolean; lentilles: boolean; relance: boolean; derogation: boolean;
  annulation: boolean; pec: boolean; simulation: boolean; neutre: boolean;
};
function objets(t: string): Objets {
  return {
    teletrans: /teletransm|\bfse\b|feuilles? de soins/.test(t),
    facture: /\bfactur/.test(t),
    commande: /\bcommand/.test(t),
    lentilles: /\blentille/.test(t),
    relance: /\brelanc/.test(t),
    derogation: /\bderogation/.test(t),
    annulation: /\bannul/.test(t),
    pec: /prises? en charge|\bpec\b|\bdemandes?\b|\baccords?\b|tiers payant/.test(t),
    // Une simulation, une recherche ou une connexion n'engage rien
    simulation: /\bsimul|\bestim|\bcalcul/.test(t),
    neutre: /\brecherch|\bfiltr|\bcriter/.test(t) || CONNEXION.test(t),
  };
}

const PARCOURS_INTENTION: Record<string, Operation[]> = {
  [PARCOURS.annuler_pec]: ["auto.annuler_pec"],
  [PARCOURS.commander]: ["auto.commande"],
  [PARCOURS.derogation]: ["auto.derogation"],
  [PARCOURS.refaire_pec]: ["auto.modifier_pec"],
  [PARCOURS.refus]: ["auto.pec", "auto.modifier_pec"],
  [PARCOURS.facturer]: ["auto.facture", "auto.teletransmission"],
  [PARCOURS.ventes_a_facturer]: ["auto.facture", "auto.teletransmission"],
  [PARCOURS.suivi_commandes]: ["auto.relance_fournisseur"],
  [PARCOURS.suivi_paiements]: ["auto.relance"],
  [PARCOURS.suivi_pec]: ["auto.relance"],
  [PARCOURS.lentilles]: ["auto.pec", "auto.commande_lentilles"],
  [PARCOURS.vente_pec]: ["auto.pec"],
  [PARCOURS.devis]: [],
  [PARCOURS.ra]: [],
};
const TYPE_INTENTION: Record<string, Operation[]> = {
  envoyer_pec: ["auto.pec"], dossier_pec_complet: ["auto.pec"], annuler_pec: ["auto.annuler_pec"],
  commander_verres: ["auto.commande"], facturer_logiciel: ["auto.facture", "auto.teletransmission"],
};

/** Ce que la mission peut avoir à engager, d'après son type, son parcours publié ou, à défaut, son titre. */
export function intentionMission(m: { typeMission: string; parcours?: string | null; titreMission?: string }): Operation[] {
  if (TYPE_INTENTION[m.typeMission]) return TYPE_INTENTION[m.typeMission];
  if (m.parcours && PARCOURS_INTENTION[m.parcours]) return PARCOURS_INTENTION[m.parcours];
  const t = sansAccent(m.titreMission ?? "");
  const o = objets(t);
  const r: Operation[] = [];
  if (o.annulation) r.push("auto.annuler_pec");
  if (o.commande) r.push(o.lentilles ? "auto.commande_lentilles" : "auto.commande");
  if (o.facture || o.teletrans) r.push("auto.facture", "auto.teletransmission");
  if (o.relance) r.push("auto.relance");
  if (o.derogation) r.push("auto.derogation");
  if (/\bmodifi|\brefaire/.test(t)) r.push("auto.modifier_pec");
  if (!r.length && o.pec) r.push("auto.pec");
  return r;
}

const OPS_VERRIER: readonly Operation[] = ["auto.commande", "auto.commande_lentilles", "auto.relance_fournisseur"];
const OPS_LOGICIEL: readonly Operation[] = ["auto.facture", "auto.teletransmission"];

/** Les opérations nommées par un texte (libellé du bouton, ou titre de l'écran). */
function candidats(o: Objets, c: { portail: boolean; verrier: boolean; envoi: boolean; lentilles: boolean; modification: boolean }): Operation[] {
  const r: Operation[] = [];
  if (o.teletrans) r.push("auto.teletransmission");
  if (o.facture) r.push(c.portail || c.envoi ? "auto.envoi_facture" : "auto.facture");
  if (o.commande) r.push(c.lentilles || o.lentilles ? "auto.commande_lentilles" : "auto.commande");
  if (o.relance) r.push(c.verrier ? "auto.relance_fournisseur" : "auto.relance");
  if (o.derogation) r.push("auto.derogation");
  if (o.annulation && !o.commande && !o.facture) r.push("auto.annuler_pec");
  if (!r.length && o.pec) r.push(...(c.modification ? ["auto.pec", "auto.modifier_pec"] as Operation[] : ["auto.pec"] as Operation[]));
  return r;
}

/**
 * Le geste engage-t-il le magasin, et pour quelle opération ? null : il n'engage rien (recherche, connexion,
 * étape de saisie, menu). En cas de doute, le geste est rendu avec toutes les opérations possibles et
 * « sur: false » : la décision la plus prudente s'applique (voir deciderGeste).
 */
export function gesteEngageant(c: ContexteGeste): Geste | null {
  const l = sansAccent(c.libelle);
  if (!l) return null;
  const ecran = sansAccent(c.ecran ?? "");
  const o = objets(l);
  // Écran de connexion : le bouton ou l'écran le dit, ou le robot vient de saisir le mot de passe
  if (c.connexion && (c.apresMotDePasse || CONNEXION.test(l) || CONNEXION.test(ecran))) return null;
  const intention = intentionMission(c);
  const portail = c.typeSite === "portail_mutuelle", verrier = c.typeSite === "verrier";
  const lentilles = intention.includes("auto.commande_lentilles") && !intention.includes("auto.commande");
  const ctx = { portail, verrier, envoi: ENVOI.test(l), lentilles, modification: !!c.modification };

  // « Annuler » tout court ferme le plus souvent une fenêtre ; dans une mission d'annulation, c'est peut-être le geste
  if (l === "annuler") return portail && intention.includes("auto.annuler_pec") ? { operations: ["auto.annuler_pec"], sur: false } : null;
  if (o.simulation || o.neutre) return null;

  const objetNomme = o.teletrans || o.facture || o.commande || o.relance || o.derogation || o.annulation || o.pec;
  const verbe = ENVOI.test(l) || ACCORD.test(l) || NOMME.test(l) || (AVEC_OBJET.test(l) && (o.teletrans || o.facture || o.commande));
  // 1. Le bouton nomme l'opération : « Envoyer la demande », « Commander », « Télétransmettre », « Valider la facture »
  if (verbe && objetNomme) {
    const ops = candidats(o, ctx);
    if (ops.length) return { operations: ops, sur: true };
  }
  // Messagerie du magasin pendant une mission de facturation : « Envoyer » fait partir la facture (avec les pièces
  // jointes), quel que soit le sujet affiché ; une autre opération de la mission hors logiciel (demande…) reste possible
  if (c.typeSite === "email" && c.facturation && ENVOI.test(l)) {
    const autres = intention.filter((x) => !OPS_LOGICIEL.includes(x) && x !== "auto.envoi_facture");
    return { operations: ["auto.envoi_facture", ...autres], sur: false };
  }
  const fort = ENVOI.test(l) || ACCORD.test(l) || DEMANDER_SEUL.test(l);
  const faible = FAIBLE.test(l);
  // « Demander la prise en charge » : l'opération est nommée, mais le bouton n'ouvre peut-être que le formulaire. « Nouvelle
  // demande » n'engage rien.
  if ((DEMANDER.test(l) || FAIRE_DEMANDE.test(l)) && objetNomme && !/\bnouvel/.test(l)) {
    const ops = candidats(o, ctx);
    if (ops.length) return { operations: ops, sur: false };
  }
  const douteux = (portail || verrier) && (DOUTEUX.test(l) || (SUPPRIMER.test(l) && intention.includes("auto.annuler_pec")));
  // « Enregistrer la demande », « Signer la demande » : l'opération est nommée, mais le bouton n'envoie peut-être rien
  if (douteux && objetNomme) {
    const ops = candidats(o, ctx);
    if (ops.length) return { operations: ops, sur: false };
  }
  if (!fort && !faible && !douteux) return null;

  // 2. Bouton général (« Valider », « Envoyer », « Oui ») : l'opération se lit sur l'écran
  const e = objets(ecran);
  if (e.simulation) return null;
  const ecranEngage = ENVOI.test(ecran) || NOMME.test(ecran) || /\bannulation\b/.test(ecran);
  if (faible && !ecranEngage) return null;
  const opsEcran = candidats(e, ctx);
  // L'écran parle à la fois d'une demande et d'une annulation : les deux restent possibles
  if (e.pec && opsEcran.includes("auto.annuler_pec") && !opsEcran.includes("auto.pec")) opsEcran.push("auto.pec");
  // Dans le logiciel ou chez un verrier, l'écran d'une étape de la mission (« Détail tiers payant » pendant une
  // facturation) ne change pas ce que la mission engage : l'intention de la mission, propre à ce site, l'emporte
  if ((c.typeSite === "logiciel" || verrier) && intention.length && opsEcran.length && !opsEcran.some((x) => intention.includes(x))) {
    const propres = intention.filter((x) => (verrier ? OPS_VERRIER : OPS_LOGICIEL).includes(x));
    if (propres.length) return { operations: propres, sur: false };
  }
  if (opsEcran.length) return { operations: opsEcran, sur: false };
  // Écran de recherche ou de connexion qui ne nomme aucune opération
  if (faible || e.neutre) return null;

  // 3. Rien ne nomme l'opération : le site et la mission décident, avec prudence
  if (portail) {
    // Estimation : sur la plateforme, un « Valider » sans objet lance la simulation, pas une demande
    if (c.parcours === PARCOURS.devis && !ENVOI.test(l)) return null;
    const ops = intention.filter((x) => !["auto.commande", "auto.commande_lentilles", "auto.relance_fournisseur", "auto.facture", "auto.teletransmission"].includes(x));
    const base: Operation[] = ops.length ? ops : ["auto.pec"];
    return { operations: c.modification && !base.includes("auto.modifier_pec") ? [...base, "auto.modifier_pec"] : base, sur: false };
  }
  if (verrier) {
    const ops = intention.filter((x) => OPS_VERRIER.includes(x));
    return { operations: ops.length ? ops : ["auto.commande"], sur: false };
  }
  if (c.typeSite === "logiciel") {
    // Dans le logiciel, « Valider » enregistre le plus souvent une fiche, une visite ou un devis : seul le
    // cas d'une mission de facturation reste douteux
    const ops = intention.filter((x) => OPS_LOGICIEL.includes(x));
    return ops.length ? { operations: ops, sur: false } : null;
  }
  // Autre site (messagerie…) : seul un vrai verbe d'envoi compte
  if (!ENVOI.test(l)) return null;
  return { operations: intention.length ? intention : ["auto.pec", "auto.envoi_facture", "auto.relance"], sur: false };
}

/** « Préparer sans envoyer » : choix de la vente (donnees.vente.mode) ou drapeau de la mission (donnees.sans_envoi). */
export function estSansEnvoi(donnees: Record<string, unknown> | null | undefined): boolean {
  const v = donnees?.sans_envoi;
  if (v !== undefined && v !== null && v !== false && v !== 0 && v !== "" && v !== "false" && v !== "non") return true;
  const vente = donnees?.vente;
  return !!vente && typeof vente === "object" && (vente as Record<string, unknown>).mode === MODE_SANS_ENVOI;
}

const DECISIONS: readonly Decision[] = ["seule", "valider", "jamais"];
const PRUDENCE: Record<Decision, number> = { jamais: 0, valider: 1, seule: 2 };

/**
 * Les autorisations écrites par « Nouvelle vente » pour cette vente (donnees.vente.autorisations), opération par
 * opération. Elles sont toujours au moins aussi prudentes que la règle du magasin : le robot garde la plus prudente
 * des deux. Une ligne illisible est ignorée (la règle du magasin s'applique).
 */
export function autorisationsDeLaVente(donnees: Record<string, unknown> | null | undefined): Record<string, Decision> {
  const vente = donnees?.vente;
  const lignes = vente && typeof vente === "object" ? (vente as Record<string, unknown>).autorisations : null;
  const r: Record<string, Decision> = {};
  if (!Array.isArray(lignes)) return r;
  for (const l of lignes) {
    const x = l && typeof l === "object" ? (l as Record<string, unknown>) : {};
    if (typeof x.operation !== "string" || !DECISIONS.includes(x.decision as Decision)) continue;
    const d = x.decision as Decision;
    r[x.operation] = r[x.operation] && PRUDENCE[r[x.operation]] < PRUDENCE[d] ? r[x.operation] : d;
  }
  return r;
}

export type Verdict =
  | { action: "continuer"; operations: Operation[] }
  | { action: "valider"; operation: Operation; motif: "autorisation" | "deja_tente" }
  | { action: "refuser"; operation: Operation | null; motif: "jamais" | "sans_envoi" | "double_clic" | "deja_clique" };

/**
 * Ce que le robot fait d'un geste, avec les réglages du magasin (decisionPour de lib/autorisations.ts) et, s'il y en
 * a, ceux de la vente (la plus prudente des deux décisions) :
 * - « préparer sans envoyer » : tout geste qui engage est refusé ;
 * - « jamais » pour une des opérations possibles : refusé, l'opticien est prévenu ;
 * - « valider », ou opération déjà tentée avant une pause : le robot s'arrête et demande la validation,
 *   sauf si l'opticien vient de valider cette opération pour cette mission ;
 * - sinon il continue.
 */
export function deciderGeste(g: Geste | null, r: {
  parametres: Record<string, unknown> | null | undefined; autonomie?: string | null; sansEnvoi?: boolean;
  /** Décisions écrites pour cette vente (autorisationsDeLaVente) : elles ne peuvent que rendre le robot plus prudent. */
  vente?: Readonly<Record<string, Decision>>;
  /** Opérations que l'opticien a validées pour cette reprise de la mission. */
  validees?: readonly string[];
  /** Opérations déjà tentées pendant une exécution précédente de la mission (résultat peut-être incertain). */
  dejaTentees?: readonly string[];
  /** Nombre de clics du geste (2 pour un double-clic). */
  clics?: number;
  /** Ce même bouton d'envoi a déjà été cliqué sur ce même écran pendant cette exécution, sans confirmation du site depuis. */
  dejaClique?: boolean;
}): Verdict {
  if (!g || !g.operations.length) return { action: "continuer", operations: [] };
  if (r.sansEnvoi) return { action: "refuser", operation: g.operations[0], motif: "sans_envoi" };
  const decisions = g.operations.map((operation) => {
    const magasin = decisionPour(operation, r.parametres, r.autonomie);
    const vente = r.vente?.[operation];
    return { operation, decision: vente && PRUDENCE[vente] < PRUDENCE[magasin] ? vente : magasin };
  }).sort((a, b) => PRUDENCE[a.decision] - PRUDENCE[b.decision]);
  const interdit = decisions.find((d) => d.decision === "jamais");
  if (interdit) return { action: "refuser", operation: interdit.operation, motif: "jamais" };
  const validees = r.validees ?? [];
  const aValider = decisions.find((d) => d.decision === "valider" && !validees.includes(d.operation));
  if (aValider) return { action: "valider", operation: aValider.operation, motif: "autorisation" };
  const refaite = g.operations.find((op) => (r.dejaTentees ?? []).includes(op) && !validees.includes(op));
  if (refaite) return { action: "valider", operation: refaite, motif: "deja_tente" };
  // Un bouton d'envoi ne se clique qu'une fois
  if ((r.clics ?? 1) > 1) return { action: "refuser", operation: g.operations[0], motif: "double_clic" };
  if (r.dejaClique) return { action: "refuser", operation: g.operations[0], motif: "deja_clique" };
  return { action: "continuer", operations: g.operations };
}

/**
 * Toutes les opérations d'un geste qui demandent la validation de l'opticien (règle « valider » du magasin ou de la
 * vente, ou envoi déjà tenté), pas seulement la première : une validation donnée pour ce bouton vaut pour toutes,
 * sinon un bouton à deux opérations (« Valider » : facture et télétransmission) redemanderait sans fin.
 */
export function operationsAValider(g: Geste | null, r: Parameters<typeof deciderGeste>[1]): Operation[] {
  if (!g) return [];
  const validees = r.validees ?? [];
  return g.operations.filter((operation) => {
    if (validees.includes(operation)) return false;
    const v = deciderGeste({ operations: [operation], sur: g.sur }, { ...r, sansEnvoi: false, clics: 1, dejaClique: false });
    return v.action === "valider";
  });
}

/** Les envois qu'un bouton ne refait pas dans la même exécution : une demande ou une commande ne part qu'une fois. */
export const OPERATIONS_UNIQUES: readonly Operation[] = [
  "auto.pec", "auto.modifier_pec", "auto.annuler_pec", "auto.derogation", "auto.commande", "auto.commande_lentilles",
];

/** Ce que le robot répond à l'IA quand il n'exécute pas le geste. */
export function messagePourIA(v: Exclude<Verdict, { action: "continuer" }>, libelle: string): string {
  const bouton = `« ${libelle.trim().slice(0, 60)} »`;
  const nom = v.operation ? `« ${libelleOperation(v.operation)} »` : "cette opération";
  if (v.action === "valider") return `Geste non exécuté : ${nom} attend la validation de l'opticien. La mission s'arrête sur cet écran.`;
  if (v.motif === "double_clic") return `Geste non exécuté : un bouton d'envoi ne se clique qu'une seule fois. Fais un clic simple sur ${bouton}.`;
  if (v.motif === "deja_clique")
    return `Geste non exécuté : tu as déjà cliqué sur ${bouton} sur cet écran, et un envoi ne se refait pas. Ne clique pas une ` +
      "seconde fois : prends une capture pour voir la réponse du site. Si rien ne montre que l'envoi est arrivé, appelle " +
      "terminer_mission en le disant clairement : la demande sera notée « Envoi à vérifier » et l'opticien vérifiera.";
  if (v.motif === "sans_envoi")
    return `Geste refusé : cette mission est en mode « Préparer sans envoyer ». Rien ne doit partir : ne clique pas sur ${bouton} et ` +
      "ne cherche aucun autre moyen d'envoyer, de commander, de facturer ou de télétransmettre. Arrête-toi sur cet écran, prends une " +
      "capture, puis appelle terminer_mission (succes = true) en décrivant ce qui est prêt, sans numéro ni statut de prise en charge.";
  return `Geste refusé : le magasin a choisi de s'occuper lui-même de ${nom}. Ne clique pas sur ${bouton} et ne cherche aucun autre ` +
    "moyen de le faire. Termine ce qui reste autorisé, puis appelle terminer_mission en disant que le dossier est prêt pour cette étape.";
}

/** Ce que l'opticien lit : pourquoi Miya s'est arrêtée, et sur quel bouton. */
export function messagePourOpticien(v: Exclude<Verdict, { action: "continuer" }>, libelle: string, site: string, sur = true): string {
  const bouton = `« ${libelle.trim().slice(0, 60)} »`;
  const nom = v.operation ? libelleOperation(v.operation) : "Cette opération";
  if (v.action === "valider") {
    const quoi = sur ? `${nom} : tout est prêt.` : `Ce bouton peut engager « ${nom} ».`;
    return v.motif === "deja_tente"
      ? `${nom} : une tentative a déjà été faite et son résultat n'est pas certain. Miya s'est arrêtée avant de cliquer à nouveau sur ${bouton} (${site}). ` +
        "Vérifiez sur le site que rien n'est déjà parti, puis validez seulement si un nouvel envoi est nécessaire."
      : `${quoi} Miya s'est arrêtée avant de cliquer sur ${bouton} (${site}) et attend votre validation. Regardez la capture, puis validez la mission pour qu'elle continue.`;
  }
  if (v.motif === "sans_envoi") return `Préparé sans envoyer : Miya s'est arrêtée avant ${bouton} (${site}). Rien n'est parti.`;
  return `${nom} : vous avez choisi de vous en occuper vous-même. Miya s'est arrêtée avant ${bouton} (${site}) : le dossier est prêt pour cette étape.`;
}

/** Un geste qui engage, réellement exécuté : gardé avec la mission pour ne jamais le rejouer à l'aveugle. */
/** Geste qui engage réellement fait par le robot. « sur » : le bouton nommait l'opération (sinon : doute). */
export type GesteFait = { t: string; operations: string[]; libelle: string; site: string; sur?: boolean };

export function gestesFaits(donnees: Record<string, unknown> | null | undefined): GesteFait[] {
  const l = donnees?.gestes_faits;
  return Array.isArray(l) ? l.filter((g): g is GesteFait => !!g && typeof g === "object" && Array.isArray((g as GesteFait).operations)) : [];
}

/** Validation demandée à l'opticien pour un geste, gardée dans missions.donnees.validation_geste. */
export type ValidationGeste = {
  operation: string;
  /** Toutes les opérations du bouton à valider (operationsAValider) ; absent dans les validations plus anciennes. */
  operations?: string[];
  libelle: string; site: string; motif: "autorisation" | "deja_tente";
  etat: "demandee" | "accordee" | "utilisee"; demandee_le: string; accordee_le?: string; utilisee_le?: string;
};

/**
 * Quand la mission repart après une demande de validation. Seul l'état « accordee », écrit quand l'opticien clique
 * lui-même sur « Valider et lancer », vaut validation, pour les opérations de CE bouton, dans CETTE mission. Une
 * mission relancée autrement (commentaire du dossier, document ajouté) garde l'état « demandee » : ce n'est pas un
 * accord, Miya s'arrête de nouveau et redemande. Une validation déjà utilisée ne vaut plus rien.
 * Le paramètre « maintenant » est gardé pour les appels existants.
 */
export function validationALaReprise(v: unknown, _maintenant?: string): { validees: string[]; validation: ValidationGeste | null; change: boolean } {
  const x = v && typeof v === "object" ? (v as ValidationGeste) : null;
  if (!x || typeof x.operation !== "string") return { validees: [], validation: null, change: false };
  if (x.etat !== "accordee") return { validees: [], validation: x, change: false };
  const autres = Array.isArray(x.operations) ? x.operations.filter((o): o is string => typeof o === "string") : [];
  return { validees: [...new Set([x.operation, ...autres])], validation: x, change: false };
}
