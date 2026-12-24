// « À facturer sur les plateformes » : Miya prépare les pièces elle-même (demande de l'opticienne, 24/12 : « ce n'est pas à
// l'opticien de vérifier, Miya prépare le boulot ; s'il manque des docs elle cherche dans le logiciel et sinon elle met
// une petite note »). Ce module dit, pour chaque pièce d'une ligne :
//  - un accord pas encore lu : Miya le lit une fois (trace « Lu par Miya » sous le document) ;
//  - un document douteux (nom non reconnu…) : Miya l'ouvre et le lit une fois, le nomme s'il est la pièce, sinon il
//    n'est pas compté ;
//  - une pièce absente : Miya la cherche dans le LOGICIEL du magasin, en lecture seule (mission « Récupérer les pièces
//    pour le dépôt sur X »), une seule recherche par manque ; introuvable, la ligne dit « … : pas dans MyEasy ».
// Ce qui est fait est relu dans les détails de la facture (`recherche_pieces`, `lectures_pieces`) et dans les missions.
// Fonctions pures (tests/pieces-preparation.test.ts), utilisées par le site et par le robot.
import { STATUTS_EN_COURS } from "./garde-mission";
import { lireUtilisations } from "./utilisations-document";
import { LOGICIELS } from "./former-miya";
import { OPERATIONS } from "./inscription";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const comparable = (v: unknown) => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Le type de la mission robot qui cherche les pièces dans le logiciel du magasin. */
export const TYPE_RECHERCHE_PIECES = "recuperer_pieces";
/** La mission est-elle une recherche de pièces (lecture seule dans le logiciel) ? */
export const estRecherchePieces = (m: { type?: string | null } | null | undefined) => m?.type === TYPE_RECHERCHE_PIECES;
/** Titre écrit dans « Lu par Miya » quand Miya a lu un document pour savoir s'il est une pièce à déposer. */
export const TITRE_LECTURE_PIECES = "Pièces à déposer";
/** Titre écrit dans « Lu par Miya » quand Miya a lu l'accord pour ses valeurs (n°, montant, fin de validité). */
export const TITRE_LECTURE_ACCORD = "Valeurs de l’accord";
/** Le titre de l'assistant « Traiter un email ou un courrier » (« relire » l'accord) : sa lecture note aussi les valeurs. */
export const TITRE_ASSISTANT_COURRIER = "Traiter un email ou un courrier";
/** Lectures en panne passagère (service de lecture, réseau) refaites au plus, avant de dire le document illisible. */
export const ESSAIS_LECTURE = 3;
/** Les pièces que Miya va chercher dans le logiciel du magasin (fiche du client : scans, aperçu de la facture). */
export const GENRES_CHERCHES = ["Accord PEC", "Facture", "Ordonnance"] as const;
/** Lectures de documents au plus par passage (lecture en arrière-plan : le coût reste borné). */
export const LECTURES_PAR_PASSAGE = 6;
/** Missions de recherche créées au plus par passage. */
export const RECHERCHES_PAR_PASSAGE = 10;

// ---------------------------------------------------------------------------
// Le logiciel du magasin
// ---------------------------------------------------------------------------
/**
 * Le nom du logiciel du magasin, tel que l'opticienne le dit (« MyEasy ») : la réponse du questionnaire d'accueil
 * (parametres.logiciel, « myeasy ») reconnue parmi les logiciels connus, sinon le nom de l'accès « logiciel » de
 * « Sites et accès » (jamais son adresse ni son identifiant), sinon « le logiciel ».
 */
export function nomDuLogiciel(parametre: unknown, accesLogiciel: readonly { nom?: string | null; url?: string | null }[] = []): string {
  const candidats = [texte(parametre), ...accesLogiciel.map((a) => texte(a.nom)), ...accesLogiciel.map((a) => texte(a.url))].filter(Boolean);
  for (const c of candidats) {
    const k = comparable(c);
    const connu = LOGICIELS.find((l) => k.includes(comparable(l)));
    if (connu) return connu;
  }
  const nom = accesLogiciel.map((a) => texte(a.nom, 40)).find((n) => n && !/^https?:|\.[a-z]{2,4}$/i.test(n));
  return nom || texte(parametre, 40) || "le logiciel";
}

