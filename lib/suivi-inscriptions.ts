// Suivi des inscriptions, côté créatrice : où en est chaque magasin, ce qui lui manque, et ce qu'il reste à faire
// à la main avant son premier lancement. Lecture seule. Des accès, on ne dit que combien il y en a et si une
// fiche en a un : jamais leur contenu.
// Pas d'import serveur : la page les charge, les tests appellent ces fonctions directement.
import {
  AUTONOMIE, ONGLETS, OPERATIONS, etatPage, etatsOrganisme, fichesChoisies, liste, nombreManquantes, objet, pagesInscription, reponsesDepuis, texte,
  type CatalogueInscription, type EtatAcces, type FicheInscription, type Page,
} from "./inscription";
import { accesDeLaFiche, type AccesMagasin } from "./versions-action";
import { slug } from "./connaissances";

/** Un robot est « en ligne » s'il a donné signe de vie depuis moins de 2 minutes (même règle que « Robots et versions »). */
export const EN_LIGNE_MS = 2 * 60_000;

export type MagasinSuivi = {
  owner_id: string; nom?: string | null; email?: string | null; created_at?: string | null;
  mode_demo?: boolean | null; onboarding_termine?: boolean | null; robot?: string | null;
  parametres?: Record<string, unknown> | null;
  adresse?: string | null; siret?: string | null; numero_adeli?: string | null; finess?: string | null; telephone?: string | null;
};
/** Un accès du magasin : son existence et sa fiche, rien de ce qu'il contient. */
export type AccesSuivi = AccesMagasin & { compte: boolean };
/** Un signal de vie de robot (table robots_actifs), déjà débarrassé des robots révoqués. */
export type SignalRobot = { cle: string; mode: string | null; owner_id: string | null; vu_le: string };

export type EtatInscription = "pas_commencee" | "commencee" | "terminee" | "ancien";
export const LIBELLE_ETAT: Record<EtatInscription, string> = {
  pas_commencee: "Pas commencée", commencee: "Commencée", terminee: "Terminée", ancien: "Inscrit avant le formulaire",
};

export type Organisme = { nom: string; genre: FicheInscription["genre"]; acces: EtatAcces; methode: "essayee" | "ecrite" | "a_montrer"; fiche: boolean };
export type Etape = { texte: string; qui: "opticien" | "equipe" };
export type SuiviInscription = {
  ownerId: string; nom: string; email: string; creeLe: string | null;
  etat: EtatInscription;
  /** Onglet le plus loin atteint (1 à 3), s'il est connu. */
  onglet: number | null;
  commenceLe: string | null; majLe: string | null; termineLe: string | null;
  modeDemo: boolean;
  robot: { mode: "cloud" | "local"; dernierSignal: string | null; enLigne: boolean };
  acces: { total: number; comptes: number };
  logiciel: { nom: string; acces: EtatAcces } | null;
  organismes: Organisme[];
  questionsSansReponse: number;
  /** Pages du formulaire auxquelles il manque une réponse obligatoire, dans l'ordre du formulaire. */
  rubriques: { onglet: number; titre: string; page: string }[];
  /** Ce qu'il faut faire à la main avant le premier lancement, et qui doit le faire. */
  etapes: Etape[];
};

/**
 * Le catalogue commun relu pour un magasin : l'état d'accès de chaque fiche est recalculé avec SES accès
 * (même règle que l'inscription : un vrai compte, un favori, ou rien). Le reste du catalogue ne change pas.
 */
export function catalogueDuMagasin(commun: CatalogueInscription, acces: readonly AccesSuivi[]): CatalogueInscription {
  const etat = (f: FicheInscription): FicheInscription => {
    const trouves = accesDeLaFiche(acces, { cle: f.id, nom: f.nom });
    return { ...f, acces: trouves.some((a) => a.compte) ? "compte" : trouves.length ? "favori" : "aucun" };
  };
  return {
    ...commun,
    logiciels: commun.logiciels.map(etat), plateformes: commun.plateformes.map(etat),
    mutuelles: commun.mutuelles.map(etat), verriers: commun.verriers.map(etat),
  };
}

/** Onglet d'une page du formulaire, même si la page n'existe plus (« 3A:hoya » est dans l'onglet 3). */
function ongletDe(pages: Page[], id: string): number | null {
  const p = pages.find((x) => x.id === id);
  if (p) return p.onglet;
  const n = Number(id.charAt(0));
  return n >= 1 && n <= 3 ? n : null;
}

