// La liste déroulante des mutuelles (Nouvelle vente, Plusieurs dossiers, tâche du magasin, fiche du dossier) : toutes
// les mutuelles répertoriées (catalogue commun publié par la créatrice et mutuelles du magasin), relues en base à chaque
// ouverture. Celles du magasin, ou dont il a l'accès dans « Sites & accès », d'abord ; les autres ensuite ; chaque groupe
// par ordre alphabétique. « Autre (l'écrire) » reste possible pour une mutuelle pas encore répertoriée.
// Fonctions pures (tests/mutuelles-liste.test.ts) : aucune lecture de base. Des accès, seuls le nom, l'adresse, le genre
// et la fiche reliée sont lus : jamais un identifiant de connexion ni un mot de passe.
import { correspond } from "./mutuelles";
import { accesDeLaFiche, marquerNonUtilises, reponsesDesFiches } from "./versions-action";

/** Une mutuelle proposée dans la liste. */
export type MutuelleProposee = {
  nom: string;
  /** Mutuelle du magasin : réponse de son inscription, ou fiche ajoutée par le magasin. */
  duMagasin: boolean;
  /** Sa plateforme d'après le catalogue (une seule plateforme reliée), sinon null : rien n'est deviné. */
  plateforme: string | null;
  /** Le magasin a l'accès au site de cette mutuelle dans « Sites & accès ». */
  acces?: boolean;
  /** Le magasin a l'accès à sa plateforme dans « Sites & accès ». */
  accesPlateforme?: boolean;
};

/** Un accès du magasin tel que la liste le lit : ni identifiant ni mot de passe. */
export type AccesOrganisme = {
  id: string; nom: string; url?: string | null; type?: string | null;
  plateforme_id?: string | null; mutuelle_id?: string | null;
  /** Vrai compte (identifiant ou mot de passe enregistré : seule leur présence est connue). */
  compte?: boolean;
  /** « Je ne l'utilise pas » : l'accès ne compte pas. */
  indisponible?: boolean;
};

/**
 * Les accès du magasin tels que la liste les lit : nom, adresse, genre, fiche reliée et « vrai compte » seulement ; ceux
 * qu'il dit ne pas utiliser (« Je ne l'utilise pas », réponses de ses fiches) marqués indisponibles.
 */
export function accesPourLaListe(acces: readonly AccesOrganisme[], connaissances: unknown): AccesOrganisme[] {
  return marquerNonUtilises(acces.map((a) => ({ id: a.id, nom: a.nom, url: a.url ?? null, type: a.type ?? null,
    plateforme_id: a.plateforme_id ?? null, mutuelle_id: a.mutuelle_id ?? null, compte: a.compte })), reponsesDesFiches(connaissances));
}

/** Une fiche du catalogue (mutuelle ou plateforme). */
export type FicheOrganisme = { id?: string | null; nom: string; url?: string | null; domaines?: readonly string[] | null };

/** Comparaison des noms : sans casse, sans accents, sans espaces autour. */
export const cleMutuelle = (s: string) => s.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