/**
 * Ce que Miya peut faire pour un magasin : lire les documents elle-même (jamais pendant l'essai : pas d'intelligence
 * artificielle), et chercher les pièces dans le logiciel du magasin. La recherche passe par le robot du magasin (PC du
 * magasin, qui télécharge le moteur à jour à chaque démarrage : il applique la lecture seule de ces missions) et
 * demande un accès « logiciel » dans « Sites et accès » ; sinon `logiciel` est null et la ligne dit seulement ce qui
 * manque.
 */
export function preparationDuMagasin(m: { robot?: string | null; mode_demo?: boolean | null; parametres?: unknown },
  accesLogiciel: readonly { nom?: string | null; url?: string | null }[]): { lecture: boolean; logiciel: string | null } {
  if (m.mode_demo) return { lecture: false, logiciel: null };
  const logiciel = m.robot === "local" && accesLogiciel.length ? nomDuLogiciel(objet(m.parametres).logiciel, accesLogiciel) : null;
  return { lecture: true, logiciel };
}

// ---------------------------------------------------------------------------
// Ce qui est noté sur la facture
// ---------------------------------------------------------------------------
/** Une pièce cherchée : quand, par quelle mission, et ce qu'il en est sorti (vide tant que la mission tourne). */
export type PieceCherchee = { libelle: string; le: string; mission_id: string | null; fin?: string | null; resultat?: "introuvable" | "echec" | null };
/** `details.recherche_pieces` : le logiciel, où Miya a cherché, et chaque pièce cherchée (clé : cleDeLaPiece). */
export type RecherchePieces = { logiciel: string; ou?: string; cherchees: Record<string, PieceCherchee> };

/** La recherche notée sur la facture, relue prudemment (null : aucune). */
export function lireRecherche(details: unknown): RecherchePieces | null {
  const r = objet(objet(details).recherche_pieces);
  const cherchees: Record<string, PieceCherchee> = {};
  for (const [cle, v] of Object.entries(objet(r.cherchees))) {
    const o = objet(v);
    const le = texte(o.le, 40);
    if (!le) continue;
    const resultat = o.resultat === "introuvable" || o.resultat === "echec" ? o.resultat : null;
    cherchees[cle] = { libelle: texte(o.libelle, 80) || cle, le, mission_id: texte(o.mission_id, 60) || null, fin: texte(o.fin, 40) || null, resultat };
  }
  if (!Object.keys(cherchees).length) return null;
  return { logiciel: texte(r.logiciel, 60) || "le logiciel", ou: texte(r.ou, 300) || undefined, cherchees };
}

/**
 * Ce que Miya a lu dans un document pour cette ligne (`details.lectures_pieces[id du document]`, une seule lecture par
 * document) : `ok` false, la lecture a échoué (`quoi` : l'accord lu pour ses valeurs, ou une pièce douteuse) ; sinon
 * ce qu'elle y a vu (genre, numéros, équipement, signature). `en_cours` : la lecture est réservée (écrite juste avant
 * de lire, pour qu'un second passage ne lise pas le même document) ; une réservation plus vieille que
 * RESERVATION_LECTURE_MS est reprise une fois.
 */
export type LectureNotee = { le: string; ok: boolean; quoi: "accord" | "piece"; lu?: LecturePiece; en_cours?: boolean;
  /** Lectures tombées en panne passagère (la réservation reste, la lecture est refaite au passage suivant). */ essais?: number };
/** Au-delà, une lecture réservée mais jamais finie (passage interrompu) peut être refaite. */
export const RESERVATION_LECTURE_MS = 15 * 60_000;
/** Un document à lire maintenant : jamais lu, ou réservé par un passage interrompu depuis longtemps. */
export function aLireMaintenant(l: LectureNotee | undefined, maintenant: Date): boolean {
  if (!l) return true;
  if (!l.en_cours) return false;
  const t = Date.parse(l.le);
  return !Number.isFinite(t) || maintenant.getTime() - t > RESERVATION_LECTURE_MS;
}
const GENRES_LUS: readonly LecturePiece["genre"][] = ["accord_pec", "refus_pec", "demande_pec", "facture", "ordonnance", "devis", "devis_signe", "carte_mutuelle", "attestation_vitale", "bon_commande", "autre"];
const EQUIPEMENTS_LUS: readonly LecturePiece["equipement"][] = ["lunettes", "lentilles", "les_deux", "inconnu"];
const ouiNon = (v: unknown) => (v === true ? true : v === false ? false : null);