const date = (v: unknown) => (typeof v === "string" && v ? v : null);
const pl = (n: number, s: string) => `${n} ${s}${n > 1 ? "s" : ""}`;
const noms = (l: string[]) => l.length > 4 ? `${l.slice(0, 4).join(", ")} et ${pl(l.length - 4, "autre")}` : l.join(", ");

/** Le dernier signal du robot attribué au magasin : le robot de Miya (cloud) ou celui de son ordinateur (local). */
export function signalDuRobot(ownerId: string, mode: "cloud" | "local", signaux: readonly SignalRobot[], maintenant: number) {
  const siens = signaux.filter((s) => mode === "local"
    ? s.mode === "local" && s.owner_id === ownerId
    : s.mode === "cloud" && (!s.owner_id || s.owner_id === ownerId));
  const dernier = siens.map((s) => s.vu_le).filter((v) => !Number.isNaN(Date.parse(v))).sort().at(-1) ?? null;
  return { mode, dernierSignal: dernier, enLigne: !!dernier && maintenant - Date.parse(dernier) < EN_LIGNE_MS };
}

/**
 * Où en est l'inscription d'un magasin, pour la créatrice. Rien n'est écrit : on relit ses réglages, ses accès
 * (leur nombre et leur fiche) et le signal de son robot.
 */