const hote = (url: string | null | undefined) => (url ?? "").trim().replace(/^https?:\/\//i, "").split(/[/?#:]/)[0].toLowerCase().replace(/^www\./, "");
const sitesUtiles = (acces: readonly AccesOrganisme[]) => acces.filter((a) => !a.indisponible && a.type !== "logiciel" && a.type !== "email");

/**
 * Le magasin a-t-il l'accès au site de cette mutuelle ? L'accès relié à sa fiche, sinon un accès « Mutuelles et tiers
 * payant » qui porte son nom ou dont l'adresse la nomme ou est sur l'un de ses domaines. Un accès relié à une
 * plateforme ou à une autre mutuelle ne compte pas.
 */
export function accesAuSiteDeLaMutuelle(m: FicheOrganisme, acces: readonly AccesOrganisme[]): boolean {
  const sites = sitesUtiles(acces).filter((a) => (!!m.id && a.mutuelle_id === m.id)
    || (a.type === "portail_mutuelle" && !a.plateforme_id && !a.mutuelle_id));
  if (!sites.length) return false;
  if (accesDeLaFiche(sites, { cle: m.id ? `m:${m.id}` : null, nom: m.nom }).length) return true;
  const domaines = [...(m.domaines ?? []), hote(m.url)].map((d) => d.trim()).filter(Boolean);
  return domaines.length > 0 && sites.some((a) => !a.mutuelle_id && correspond(a.url ?? "", domaines));
}

/** Genres d'accès qui peuvent être le site d'une plateforme sans y être reliés (catégories de « Sites & accès »). */
const GENRES_PLATEFORME = new Set(["portail_mutuelle", "plateforme", "autre"]);

/** Le magasin a-t-il l'accès à cette plateforme ? L'accès relié à sa fiche, sinon un accès à son nom ou à son adresse. */
export function accesALaPlateforme(p: FicheOrganisme, acces: readonly AccesOrganisme[]): boolean {
  const sites = sitesUtiles(acces).filter((a) => (!!p.id && a.plateforme_id === p.id)
    || (!a.plateforme_id && !a.mutuelle_id && (!a.type || GENRES_PLATEFORME.has(a.type))));
  if (!sites.length) return false;
  if (accesDeLaFiche(sites, { cle: p.id ? `p:${p.id}` : null, nom: p.nom }).length) return true;
  const domaines = [...(p.domaines ?? []), hote(p.url)].map((d) => d.trim()).filter(Boolean);
  return domaines.length > 0 && sites.some((a) => !a.plateforme_id && correspond(a.url ?? "", domaines));
}

/** Une mutuelle du magasin ou dont il a l'accès : en tête de liste. */
export const enTete = (m: MutuelleProposee) => m.duMagasin || !!m.acces;

/** Ordre de la liste : celles du magasin (ou avec accès) d'abord, puis par ordre alphabétique. */
export const trierMutuelles = <T extends MutuelleProposee>(l: readonly T[]): T[] =>
  [...l].sort((a, b) => Number(enTete(b)) - Number(enTete(a)) || a.nom.localeCompare(b.nom, "fr"));

export type GroupeMutuelles = { titre: string; mutuelles: MutuelleProposee[] };

/** Les groupes de la liste déroulante, comme pour les plateformes : « … de votre magasin », puis « Autres … ». */
export function groupesMutuelles(liste: readonly MutuelleProposee[]): GroupeMutuelles[] {
  const vus = new Set<string>();
  // Un même nom en double (casse, accents) : la première entrée reçue est gardée
  const uniques = trierMutuelles(liste.filter((m) => m.nom.trim() && !vus.has(cleMutuelle(m.nom)) && vus.add(cleMutuelle(m.nom))));
  const miennes = uniques.filter(enTete), autres = uniques.filter((m) => !enTete(m));
  return [
    ...(miennes.length ? [{ titre: "Mutuelles de votre magasin", mutuelles: miennes }] : []),
    ...(autres.length ? [{ titre: miennes.length ? "Autres mutuelles" : "Mutuelles", mutuelles: autres }] : []),
  ];
}

/** Le texte d'une mutuelle dans la liste : son nom d'abord (la recherche au clavier par les premières lettres marche). */
export const libelleMutuelle = (m: MutuelleProposee) =>
  [m.nom, m.plateforme && `par ${m.plateforme}`, m.acces && "accès enregistré"].filter(Boolean).join(" · ");

/** La mutuelle de la liste qui porte ce nom (sans casse ni accents), sinon undefined. */
export const mutuelleDeLaListe = <T extends { nom: string }>(nom: string, liste: readonly T[]): T | undefined =>
  nom.trim() ? liste.find((m) => cleMutuelle(m.nom) === cleMutuelle(nom)) : undefined;

/**
 * Ce que montre la liste déroulante pour la valeur `actuelle` : la mutuelle de la liste qu'elle désigne, même écrite
 * autrement (« HARMONIE MUTUELLE », « mgen »), ou le nom hors liste à garder tel quel (« pas dans la liste »). La valeur
 * envoyée ne change pas tant que l'opticien ne choisit rien : l'option reconnue porte la valeur actuelle.
 */
export function etatDuChoix(actuelle: string, liste: readonly MutuelleProposee[]) {
  const groupes = groupesMutuelles(liste);
  const reconnue = mutuelleDeLaListe(actuelle, groupes.flatMap((g) => g.mutuelles));
  return {
    groupes, reconnue,
    horsListe: actuelle.trim() && !reconnue ? actuelle : "",
    valeurOption: (m: MutuelleProposee) => (reconnue && m === reconnue ? actuelle : m.nom),
  };
}

/**
 * Ce que l'opticien lit sous la mutuelle choisie, sur les sites : l'accès au site de la mutuelle, et celui de sa
 * plateforme quand c'est bien elle qui est choisie (`plateformeChoisie`). Des noms seulement, jamais un identifiant.
 */
export function aideAccesMutuelle(m: MutuelleProposee | undefined, plateformeChoisie?: string | null): string | null {
  if (!m) return null;
  const phrases: string[] = [];
  if (m.acces) phrases.push(`Accès au site de ${m.nom} enregistré dans « Sites & accès ».`);
  if (m.plateforme && (plateformeChoisie === undefined || plateformeChoisie === m.plateforme)) {
    phrases.push(m.accesPlateforme ? `Accès ${m.plateforme} enregistré dans « Sites & accès ».`
      : `Pas encore d’accès ${m.plateforme} dans « Sites & accès ».`);
  }
  return phrases.length ? phrases.join(" ") : null;
}

/** Une liste de noms seulement (ancien format) : chacun devient une mutuelle du magasin, sans plateforme ni accès connus. */
export const mutuellesDepuisNoms = (noms: readonly string[]): MutuelleProposee[] =>
  noms.filter((n) => n.trim()).map((nom) => ({ nom, duMagasin: true, plateforme: null }));