/** Une lecture rendue par Miya (ou notée sur la facture), relue prudemment ; null si elle ne dit pas de genre connu. */
export function lecturePropre(v: unknown): LecturePiece | null {
  const o = objet(v);
  if (!GENRES_LUS.includes(o.genre as LecturePiece["genre"])) return null;
  return {
    genre: o.genre as LecturePiece["genre"],
    numero_facture: texte(o.numero_facture, 40) || null, numero_accord: texte(o.numero_accord, 60) || null,
    equipement: EQUIPEMENTS_LUS.includes(o.equipement as LecturePiece["equipement"]) ? o.equipement as LecturePiece["equipement"] : "inconnu",
    signe_par_le_client: ouiNon(o.signe_par_le_client), meme_client: ouiNon(o.meme_client),
  };
}

/** Les lectures notées sur la facture (clé : identifiant du document). */
export function lireLectures(details: unknown): Record<string, LectureNotee> {
  const r: Record<string, LectureNotee> = {};
  for (const [id, v] of Object.entries(objet(objet(details).lectures_pieces))) {
    const o = objet(v);
    const le = texte(o.le, 40);
    if (!le) continue;
    const lu = o.ok === true ? lecturePropre(o.lu) : null;
    const essais = typeof o.essais === "number" && o.essais > 0 ? Math.floor(o.essais) : 0;
    r[id] = { le, ok: o.ok === true && (o.quoi === "accord" || !!lu), quoi: o.quoi === "accord" ? "accord" : "piece", ...(lu ? { lu } : {}),
      ...(o.en_cours === true ? { en_cours: true } : {}), ...(essais ? { essais } : {}) };
  }
  return r;
}

/** Les détails de la facture avec une lecture de plus (les autres lectures et le reste des détails sont gardés). */
export function avecLecture(details: unknown, documentId: string, l: LectureNotee): Record<string, unknown> {
  const d = objet(details);
  return { ...d, lectures_pieces: { ...objet(d.lectures_pieces), [documentId]: { le: l.le, ok: l.ok, quoi: l.quoi, ...(l.lu ? { lu: l.lu } : {}),
    ...(l.en_cours ? { en_cours: true } : {}), ...(l.essais ? { essais: l.essais } : {}) } } };
}

/**
 * La réservation d'une lecture, écrite juste avant de lire : seulement si le document est toujours à lire (jamais lu, ou
 * réservation abandonnée depuis longtemps) ; null sinon (un autre passage le lit ou l'a lu : rien n'est écrasé).
 */
export function reserverLecture(details: unknown, documentId: string, quoi: LectureNotee["quoi"], maintenant: Date): Record<string, unknown> | null {
  const avant = lireLectures(details)[documentId];
  if (!aLireMaintenant(avant, maintenant)) return null;
  return avecLecture(details, documentId, { le: maintenant.toISOString(), ok: false, quoi, en_cours: true, ...(avant?.essais ? { essais: avant.essais } : {}) });
}

/**
 * Une lecture tombée en panne passagère (service de lecture indisponible, plafond de dépense, réseau) : la réservation
 * reste (le document sera relu au passage suivant, une fois la réservation expirée) ; au bout de ESSAIS_LECTURE pannes,
 * le document est dit illisible. Jamais confondue avec une lecture réussie qui dit « ce n'est pas la pièce ».
 */
export function apresPanneDeLecture(details: unknown, documentId: string, quoi: LectureNotee["quoi"], maintenant: Date): Record<string, unknown> {
  const essais = (lireLectures(details)[documentId]?.essais ?? 0) + 1;
  const le = maintenant.toISOString();
  return essais >= ESSAIS_LECTURE ? avecLecture(details, documentId, { le, ok: false, quoi, essais })
    : avecLecture(details, documentId, { le, ok: false, quoi, en_cours: true, essais });
}

/**
 * « chercher à nouveau » : les documents notés illisibles sur cette facture (lecture en échec) sont relus au passage
 * suivant ; les lectures réussies restent. null : rien à retirer.
 */
export function sansLecturesIllisibles(details: unknown): Record<string, unknown> | null {
  const d = objet(details);
  const toutes = objet(d.lectures_pieces);
  const lues = lireLectures(d);
  const gardees = Object.fromEntries(Object.entries(toutes).filter(([id]) => !(lues[id] && !lues[id].ok && !lues[id].en_cours && lues[id].quoi === "piece")));
  return Object.keys(gardees).length === Object.keys(toutes).length ? null : { ...d, lectures_pieces: gardees };
}

