// Un site du magasin ouvert en route par ouvrir_site (22/12 : « il faut qu'il soit autonome au maximum, je ne peux pas
// passer ma vie à lui donner des autorisations »). Miya l'ouvre tout de suite, sans rien demander à l'opticien ; au même
// moment le site rejoint la mission (missions.autres_acces_ids) et ce que Miya sait de lui arrive avec, comme au départ.
// Les garde-fous restent ceux d'un site présent dès le départ : règle du portail (lib/facturation-portail.ts), réglages
// du magasin (lib/robot-garde.ts), messagerie fermée seulement pour une facturation dont l'envoi de la facture n'est pas
// permis. Un site pas encore appris ne retient aucun clic : ce que Miya y fait devient une proposition d'étapes.
// Fonctions pures : aucune lecture de base ici (utilisées par worker/robot.ts et le banc du robot).
import type { DocumentationMission } from "./catalogue-mission";
import { siteAApprendreSous, type SiteAApprendre } from "./robot-confirmation";
import { deNom, estBoutonFacturationPortail, OPERATIONS_FACTURATION_PORTAIL, portailSansRobot, surSiteDeLaPlateforme, type ReglePortail } from "./facturation-portail";
import { memeSite, type VersionAction } from "./versions-action";
import { versionDeSite } from "./sites-dossier";
import { rangCompte } from "./robot-sites-magasin";

type SiteMin = {
  id: string; nom: string; type?: string | null; url?: string | null; owner_id?: string | null; indisponible?: boolean;
  /** Seule leur présence compte (vrai compte ou favori), jamais leur valeur. */
  compte?: boolean; identifiant?: string | null; mot_de_passe_chiffre?: string | null;
};

// ---------------------------------------------------------------------------
// Quel site, et peut-il être ouvert ?
// ---------------------------------------------------------------------------
/**
 * Le site demandé par son nom : d'abord le nom exact, puis un nom qui contient l'autre ; un site de la mission avant un
 * autre site du magasin, un accès utilisable avant un accès « Je ne l'utilise pas » du même nom, et le vrai compte
 * avant le favori importé (adresse seule, sans identifiant ni mot de passe).
 */