export function suiviInscription(commun: CatalogueInscription, m: MagasinSuivi, acces: readonly AccesSuivi[], signaux: readonly SignalRobot[], maintenant: number): SuiviInscription {
  const catalogue = catalogueDuMagasin(commun, acces);
  const parametres = (m.parametres ?? {}) as Record<string, unknown>;
  const { reponses: rep } = reponsesDepuis(parametres, m as unknown as Record<string, string | null>);
  const pages = pagesInscription(catalogue, rep);
  const meta = objet(parametres.inscription);
  const inscrit = Number(meta.version) >= 2;

  const etat: EtatInscription = inscrit
    ? (date(meta.termine_le) ? "terminee" : meta.nouveau === false && m.onboarding_termine ? "ancien" : "commencee")
    : m.onboarding_termine ? "ancien" : "pas_commencee";
  // Onglet atteint : celui de la page où il en est, ou plus loin s'il a déjà répondu à une page d'un onglet suivant
  const avecReponse = pages.filter((p) => p.questions.some((q) => liste(rep[q.id]).length)).map((p) => p.onglet as number);
  const position = typeof meta.position === "string" && meta.position ? ongletDe(pages, meta.position) : null;
  const atteints = [...avecReponse, ...(position ? [position] : [])];
  const onglet = (etat === "commencee" || etat === "terminee") && atteints.length ? Math.max(...atteints) : null;

  const robot = signalDuRobot(m.owner_id, m.robot === "local" ? "local" : "cloud", signaux, maintenant);
  const choisies = fichesChoisies(catalogue, rep);
  const nomLogiciel = texte(rep.logiciel);
  const ficheLogiciel = nomLogiciel ? catalogue.logiciels.find((l) => slug(l.nom) === slug(nomLogiciel)) : undefined;
  const logiciel = nomLogiciel ? { nom: nomLogiciel, acces: ficheLogiciel?.acces ?? "aucun" as EtatAcces } : null;
  const organismes: Organisme[] = [...choisies.plateformes, ...choisies.mutuelles, ...choisies.verriers].map((f) => {
    const e = etatsOrganisme(f);
    return { nom: f.nom, genre: f.genre, acces: e.acces, methode: e.methode, fiche: e.fiche === "disponible" };
  });
  const rubriques = pages.filter((p) => etatPage(p, rep) === "a_completer").map((p) => ({ onglet: p.onglet as number, titre: p.fiche ? `Fiche ${p.fiche}` : p.titre, page: p.id }));

  // Étapes manuelles avant le premier lancement : aucune n'est faite à la place de l'opticien ni de l'équipe
  const etapes: Etape[] = [];
  if (etat === "pas_commencee") etapes.push({ qui: "opticien", texte: "Commencer l’inscription du magasin." });
  else if (etat === "commencee") etapes.push({ qui: "opticien", texte: `Terminer l’inscription${onglet ? ` (arrivé à l’onglet « ${ONGLETS[onglet - 1].titre} »)` : ""}.` });
  if (etat !== "pas_commencee") {
    const identite = pages.filter((p) => (p.id === "1A" || p.id === "1B") && etatPage(p, rep) === "a_completer");
    if (identite.length) etapes.push({ qui: "opticien", texte: "Compléter l’identité du magasin : Miya en a besoin avant un devis ou une facture." });
    if (!logiciel) etapes.push({ qui: "opticien", texte: "Indiquer le logiciel du magasin." });
    else if (logiciel.acces !== "compte") etapes.push({ qui: "opticien", texte: `Enregistrer l’identifiant du logiciel ${logiciel.nom} dans « Sites et accès ».` });
    if (!choisies.plateformes.length && !choisies.mutuelles.length) etapes.push({ qui: "opticien", texte: "Choisir ses plateformes et ses mutuelles." });
  }
  const sitesWeb = organismes.filter((o) => o.genre !== "verrier");
  const sansAcces = sitesWeb.filter((o) => o.acces !== "compte").map((o) => o.nom);
  if (sansAcces.length) etapes.push({ qui: "opticien", texte: `Enregistrer ses accès : ${noms(sansAcces)}.` });
  const sansFiche = organismes.filter((o) => !o.fiche).map((o) => o.nom);
  if (sansFiche.length) etapes.push({ qui: "equipe", texte: `Créer la fiche de : ${noms(sansFiche)} (ajouté par le magasin avec « Autre »).` });
  const aMontrer = sitesWeb.filter((o) => o.fiche && o.methode === "a_montrer").map((o) => o.nom);
  if (aMontrer.length) etapes.push({ qui: "equipe", texte: `Montrer à Miya comment faire sur : ${noms(aMontrer)}.` });
  const aEssayer = sitesWeb.filter((o) => o.methode === "ecrite").map((o) => o.nom);
  if (aEssayer.length) etapes.push({ qui: "equipe", texte: `Essayer la méthode écrite, jamais essayée, sur : ${noms(aEssayer)}. Le premier dossier sera à vérifier.` });
  const outils = [...liste(rep["stock.fournisseurs"]), ...liste(rep.autres_outils)];
  if (outils.length) etapes.push({ qui: "equipe", texte: `Montrer à Miya, avant qu’elle s’en serve : ${noms(outils)}.` });
  // Un magasin inscrit avec ce formulaire : sans réponse, aucune autorisation (un ancien compte garde son fonctionnement)
  const sansAutorisation = OPERATIONS.filter((o) => !AUTONOMIE.some((a) => a.valeur === texte(rep[o.id]))).length;
  if (inscrit && meta.nouveau === true && sansAutorisation)
    etapes.push({ qui: "opticien", texte: `Répondre aux autorisations (${pl(sansAutorisation, "opération")} sans réponse : Miya demandera avant de les faire).` });
  if (!robot.enLigne) etapes.push({ qui: robot.mode === "local" ? "opticien" : "equipe", texte: robot.mode === "local"
    ? "Ouvrir le robot sur l’ordinateur du magasin : il ne donne pas signe de vie."
    : "Vérifier le robot de Miya : il ne donne pas signe de vie." });
  if (m.mode_demo) etapes.push({ qui: "opticien", texte: "Passer en mode réel quand le magasin est prêt (en démonstration, Miya n’envoie rien)." });

  return {
    ownerId: m.owner_id, nom: texte(rep.nom) || m.nom?.trim() || "(sans nom)", email: m.email?.trim() ?? "", creeLe: m.created_at ?? null,
    etat, onglet,
    commenceLe: date(meta.commence_le), majLe: date(meta.maj_le), termineLe: date(meta.termine_le),
    modeDemo: !!m.mode_demo, robot,
    acces: { total: acces.length, comptes: acces.filter((a) => a.compte).length },
    logiciel, organismes,
    questionsSansReponse: etat === "pas_commencee" ? 0 : nombreManquantes(pages, rep),
    rubriques: etat === "pas_commencee" ? [] : rubriques,
    etapes,
  };
}

/** Ordre de la liste : les inscriptions en cours d'abord, puis les plus récemment touchées. */
export function ordreSuivi(a: SuiviInscription, b: SuiviInscription): number {
  const rang = { commencee: 0, pas_commencee: 1, terminee: 2, ancien: 3 } as const;
  if (rang[a.etat] !== rang[b.etat]) return rang[a.etat] - rang[b.etat];
  return (b.majLe ?? b.creeLe ?? "").localeCompare(a.majLe ?? a.creeLe ?? "");
}