/** Où Miya cherche (écrit sur la facture et dans la mission). */
export const ouChercher = (logiciel: string) =>
  `dans ${logiciel} : la fiche du client (documents et scans attachés) et l’aperçu de la « Facture Client »`;

// ---------------------------------------------------------------------------
// Les pièces
// ---------------------------------------------------------------------------
/** Une pièce telle que la recherche la voit : son genre (lib/nom-document.ts) et l'équipement d'une ordonnance. */
export type PieceACleF = { genre: string | null; equipement?: "LUNETTES" | "LENTILLES" | null; libelle?: string };
/**
 * La clé d'un manque (« ordonnance:lunettes », « accord », « facture ») : c'est elle qui empêche de chercher deux fois
 * la même pièce. null : une pièce que Miya ne cherche pas dans le logiciel (devis signé, carte de mutuelle…).
 */
export function cleDeLaPiece(p: PieceACleF): string | null {
  if (p.genre === "Accord PEC") return "accord";
  if (p.genre === "Facture") return "facture";
  if (p.genre === "Ordonnance") return p.equipement ? `ordonnance:${p.equipement === "LENTILLES" ? "lentilles" : "lunettes"}` : "ordonnance";
  return null;
}

/** Un document a-t-il été lu par Miya pour savoir s'il est une pièce à déposer (« Lu par Miya », titre « Pièces à déposer ») ? */
export const luPourPieces = (d: { utilisations?: unknown }) =>
  lireUtilisations(d.utilisations).some((u) => u.quoi === "lu" && u.mission_titre === TITRE_LECTURE_PIECES);
/** Un document a-t-il déjà été lu par Miya, pour quoi que ce soit (« Lu par Miya ») ? */
export const luParMiya = (d: { utilisations?: unknown }) => lireUtilisations(d.utilisations).some((u) => u.quoi === "lu");
/**
 * L'accord a-t-il déjà été lu pour ses VALEURS (n°, fin de validité, montant) ? Seulement une lecture qui les note :
 * celle notée sur la facture (lectures_pieces, quoi « accord », réussie ou en échec), celle de Miya pour une autre
 * facture du dossier (« Lu par Miya », titre « Valeurs de l'accord »), ou « relire » (assistant « Traiter un email ou un
 * courrier »). Un robot qui a seulement ouvert l'accord dans une autre mission (« Suivre la demande… ») ne compte pas :
 * Miya le lit alors elle-même. Déjà lu : Miya ne le relit pas toute seule (« relire » reste possible).
 */
export const accordDejaLu = (d: { id: string; utilisations?: unknown }, lectures: Readonly<Record<string, LectureNotee>>) =>
  (lectures[d.id]?.quoi === "accord" && !lectures[d.id].en_cours)
  || lireUtilisations(d.utilisations).some((u) => u.quoi === "lu" && (u.mission_titre === TITRE_LECTURE_ACCORD || u.mission_titre === TITRE_ASSISTANT_COURRIER));
/** La lecture des valeurs de l'accord notée sur la facture a échoué (fichier illisible) : « Accord illisible ». */
export const accordIllisible = (d: { id: string }, lectures: Readonly<Record<string, LectureNotee>>) =>
  lectures[d.id]?.quoi === "accord" && !lectures[d.id].ok && !lectures[d.id].en_cours;

/**
 * Où en est la recherche d'une pièce absente. `impossible` : pas de logiciel à fouiller (aucun accès, ou mode démo) ;
 * `attente_aide` : la mission attend l'opticien (connexion au logiciel : code reçu par SMS, prise en main).
 */
export type EtatRecherche = "a_lancer" | "en_cours" | "attente_aide" | "introuvable" | "echec" | "impossible";
/** Une recherche arrêtée qui attend l'opticien (pour se connecter au logiciel). */
export const rechercheAttendAide = (statut: string | null | undefined) => statut === "besoin_humain" || statut === "prise_en_main";

/**
 * Le statut d'une mission de recherche tel que la page le lit : « terminee » seulement si le robot a bien rangé ce qu'il
 * a trouvé (marque `donnees.recherche_robot`, écrite par le robot à jour) ; un robot pas encore à jour qui finit
 * sans cette marque n'a pas pu ranger les pièces : « echec » (l'opticien peut cliquer « chercher à nouveau »). Une
 * mission mise « en attente de document » (ancien robot) : la pièce n'est pas dans le logiciel.
 */