export function trouverSite<T extends SiteMin>(nom: string, mission: readonly T[], magasin: readonly T[]): T | null {
  const n = nom.trim().toLowerCase();
  if (!n) return null;
  const autres = magasin.filter((x) => !mission.some((s) => s.id === x.id)).sort((x, y) => rangCompte(x) - rangCompte(y));
  const candidats = [...mission, ...autres];
  const meilleur = (l: T[]) => l.find((s) => !s.indisponible) ?? l[0] ?? null;
  // 23/12 : le nom de la mutuelle (« SP Santé », « OCIANE ») retrouve aussi un accès enregistré sous son adresse
  // (« www.spsante.fr », « espace-professionnels-sante.ociane.matmut.fr ») : même reconnaissance que les sites du dossier
  const hote = (url: string | null | undefined) => (url ?? "").replace(/^https?:\/\//i, "").split(/[/?#]/)[0];
  return meilleur(candidats.filter((s) => s.nom.toLowerCase() === n))
    ?? meilleur(candidats.filter((s) => s.nom.toLowerCase().includes(n) || n.includes(s.nom.toLowerCase())))
    ?? meilleur(candidats.filter((s) => memeSite(s.nom, nom) || memeSite(hote(s.url), nom)));
}

/**
 * La messagerie du magasin peut-elle être ouverte (et listée) dans cette mission ? Oui, comme avant ce lot, sauf pour
 * une mission de facturation dont l'envoi de la facture n'est pas permis : là seulement, elle reste fermée. Hors
 * facturation, Miya y lit un code de connexion, une ordonnance ou un accord reçus par e-mail ; tout envoi reste jugé
 * par les réglages du magasin (deciderGeste, lib/robot-garde.ts).
 */
export const messagerieOuvrable = (o: { facturation: boolean; envoiFacture: boolean }) => !o.facturation || o.envoiFacture;

export type DecisionOuverture = { action: "ouvrir"; ajout: boolean } | { action: "refuser"; message: string };

/** Ce que le robot répond à l'IA quand elle veut ouvrir un portail qui n'accepte pas les robots. */
export const messagePortailSansRobot = (r: ReglePortail, nom?: string | null) =>
  `« ${(nom ?? "").trim() || r.plateforme} » est le portail ${deNom(r.plateforme)}, qui n'accepte pas les robots : ne l'ouvre pas, ` +
  "même pour consulter, et ne cherche aucun autre chemin pour y aller. Relève ce qu'il faut dans le logiciel du magasin et le " +
  "dossier ; une valeur absente s'écrit « non relevé ». L'opticien facture lui-même sur ce portail.";

/**
 * Ouvrir ce site ? Un site de la mission : oui. Un autre site du magasin : oui, tout de suite, sans demander (« ajout » :
 * il rejoint la mission). Jamais l'accès d'un autre magasin, ni un accès « Je ne l'utilise pas », ni la messagerie du
 * magasin quand « messagerie » est faux (messagerieOuvrable : facturation dont l'envoi de la facture n'est pas permis),
 * ni le portail d'une mutuelle qui n'accepte pas les robots (règle « sans_portail » de la mission), même s'il est parmi
 * les sites de la mission.
 */
export function decisionOuvrirSite(o: {
  cible: SiteMin; mission: readonly { id: string }[]; ownerId: string; messagerie: boolean; reglePortail?: ReglePortail | null;
}): DecisionOuverture {
  if (o.reglePortail && portailSansRobot(o.reglePortail) && surSiteDeLaPlateforme(o.cible, null, o.reglePortail)) {
    return { action: "refuser", message: messagePortailSansRobot(o.reglePortail, o.cible.nom) };
  }
  if (o.mission.some((s) => s.id === o.cible.id)) return { action: "ouvrir", ajout: false };
  if (o.cible.owner_id && o.cible.owner_id !== o.ownerId) return { action: "refuser", message: "Site inconnu : ce n'est pas un site de ce magasin." };
  if (o.cible.indisponible) {
    return { action: "refuser", message: `Le magasin a répondu « Je ne l'utilise pas » pour « ${o.cible.nom} » : n'y va pas. ` +
      "Fais cette étape comme la procédure ou la fiche l'indique (logiciel, autre plateforme) ; sinon termine la mission en le disant." };
  }
  if (o.cible.type === "email" && !o.messagerie) {
    return { action: "refuser", message: `« ${o.cible.nom} » (messagerie du magasin) n'est pas un site de cette mission : les réglages du magasin ` +
      "ne permettent pas d'envoyer la facture par e-mail ici. N'envoie rien par e-mail. Un code de connexion reçu par e-mail : attendre_validation_humaine." };
  }
  return { action: "ouvrir", ajout: true };
}

/** Les sites que ouvrir_site accepte, pour le message « Site inconnu » (sans accès indisponible ni messagerie refusée). */
export function sitesOuvrables<T extends SiteMin>(mission: readonly T[], magasin: readonly T[], o: {
  ownerId: string; messagerie: boolean; reglePortail?: ReglePortail | null;
}): string[] {
  const tous = [...mission, ...magasin.filter((x) => !mission.some((s) => s.id === x.id))];
  const noms = tous.filter((s) => decisionOuvrirSite({ cible: s, mission, ...o }).action === "ouvrir").map((s) => s.nom);
  return [...new Set(noms)];
}

/**
 * missions.autres_acces_ids après l'ajout d'un site : ajout seulement, sans doublon, jamais le site principal.
 * null : rien ne change, inutile d'écrire.
 */
export function autresAccesApresAjout(actuels: readonly string[] | null | undefined, principal: string | null | undefined, ajout: string): string[] | null {
  const liste = [...new Set((actuels ?? []).filter(Boolean))];
  if (!ajout || ajout === principal || liste.includes(ajout)) return null;
  return [...liste, ajout];
}

/**
 * Les règles mutuelles et tiers payant (texteReglesMutuelles, une règle par ligne « - … ») qui concernent le site
 * ouvert en route et n'ont pas déjà été données : vide s'il n'y en a aucune.
 */
export function reglesNouvelles(avant: string, apres: string): string {
  const lignes = (t: string) => t.split("\n").map((l) => l.trim()).filter((l) => l.startsWith("- "));
  const deja = new Set(lignes(avant));
  const nouvelles = [...new Set(lignes(apres))].filter((l) => !deja.has(l));
  return nouvelles.length ? `Règles mutuelles et tiers payant à respecter sur ce site (la version du magasin prime) :\n${nouvelles.join("\n")}` : "";
}

/** La ligne du journal de la mission. */
export const journalSiteAjoute = (nom: string) => `Site ajouté à la mission : ${nom}`;

// ---------------------------------------------------------------------------
// Ce que Miya sait du site, chargé comme au départ, sans répéter ce qu'elle a déjà reçu
// ---------------------------------------------------------------------------
export type SavoirsDuSite = {
  procedures: { id: string; titre: string; procedure: string }[];
  /** Leçons validées (robot:<nom> et celles de la fiche de la plateforme ou de la mutuelle). */
  lecons: string[];
  /** Consignes de navigation de la fiche (cartes_catalogue). */
  consignes: string[];
  documents: DocumentationMission[];
};
/** Ce que Miya a déjà reçu dans cette mission (identifiants des procédures et documents, textes des leçons et consignes). */
export type DejaRecu = { procedures: string[]; lecons: string[]; consignes: string[]; documents: string[] };

const MAX_PROCEDURE = 3_000, MAX_PROCEDURES = 8_000, MAX_LECONS = 15, MAX_LECON = 300, MAX_CONSIGNES = 1_500;
const net = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Le texte renvoyé avec ouvrir_site pour un site ajouté en route : procédures, consignes de la fiche, leçons validées et
 * documentation, seulement ce qui n'a pas déjà été reçu, borné. « deja » : ce qui est reçu après ce texte ; « documents » :
 * les nouveaux documents, à ajouter à la liste de lire_documentation.
 */
export function savoirsNouveaux(nom: string, s: SavoirsDuSite, deja: DejaRecu): { texte: string; deja: DejaRecu; documents: DocumentationMission[] } {
  const procedures: string[] = [];
  let taille = 0;
  const idsProcedures = [...deja.procedures];
  for (const p of s.procedures) {
    if (!p.procedure?.trim() || idsProcedures.includes(p.id)) continue;
    const bloc = `### ${net(p.titre)}\n${p.procedure.trim().slice(0, MAX_PROCEDURE)}`;
    if (taille + bloc.length > MAX_PROCEDURES) break;
    procedures.push(bloc); taille += bloc.length; idsProcedures.push(p.id);
  }
  const leconsRecues = new Set(deja.lecons.map(net)), consignesRecues = new Set(deja.consignes.map((x) => x.trim()));
  const lecons = [...new Set(s.lecons.map(net).filter((l) => l && !leconsRecues.has(l)))].slice(0, MAX_LECONS);
  const consignes: string[] = [];
  let tailleConsignes = 0;
  for (const c of [...new Set(s.consignes.map((x) => x.trim()).filter((x) => x && !consignesRecues.has(x)))]) {
    if (tailleConsignes + c.length > MAX_CONSIGNES) break;
    consignes.push(c); tailleConsignes += c.length;
  }
  const documents = s.documents.filter((d, i, l) => !deja.documents.includes(d.id) && l.findIndex((x) => x.id === d.id) === i);
  const parties: string[] = [];
  if (consignes.length) parties.push(`Consignes de navigation de l'équipe Miya pour ce site (à suivre en priorité) :\n${consignes.join("\n")}`);
  if (procedures.length) parties.push(`Procédures apprises sur ce site (suis-les étape par étape quand la tâche correspond) :\n${procedures.join("\n\n")}`);
  if (lecons.length) parties.push(`Consignes apprises sur ce site dans d'autres magasins : ${lecons.map((l) => l.slice(0, MAX_LECON)).join(" ; ")}`);
  if (documents.length) {
    parties.push("Documentation de ce site (ouvre seulement celle dont tu as besoin avec lire_documentation) :\n" +
      documents.map((x) => `- [${x.id}] ${net(x.titre)} (${x.fichier ? "PDF" : "page web"})`).join("\n"));
  }
  const rien = !s.procedures.length && !s.lecons.length && !s.consignes.length && !s.documents.length;
  const texte = parties.length
    ? `Ce que Miya sait de « ${nom} » :\n${parties.join("\n\n")}`
    : rien ? `Miya n'a encore rien appris sur « ${nom} » : lis chaque page et avance prudemment.` : `Ce que Miya sait de « ${nom} » t'a déjà été donné.`;
  return {
    texte, documents,
    deja: {
      procedures: idsProcedures, lecons: [...deja.lecons, ...lecons], consignes: [...deja.consignes, ...consignes],
      documents: [...deja.documents, ...documents.map((d) => d.id)],
    },
  };
}

// ---------------------------------------------------------------------------
// Garde-fous : les mêmes que pour un site présent dès le départ
// ---------------------------------------------------------------------------
/** Les genres de sites que le site (lib/sites-dossier.ts, sitesNonAppris) peut déclarer « pas encore appris » : plateformes et mutuelles. */
const GENRES_A_APPRENDRE = new Set(["portail_mutuelle", "plateforme", "mutuelle"]);
/** Un accès rangé en « autre » (ou sans genre) compte aussi quand il porte le nom d'une plateforme ou d'une mutuelle connue. */
const GENRES_AUTRES = new Set(["", "autre"]);

const platNom = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
const memeNom = (a: string, b: string) => (platNom(a).length > 1 && platNom(a) === platNom(b)) || memeSite(a, b);

type TacheMin = { id: string; titre?: string | null; etapes?: readonly { brique?: string | null }[] | null };
/**
 * Les actions qu'une mission suit, comme procedureComplete (lib/savoirs.ts) les parcourt : la tâche de la mission
 * elle-même quand c'est une action, puis les actions de ses étapes, et celles qu'elles utilisent (6 niveaux au plus).
 */
export function actionsDeLaMission(tacheId: string | null | undefined, tache: TacheMin | null | undefined, actions: ReadonlyMap<string, TacheMin>): { id: string; titre: string }[] {
  const r: { id: string; titre: string }[] = [];
  if (!tacheId) return r;
  const vues = new Set<string>();
  const parcourir = (t: TacheMin | null | undefined, niveau: number) => {
    for (const e of t?.etapes ?? []) {
      const a = e?.brique ? actions.get(e.brique) : undefined;
      if (!a || vues.has(a.id) || niveau > 6) continue;
      vues.add(a.id); r.push({ id: a.id, titre: a.titre ?? "" });
      parcourir(a, niveau + 1);
    }
  };
  const elle = actions.get(tacheId);
  if (elle) { vues.add(elle.id); r.push({ id: elle.id, titre: elle.titre ?? "" }); }
  parcourir(elle ?? tache, 1);
  return r;
}

/**
 * Un site de plateforme ou de mutuelle ouvert en route est-il « pas encore appris », comme le site l'aurait déclaré au
 * départ (sitesNonAppris, lib/sites-dossier.ts) ? Le jugement se fait action par action : pour chaque action de la
 * mission qui a des versions par plateforme ou mutuelle, la version de CE site doit exister et avoir ses étapes ; sinon
 * le site est à apprendre pour cette action (Miya y fait l'opération elle-même, selon les réglages du magasin, et ce
 * qu'elle y fait devient une proposition sur la page de l'action). Une procédure écrite pour une autre action ne suffit pas. Sans aucune
 * action à versions par site (ou sans les lire) : à apprendre seulement si Miya n'a aucune procédure sur ce site.
 * Déjà couvert par un site pas encore appris de la mission (même nom ou même adresse) : rien de plus.
 */
export function siteAApprendreEnRoute(o: {
  cible: Pick<SiteMin, "nom" | "url" | "type">; connus: readonly SiteAApprendre[]; procedures: number;
  /** Actions de la mission (actionsDeLaMission) et versions par site (methodes_competences) ; absentes : jugement par les procédures. */
  actions?: readonly { id: string; titre: string }[]; versions?: readonly VersionAction[];
  magasin?: string; logiciels?: readonly string[]; aDesEtapes?: (methodeId: string) => boolean;
  /** Noms des plateformes et mutuelles du catalogue ou du dossier : un accès « autre » qui en porte un est retenu. */
  plateformesConnues?: readonly string[];
  /** La tâche de la mission quand c'est elle-même une action (lancée seule). */
  actionMission?: { id: string; titre: string } | null;
}): SiteAApprendre | null {
  const nom = o.cible.nom.trim();
  if (!nom) return null;
  const genre = o.cible.type ?? "";
  const plateformeNommee = GENRES_AUTRES.has(genre) && (o.plateformesConnues ?? []).some((p) => p.trim() && memeNom(nom, p));
  if (!GENRES_A_APPRENDRE.has(genre) && !plateformeNommee) return null;
  if (siteAApprendreSous(o.connus, o.cible, o.cible.url)) return null;
  let parSite = false;
  for (const a of o.actions ?? []) {
    const deSite = (o.versions ?? []).filter((v) => v.competence_id === a.id && (v.magasin_id === null || v.magasin_id === o.magasin)
      && versionDeSite(v, o.logiciels ?? []));
    if (!deSite.length) continue;
    parSite = true;
    const v = deSite.find((x) => x.magasin_id === o.magasin && memeNom(nom, x.plateforme)) ?? deSite.find((x) => memeNom(nom, x.plateforme));
    if (v && o.aDesEtapes?.(v.methode_id)) continue;
    const plateforme = v?.plateforme ?? nom;
    const noms = [nom, plateforme].filter((x, i, l) => x && l.findIndex((y) => platNom(y) === platNom(x)) === i);
    return { plateforme, noms, action_id: a.id, action: a.titre || null, version_id: v?.methode_id ?? null, fiche: v?.fiche ?? null };
  }
  if (parSite || o.procedures > 0) return null;
  // Aucune action à versions par site : la proposition va sur la page de la tâche de la mission quand c'est une action
  const a = o.actionMission;
  return { plateforme: nom, noms: [nom], ...(a ? { action_id: a.id, action: a.titre || null } : {}) };
}

/** Ce que Miya lit pour un site ajouté en route qui n'a aucune étape apprise. */
export const consigneSiteAApprendreEnRoute = (nom: string) =>
  `Sur « ${nom} », aucune étape apprise : suivez sa fiche (consignes, réponses de La norme ; consulter_fiche si besoin), ` +
  "faites l'opération vous-même jusqu'au bout, sans t'arrêter pour cela. Les autorisations du magasin et les consignes " +
  "prioritaires de cette mission s'appliquent exactement comme sur un site appris. Ce que tu y fais sera proposé à " +
  "l'équipe Miya comme étapes de ce site.";

export type DecisionDuSite = { action: "refuser_portail"; regle: ReglePortail } | { action: "continuer" };

/**
 * Le premier garde-fou du clic, dans l'ordre du robot (garde, worker/robot.ts), pour le site où il se trouve, qu'il soit
 * là dès le départ ou ouvert en route : plateforme facturée par l'opticien → aucun clic de facturation ni de dépôt de
 * pièces sur son portail, ni aucun geste que les réglages du magasin classent « facturer » ou « envoyer la facture »
 * (« operations », gesteEngageant). Portail qui n'accepte pas les robots (Ociane Matmut) : aucun geste du tout.
 * Ensuite viennent les réglages du magasin (deciderGeste, lib/robot-garde.ts). Un site pas encore appris n'ajoute rien :
 * aucun clic n'est retenu, aucune question n'est posée pour cela.
 */
export function gardeDuSite(o: {
  reglePortail: ReglePortail | null;
  site: { nom?: string | null; url?: string | null; type?: string | null }; pageUrl: string | null | undefined;
  cible: { libelle: string; ecran?: string | null };
  operations?: readonly string[] | null;
}): DecisionDuSite {
  if (!o.reglePortail || !surSiteDeLaPlateforme(o.site, o.pageUrl, o.reglePortail)) return { action: "continuer" };
  if (portailSansRobot(o.reglePortail) || estBoutonFacturationPortail(o.cible.libelle, o.cible.ecran)
    || (o.operations ?? []).some((op) => (OPERATIONS_FACTURATION_PORTAIL as readonly string[]).includes(op))) {
    return { action: "refuser_portail", regle: o.reglePortail };
  }
  return { action: "continuer" };
}

/** Outils qui agissent sur la page ouverte (clic, saisie, touche, connexion, pièces jointes, adresse enregistrée). */
const AGIT_SUR_LE_PORTAIL = new Set([
  "left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up",
  "scroll", "type", "key", "hold_key", "cliquer", "remplir", "choisir", "saisir_identifiant", "saisir_mot_de_passe",
  "choisir_pieces", "enregistrer_adresse_site",
]);

/**
 * Portail qui n'accepte pas les robots (règle « sans_portail ») : l'outil demandé agit-il sur ce portail ? Rend la
 * règle (l'outil est refusé, rien n'est fait), ou null. Changer d'onglet, ouvrir un autre site, une capture ou la
 * fin de mission restent permis : Miya peut toujours repartir du portail.
 */
export function actionSurPortailSansRobot(o: {
  reglePortail: ReglePortail | null; outil: string;
  site: { nom?: string | null; url?: string | null; type?: string | null }; pageUrl: string | null | undefined;
}): ReglePortail | null {
  if (!o.reglePortail || !portailSansRobot(o.reglePortail) || !AGIT_SUR_LE_PORTAIL.has(o.outil)) return null;
  return surSiteDeLaPlateforme(o.site, o.pageUrl, o.reglePortail) ? o.reglePortail : null;
}