export function statutDeRecherche(m: { statut?: string | null; donnees?: unknown }): string {
  const s = String(m.statut ?? "");
  if (s === "terminee") return objet(objet(m.donnees).recherche_robot).fin ? "terminee" : "echec";
  if (s === "attente_document") return "terminee";
  return s;
}
/** Une recherche qui tourne encore (ou attend son tour, ou l'opticien pour la connexion). */
export const rechercheEnCours = (statut: string | null | undefined) =>
  !!statut && statut !== "attente_document" && (STATUTS_EN_COURS as readonly string[]).includes(statut);

/**
 * L'état de la recherche d'une pièce absente, d'après ce qui est noté sur la facture et le statut de la mission
 * (`missions` : identifiant → statut lu par statutDeRecherche) :
 * mission qui tourne (ou qui attend) → en cours ; finie → introuvable (la pièce n'est toujours pas dans le dossier) ;
 * en échec ou annulée → échec ; jamais cherchée → à lancer, ou impossible sans logiciel.
 */
export function etatRecherche(cle: string, o: {
  recherche: RecherchePieces | null; missions: Readonly<Record<string, string>>; logiciel: string | null;
  /** false : les missions n'ont pas pu être lues ; une recherche notée sans résultat reste « en cours » (rien ne se conclut). */
  missionsLues?: boolean;
}): EtatRecherche {
  const c = o.recherche?.cherchees[cle];
  if (!c) return o.logiciel ? "a_lancer" : "impossible";
  if (c.resultat) return c.resultat;
  const statut = c.mission_id ? o.missions[c.mission_id] : undefined;
  if (statut === undefined && o.missionsLues === false) return "en_cours";
  if (rechercheAttendAide(statut)) return "attente_aide";
  if (rechercheEnCours(statut)) return "en_cours";
  if (statut === "terminee") return "introuvable";
  // Mission en échec, annulée, ou disparue : Miya n'a pas pu chercher (« chercher à nouveau » relance)
  return "echec";
}

/** « l’ordonnance lunettes », « la facture », « l’accord » : la pièce dans une phrase. */
export function laPiece(libelle: string, genre: string | null): string {
  const l = libelle.charAt(0).toLowerCase() + libelle.slice(1);
  if (/^[aeiouyhéèê]/i.test(l)) return `l’${l}`;
  return `${["Facture", "Ordonnance", "Carte mutuelle", "Attestation Vitale"].includes(genre ?? "") ? "la" : "le"} ${l}`;
}
/** « l’ordonnance lunettes et la facture » */
export const enumeration = (parties: readonly string[]) =>
  parties.length <= 1 ? parties.join("") : `${parties.slice(0, -1).join(", ")} et ${parties[parties.length - 1]}`;

// ---------------------------------------------------------------------------
// La recherche à lancer
// ---------------------------------------------------------------------------
/** Une pièce à chercher : sa clé, son libellé (« Ordonnance lunettes »), son genre et son équipement. */
export type PieceAChercher = { cle: string; libelle: string; genre: string; equipement?: "LUNETTES" | "LENTILLES" | null };

/**
 * Les pièces à chercher maintenant pour une ligne : les manques cherchables jamais cherchés (« jamais deux fois pour le
 * même manque » ; un AUTRE manque lance une nouvelle recherche), ou tous les manques si l'opticien a cliqué « chercher
 * à nouveau » (`relancer`). Rien tant qu'une recherche tourne sur le dossier (une seule à la fois), ni sans logiciel.
 */
export function piecesAChercher(manques: readonly PieceAChercher[], o: {
  recherche: RecherchePieces | null; missionEnCours: boolean; logiciel: string | null; relancer?: boolean;
}): PieceAChercher[] {
  if (!o.logiciel || o.missionEnCours) return [];
  const vus = new Set<string>();
  return manques.filter((m) => {
    if (vus.has(m.cle)) return false;
    vus.add(m.cle);
    return o.relancer || !o.recherche?.cherchees[m.cle];
  });
}

/**
 * Les recherches de toutes les factures d'un dossier réunies : pour chaque pièce, la recherche la plus récente.
 * « Jamais deux recherches pour le même manque » vaut pour le dossier : une pièce cherchée pour une facture ne l'est pas
 * une seconde fois pour une autre facture du même dossier (sauf « chercher à nouveau »). null : aucune.
 */
export function fusionnerRecherches(liste: readonly (RecherchePieces | null | undefined)[]): RecherchePieces | null {
  const lues = liste.filter((r): r is RecherchePieces => !!r);
  if (!lues.length) return null;
  const cherchees: Record<string, PieceCherchee> = {};
  for (const r of lues) for (const [cle, c] of Object.entries(r.cherchees)) if (!cherchees[cle] || cherchees[cle].le < c.le) cherchees[cle] = c;
  const ou = lues.map((r) => r.ou).find(Boolean);
  return { logiciel: lues[0].logiciel, ...(ou ? { ou } : {}), cherchees };
}

/** La recherche notée sur la facture une fois la mission créée (les pièces déjà cherchées gardent leur résultat). */
export function avecRecherche(details: unknown, o: { pieces: readonly PieceAChercher[]; missionId: string | null; logiciel: string; le: string }): Record<string, unknown> {
  const d = objet(details);
  const avant = lireRecherche(d);
  const cherchees: Record<string, PieceCherchee> = { ...(avant?.cherchees ?? {}) };
  for (const p of o.pieces) cherchees[p.cle] = { libelle: p.libelle, le: o.le, mission_id: o.missionId, fin: null, resultat: null };
  return { ...d, recherche_pieces: { logiciel: o.logiciel, ou: ouChercher(o.logiciel), cherchees } };
}

/**
 * La recherche une fois la mission finie : chaque pièce cherchée par cette mission et toujours absente du dossier est
 * notée introuvable (mission terminée) ou échec (mission en échec, annulée). Une pièce arrivée depuis n'est pas notée.
 * null : rien à écrire.
 */
export function rechercheFinie(details: unknown, o: { missions: Readonly<Record<string, string>>; absentes: ReadonlySet<string>; le: string }): Record<string, unknown> | null {
  const d = objet(details);
  const r = lireRecherche(d);
  if (!r) return null;
  let change = false;
  const cherchees: Record<string, PieceCherchee> = {};
  for (const [cle, c] of Object.entries(r.cherchees)) {
    const statut = c.mission_id ? o.missions[c.mission_id] : undefined;
    const finie = !c.resultat && !rechercheEnCours(statut);
    if (finie && o.absentes.has(cle)) {
      cherchees[cle] = { ...c, fin: o.le, resultat: statut === "terminee" ? "introuvable" : "echec" };
      change = true;
    } else cherchees[cle] = c;
  }
  return change ? { ...d, recherche_pieces: { ...objet(d.recherche_pieces), cherchees } } : null;
}

/**
 * Les données de la mission de recherche, portées par ce que le site écrit (le robot en service, même d'avant ce lot,
 * les applique sans mise à jour) :
 * - `vente.autorisations` : « jamais » pour chaque opération du magasin (Facturer en tête : ce n'est pas une
 *   facturation ; ni télétransmission, ni commande, ni envoi), la décision la plus prudente l'emporte sur les réglages ;
 * - `facturation_portail` : le portail de la plateforme, facturé par l'opticien et fermé aux robots (`sans_portail`) :
 *   jamais ouvert, et aucune action sur une page de ce portail, même atteinte par un lien depuis le logiciel ;
 * - `lecture_seule` et les pièces cherchées (lues par le robot à jour, lib/pieces-lecture-seule.ts).
 */
export function donneesRecherche(o: { factureId: string; pieces: readonly PieceAChercher[]; portail: string; noms?: readonly string[]; logiciel: string }): Record<string, unknown> {
  const noms = [...new Set([o.portail, ...(o.noms ?? [])].map((n) => texte(n, 120)).filter(Boolean))];
  const operations = ["auto.facture", ...OPERATIONS.map((x) => x.id).filter((id) => id !== "auto.facture")];
  return {
    facture_id: o.factureId, pieces: o.pieces, portail: o.portail, logiciel: o.logiciel, lecture_seule: true, ou: ouChercher(o.logiciel),
    vente: { motif: "Recherche de pièces en lecture seule dans le logiciel", autorisations: operations.map((operation) => ({ operation, decision: "jamais" })) },
    facturation_portail: { par: "opticien", plateforme: o.portail, noms, sans_portail: true },
  };
}

/** Le titre de la mission (« Récupérer les pièces pour le dépôt sur Ociane Matmut — NOM »). */
export const titreRecherche = (portail: string, client: string) =>
  `Récupérer les pièces pour le dépôt sur ${portail}${client ? ` — ${client}` : ""}`;

const jjmmaaaa = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/**
 * Les consignes de la mission, portées par ce que le site écrit (le robot en service les suit tel quel) : LECTURE
 * SEULE dans le logiciel, jamais « Facturer », jamais de télétransmission, rien de commandé, jamais le portail de la
 * plateforme ; chaque pièce trouvée est lue puis nommée (nommer_document) ; une pièce introuvable est seulement dite
 * dans le compte rendu (pas de document_manquant : le dossier ne passe pas « En attente de document »).
 */
export function instructionsRecherche(o: {
  client: string; naissance?: string | null; numeroFacture: string; dateFacture?: string | null; portail: string; logiciel: string;
  pieces: readonly PieceAChercher[];
}): string {
  const liste = o.pieces.map((p) => p.libelle.toLowerCase()).join(", ");
  const facture = o.pieces.some((p) => p.genre === "Facture");
  const ne = o.naissance ? ` (né(e) le ${jjmmaaaa(o.naissance)})` : "";
  const du = o.dateFacture ? ` du ${jjmmaaaa(o.dateFacture)}` : "";
  return [
    `LECTURE SEULE dans ${o.logiciel}. But : retrouver les pièces qui manquent au dossier pour déposer la facture n° ${o.numeroFacture}${du} sur ${o.portail} : ${liste}.`,
    `1. Ouvre la fiche du client « ${o.client} »${ne} dans ${o.logiciel}.`,
    "2. Regarde les documents et les scans attachés à la fiche (ordonnance lunettes, ordonnance lentilles, accord de prise en charge). " +
      "Pour chaque pièce cherchée : ouvre-la ou télécharge-la, lis-la (lire_document), puis dis ce qu'elle est avec nommer_document " +
      "(ordonnance avec son équipement lunettes ou lentilles, accord_pec, facture avec son numéro). Une pièce d'un autre client ou d'un autre équipement ne compte pas. " +
      "Chaque document ouvert ou téléchargé est nommé avant la fin (« autre » s'il n'est pas une pièce cherchée) : ce qui n'est pas une pièce cherchée n'est pas gardé.",
    ...(facture ? [`3. La facture n° ${o.numeroFacture} : ouvre seulement son aperçu « Facture Client », comme pour une facturation déjà faite, et télécharge le PDF. Ne clique JAMAIS sur « Facturer ».`] : []),
    `Interdits : ne modifie rien dans ${o.logiciel}, ne crée rien, n'enregistre rien, ne supprime rien, ne coche rien, ne refacture pas, ne télétransmets pas, ne commande rien, n'envoie rien. ` +
      "Seulement naviguer et lire : ouvrir, aperçu, télécharger, rechercher (le nom du client dans un champ de recherche), fermer, onglets. " +
      `N'ouvre JAMAIS le portail ${o.portail} ni aucun autre site que ${o.logiciel} ; un lien qui y mène : n'y fais rien, reviens sur ${o.logiciel}.`,
    `Pièce introuvable : n'utilise pas document_manquant. Termine la mission (succes = true) en listant les pièces trouvées et celles qui ne sont pas dans ${o.logiciel}. ` +
      "Ne demande rien à l'opticien, sauf si la connexion au logiciel l'exige (code reçu par SMS).",
  ].join("\n");
}

/** Le refus du robot quand une recherche de pièces tente un geste qui écrit (lib/pieces-lecture-seule.ts). */
export { messageLectureSeule } from "./pieces-lecture-seule";
/** La réponse du robot quand une recherche de pièces appelle document_manquant : rien n'est mis en attente. */
export const MESSAGE_PAS_DE_DOCUMENT_MANQUANT =
  "Pas de document_manquant dans cette mission : le dossier ne doit pas passer « En attente de document ». " +
  "Termine la mission (succes = true) en listant les pièces trouvées et celles qui ne sont pas dans le logiciel.";

// ---------------------------------------------------------------------------
// La lecture d'un document douteux
// ---------------------------------------------------------------------------
/** Ce que Miya lit dans un document douteux (schéma de la lecture, lib/pieces-preparation-serveur.ts). */
const jjmmaaaaIso = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso.trim());
/**
 * Les personnes du dossier, données à la lecture d'un document douteux pour reconnaître le bon client : le client, sa
 * date de naissance, et l'assuré qui porte le contrat (un enfant peut être sur la facture ou l'accord de son parent).
 */
export const personnesDuDossier = (o: { client: string; assure?: string | null; naissance?: string | null }) =>
  [`Client du dossier : ${o.client || "inconnu"}${o.naissance ? ` (né(e) le ${jjmmaaaaIso(o.naissance)})` : ""}.`,
    o.assure && o.assure.trim() && o.assure.trim() !== o.client ? `Assuré (titulaire du contrat de mutuelle) : ${o.assure.trim()}.` : ""].filter(Boolean).join(" ");

export type LecturePiece = {
  genre: "accord_pec" | "refus_pec" | "demande_pec" | "facture" | "ordonnance" | "devis" | "devis_signe" | "carte_mutuelle" | "attestation_vitale" | "bon_commande" | "autre";
  numero_facture: string | null; numero_accord: string | null;
  equipement: "lunettes" | "lentilles" | "les_deux" | "inconnu";
  signe_par_le_client: boolean | null; meme_client: boolean | null;
};
/** Ce que la ligne attend du document : le genre de la pièce, l'équipement, le n° de la facture ou de l'accord, la signature. */
export type PieceAttendueLecture = { genre: string; equipement?: "LUNETTES" | "LENTILLES" | null; numeros?: readonly string[]; accord?: string | null; signee?: boolean };

const GENRE_DE_LA_PIECE: Record<string, LecturePiece["genre"][]> = {
  "Accord PEC": ["accord_pec"], Facture: ["facture"], Ordonnance: ["ordonnance"], Devis: ["devis", "devis_signe"], "Devis signé": ["devis_signe"],
  "Carte mutuelle": ["carte_mutuelle"], "Attestation Vitale": ["attestation_vitale"], "Bon de commande": ["bon_commande"],
};
const numeroPropre = (n: unknown) => String(n ?? "").replace(/^0+(?=\d)/, "").replace(/\s+/g, "").toLowerCase();

/**
 * Le document lu est-il la pièce attendue ? Même genre, même client (quand Miya a pu le dire), le bon numéro de
 * facture ou d'accord quand la ligne en a un et que le document en porte un, le bon équipement pour une ordonnance,
 * signé quand la pièce doit l'être. Rend le genre et l'équipement à donner au document, ou null : ce n'est pas la pièce.
 */
export function pieceReconnue(lu: LecturePiece, attendu: PieceAttendueLecture): { genre: LecturePiece["genre"]; equipement: "LUNETTES" | "LENTILLES" | null; numero: string | null; signe: boolean } | null {
  if (!(GENRE_DE_LA_PIECE[attendu.genre] ?? []).includes(lu.genre)) return null;
  if (lu.meme_client === false) return null;
  const numeros = (attendu.numeros ?? []).map(numeroPropre).filter(Boolean);
  if (lu.genre === "facture" && numeros.length && lu.numero_facture && !numeros.includes(numeroPropre(lu.numero_facture))) return null;
  if (lu.genre === "facture" && numeros.length && !lu.numero_facture) return null;
  if (lu.genre === "accord_pec" && attendu.accord && lu.numero_accord && numeroPropre(attendu.accord) !== numeroPropre(lu.numero_accord)) return null;
  let equipement: "LUNETTES" | "LENTILLES" | null = lu.equipement === "lunettes" ? "LUNETTES" : lu.equipement === "lentilles" ? "LENTILLES" : null;
  if (lu.genre === "ordonnance" && attendu.equipement) {
    if (equipement && equipement !== attendu.equipement) return null;
    // Une ordonnance qui ne dit pas l'équipement (ou les deux) : celui de la pièce attendue
    equipement = attendu.equipement;
  }
  if (attendu.signee && lu.signe_par_le_client !== true) return null;
  return { genre: lu.genre, equipement, numero: lu.genre === "facture" ? (lu.numero_facture ?? null) : null, signe: lu.signe_par_le_client === true };
}

/**
 * Le nom d'un document signé : « SIGNE » (« SIGNEE » pour une facture) juste après son TYPE, pour que la page le
 * reconnaisse signé (« NOM PRENOM ACCORD PEC SIGNE LUNETTES 2026.pdf »). Sans le TYPE dans le nom, il est mis avant
 * l'extension.
 */
export function nomAvecSigne(nom: string, type: string): string {
  if (/\bsigne(e|s|es)?\b/i.test(nom.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))) return nom;
  const mot = /^FACTURE\b/.test(type) ? "SIGNEE" : "SIGNE";
  const i = type ? nom.indexOf(type) : -1;
  if (i >= 0) return `${nom.slice(0, i + type.length)} ${mot}${nom.slice(i + type.length)}`;
  const ext = /\.[a-z0-9]{2,5}$/i.exec(nom)?.[0] ?? "";
  return `${nom.slice(0, nom.length - ext.length)} ${mot}${ext}`;
}
