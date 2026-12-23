// Onglets du navigateur du robot, factures récupérées dans le logiciel, pièces à joindre et messagerie du magasin.
// Fonctions pures (testées dans tests/robot-onglets.test.ts), appelées par worker/robot.ts.
// Le robot regarde et agit toujours dans UN onglet : ces règles disent lequel montrer quand un onglet s'ouvre ou se
// ferme, ce que l'IA peut lire des onglets (jamais l'adresse complète, qui peut contenir des jetons), et quand une
// mission de facturation garde la facture du logiciel et peut l'envoyer depuis la messagerie du magasin.
import { autorisationsDeLaVente, deciderGeste, estSansEnvoi } from "./robot-garde";
import { PARCOURS } from "./departs";
import { regleeEnregistree } from "./fiche-dossier";

// ---------------------------------------------------------------------------
// Mission de facturation
// ---------------------------------------------------------------------------
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/**
 * La mission facture-t-elle dans le logiciel ? Mission « Facturer et télétransmettre » (facturer_logiciel), parcours
 * « Vente prête à facturer », ou vente lancée depuis « À facturer » (donnees.vente.choix / point.id), ou vente dont
 * l'opération principale (première autorisation écrite par Nouvelle vente) est la facture, autrement que « Jamais Miya ».
 */
export function estMissionDeFacturation(m: { type: string; donnees?: unknown }): boolean {
  if (m.type === "facturer_logiciel") return true;
  const donnees = objet(m.donnees);
  if (donnees.savoir_faire_id === PARCOURS.facturer) return true;
  const vente = objet(donnees.vente);
  if (vente.choix === "facturer" || objet(vente.point).id === "facturer") return true;
  // Autorisations de la vente : la facture ne compte que si elle est l'opération principale, écrite en tête par
  // Nouvelle vente (operationsDuChoix). Une demande de prise en charge ou un « accord reçu » rappelle aussi la règle
  // de la facture, en dernière ligne, sans facturer : ce rappel ne fait pas une facturation.
  const lignes = Array.isArray(vente.autorisations) ? vente.autorisations : [];
  const premiere = objet(lignes[0]);
  if (premiere.operation !== "auto.facture") return false;
  const facture = autorisationsDeLaVente(donnees)["auto.facture"];
  return !!facture && facture !== "jamais";
}

// ---------------------------------------------------------------------------
// Messagerie du magasin (accès de type « email ») pour envoyer la facture
// ---------------------------------------------------------------------------
type AccesMin = { id: string; owner_id?: string | null; type?: string | null; nom: string };

/** Le magasin laisse-t-il Miya envoyer la facture (« Miya le fait seule » ou « Miya prépare, je valide ») ? */
export function envoiFacturePossible(r: {
  parametres: Record<string, unknown> | null | undefined; autonomie?: string | null;
  vente?: Readonly<Record<string, "seule" | "valider" | "jamais">>; sansEnvoi?: boolean;
}): boolean {
  if (r.sansEnvoi) return false;
  const v = deciderGeste({ operations: ["auto.envoi_facture"], sur: true }, { parametres: r.parametres, autonomie: r.autonomie, vente: r.vente });
  return v.action !== "refuser";
}

/**
 * Les messageries du magasin à ajouter aux sites d'une mission de facturation qui peut envoyer la facture : seulement
 * si aucun site de la mission n'est déjà une messagerie, et jamais l'accès d'un autre magasin.
 */
export function messageriesAAjouter<T extends AccesMin>(e: {
  ownerId: string; facturation: boolean; envoiPossible: boolean; sites: readonly AccesMin[]; tous: readonly T[];
}): T[] {
  if (!e.facturation || !e.envoiPossible) return [];
  if (e.sites.some((s) => s.type === "email")) return [];
  const vus = new Set(e.sites.map((s) => s.id));
  const r: T[] = [];
  for (const a of e.tous) {
    if (a.type !== "email" || a.owner_id !== e.ownerId || vus.has(a.id)) continue;
    vus.add(a.id); r.push(a);
  }
  return r;
}

/**
 * La phrase ajoutée au texte de départ du robot (noms des accès seulement, jamais d'identifiant), avec la façon
 * d'écrire l'e-mail : chaque chose dans son champ (21/12 : l'objet tapé dans le champ du destinataire, une adresse
 * tapée dans la recherche de Gmail).
 */
export function phraseMessagerie(noms: readonly string[]): string {
  if (!noms.length) return "";
  const liste = noms.map((n) => `« ${n} »`).join(" ou ");
  return `Pour envoyer la facture à la mutuelle par e-mail : ouvre la messagerie du magasin avec ouvrir_site (${liste}), ` +
    "dans un onglet à côté du logiciel, sans fermer le logiciel, et joins la facture et les pièces récupérées. " +
    "Le destinataire doit être écrit dans la procédure, la fiche de la plateforme ou le dossier : n'invente jamais une " +
    "adresse ; sinon, appelle demander_prise_en_main.\n" +
    "Pour écrire l'e-mail, chaque chose à sa place :\n" +
    "1. Clique sur « Nouveau message ».\n" +
    "2. Tape l'adresse du destinataire dans le champ « À », et seulement là.\n" +
    "3. Clique sur le champ « Objet », puis tape l'objet.\n" +
    "4. Clique dans le corps du message, puis tape le texte.\n" +
    "5. Joins les pièces avec l'icône trombone (« Joindre des fichiers »), facture comprise.\n" +
    "6. Avant « Envoyer », relis la page avec lire_page et vérifie « À », « Objet » et les pièces jointes, facture comprise ; " +
    "corrige ce qui n'est pas à sa place avant d'envoyer.\n" +
    "Ne tape jamais dans la barre de recherche de la messagerie (« Rechercher dans les messages », en haut de la page) " +
    "pour écrire un message : elle sert seulement à chercher.\n";
}

/**
 * La messagerie confirme l'envoi (« Message envoyé », « Votre message a bien été envoyé ») : une phrase courte, au
 * singulier (le dossier « Messages envoyés » de la messagerie ne compte pas).
 */
export function messageEnvoyeVisible(texte: string | null | undefined): boolean {
  const t = String(texte ?? "").slice(0, 8000).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’'`]/g, "'");
  for (const brute of t.split(/[\n.!?]+/)) {
    const p = brute.replace(/\s+/g, " ").trim();
    if (/^(votre |le |l')?(message|e-?mail|mail|courriel) (a (bien )?ete |bien )?envoye( avec succes)?$/.test(p)) return true;
  }
  return false;
}

/** Ctrl+Entrée (ou Cmd+Entrée) : envoie le message dans une messagerie, comme le bouton « Envoyer ». */
export function raccourciEnvoi(combo: string): boolean {
  const k = combo.toLowerCase().split("+").map((x) => x.trim());
  return k.length >= 2 && /^(return|enter|kp_enter)$/.test(k[k.length - 1]) && k.some((x) => ["ctrl", "control", "cmd", "meta", "super"].includes(x));
}

// ---------------------------------------------------------------------------
// Onglets
// ---------------------------------------------------------------------------
/** Ce que l'IA peut lire d'une adresse : le nom de domaine seulement (jamais le chemin ni les paramètres). */
export function domaineAffiche(url: string | null | undefined): string {
  const u = String(url ?? "").trim();
  if (!u || u === "about:blank") return "page vide";
  if (/^data:/i.test(u)) return "document";
  if (/^file:/i.test(u)) return "fichier du poste";
  if (/^(chrome|chrome-extension|edge|about):/i.test(u)) return "page du navigateur";
  try {
    const h = new URL(/^blob:/i.test(u) ? u.slice(5) : u).hostname.replace(/^www\./, "");
    return h || "document";
  } catch { return "adresse illisible"; }
}

/** Titre d'onglet lisible et court. */
const titreCourt = (t: string | null | undefined) => (String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 80) || "sans titre");

export type Onglet = { titre: string; url: string; actuel: boolean; /** Gardé pour la reprise d'une autre mission. */ garde?: boolean };

/** La liste des onglets pour l'IA : numéro, titre, domaine ; l'onglet actuel et ceux gardés pour une autre mission sont marqués. */
export function listeOnglets(onglets: readonly Onglet[]): string {
  if (!onglets.length) return "Aucun onglet ouvert.";
  return "Onglets ouverts :\n" + onglets.map((o, i) =>
    `${i + 1}. « ${titreCourt(o.titre)} » (${domaineAffiche(o.url)})${o.actuel ? " : onglet actuel" : ""}` +
    `${o.garde ? " : gardé pour une autre mission en attente, n'y touche pas" : ""}`).join("\n");
}

/**
 * L'onglet à montrer au début de l'action suivante : le dernier onglet ouvert par l'action précédente (encore ouvert),
 * sinon, si l'onglet actuel s'est fermé, le précédent encore ouvert (historique), sinon le dernier ouvert.
 */
export function choisirOnglet<T>(e: { actuel: T; ouverts: readonly T[]; nouveaux: readonly T[]; historique: readonly T[] }):
  { onglet: T | null; raison: "nouveau" | "ferme" | "inchange" } {
  const nouveau = [...e.nouveaux].reverse().find((p) => e.ouverts.includes(p) && p !== e.actuel);
  if (nouveau !== undefined) return { onglet: nouveau, raison: "nouveau" };
  if (e.ouverts.includes(e.actuel)) return { onglet: e.actuel, raison: "inchange" };
  const precedent = [...e.historique].reverse().find((p) => p !== e.actuel && e.ouverts.includes(p))
    ?? (e.ouverts.length ? e.ouverts[e.ouverts.length - 1] : undefined);
  return precedent === undefined ? { onglet: null, raison: "ferme" } : { onglet: precedent, raison: "ferme" };
}

/** Nom d'hôte d'une adresse, en minuscules ; vide si l'adresse n'est pas lisible. */
function hoteDeLAdresse(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

/**
 * Dit à l'IA qu'elle arrive sur un onglet laissé par une autre mission (ex. MyEasy resté connecté), au début de la
 * mission ou par ouvrir_site. L'interdiction ne vaut que pour l'écran trouvé en arrivant : la mission elle-même se fait
 * ensuite normalement dans cet onglet (facturer, ajouter un document à la fiche et l'enregistrer…).
 */
export const PHRASE_ONGLET_REPRIS = "L'onglet de ce site est resté tel que l'a laissé une mission précédente, peut-être sur un autre client. " +
  "Sur l'écran affiché en arrivant, ne valide et n'enregistre rien : reviens d'abord à l'accueil du site par ses menus, sans " +
  "recharger la page ni rouvrir l'adresse de connexion (cela peut déconnecter le site), puis fais ta mission normalement dans cet onglet.\n\n";

/** Ce que l'IA doit vérifier avant tout geste quand elle ne retrouve pas son écran tel qu'elle l'a laissé. */
const VERIFIER_LA_DEMANDE = "Retrouve sur le site où en est ce que tu faisais (liste ou suivi des demandes, fiche du client). Avant tout " +
  "geste, surtout avant le geste que l'opticien a validé, vérifie que l'écran est bien celui du client de cette mission : nom, " +
  "prénom et date de naissance. Ne valide et n'envoie jamais ce qui n'est pas à son nom.";

/**
 * Reprise d'une mission en attente (validation, question, préparée sans envoi, pause) : l'onglet de son dernier écran a
 * servi depuis à une autre mission (ex. le logiciel du magasin, partagé par toutes les missions).
 */
export const PHRASE_REPRISE_ECRAN_CHANGE = "ÉCRAN CHANGÉ DEPUIS TON ARRÊT : cet onglet a servi depuis à une autre mission, peut-être pour un " +
  "autre client, ou ta mission a continué sur un autre poste du magasin, et ce qui est affiché n'est peut-être plus où en est ta demande. " +
  `Ne recharge pas la page et ne rouvre pas l'adresse de connexion. ${VERIFIER_LA_DEMANDE}\n\n`;

/** Reprise d'une mission en attente : l'onglet de son dernier écran n'est plus ouvert, le site vient d'être rouvert. */
export const PHRASE_REPRISE_ECRAN_ROUVERT = "ÉCRAN ROUVERT : l'onglet où tu t'étais arrêté n'est plus ouvert, le site vient d'être rouvert. " +
  `${VERIFIER_LA_DEMANDE}\n\n`;

/** Domaine d'une adresse (« login.myeasyoptic.com » → « myeasyoptic.com ») ; vide si l'adresse n'est pas lisible. */
function domaineDeLAdresse(url: string): string {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return h ? h.split(".").slice(-2).join(".") : "";
  } catch { return ""; }
}

/** Adresse chez Google (google.fr, www.google.com, mail.google.com, www.google.co.uk…). */
function estAdresseGoogle(url: string): boolean {
  return /^google\.[a-z]+$/.test(domaineDeLAdresse(url)) || /(^|\.)google\.[a-z]+\.[a-z]+$/.test(hoteDeLAdresse(url));
}

/** Le moteur de recherche Google lui-même (www.google.fr…) : l'adresse d'un site « à trouver ». */
function estMoteurGoogle(url: string): boolean {
  return /^(www\.)?google\.[a-z]+(\.[a-z]+)?$/.test(hoteDeLAdresse(url));
}

/** Hôte d'un service Google ; la messagerie enregistrée sous son adresse courte (« gmail.com ») est « mail.google.com ». */
function hoteDuService(url: string): string {
  const h = hoteDeLAdresse(url);
  return h === "gmail.com" || h === "www.gmail.com" ? "mail.google.com" : h;
}

/**
 * Un onglet est-il sur ce site ? Même domaine (« login.exemple.com » et « app.exemple.com »). Pour un service Google
 * (messagerie, y compris enregistrée « gmail.com »), même hôte seulement. Pour un site « à trouver » (adresse = recherche
 * Google), jamais : un onglet Google déjà ouvert (messagerie, compte, ancienne recherche d'une autre mission) n'est jamais
 * pris pour ce site.
 */
function ongletSurLeSite(adresseSite: string, adresseOnglet: string): boolean {
  const domaine = domaineDeLAdresse(adresseSite);
  if (!domaine || estMoteurGoogle(adresseSite)) return false;
  if (estServiceGoogle(adresseSite)) return hoteDuService(adresseOnglet) === hoteDuService(adresseSite);
  return domaineDeLAdresse(adresseOnglet) === domaine;
}

/** Adresse d'un service Google, messagerie enregistrée « gmail.com » comprise : reconnu sur son hôte seulement. */
function estServiceGoogle(url: string): boolean {
  return estAdresseGoogle(url) || domaineDeLAdresse(url) === "gmail.com";
}

// ---------------------------------------------------------------------------
// Mémoire des onglets du Chrome du magasin (gardé ouvert d'une mission à l'autre)
// ---------------------------------------------------------------------------
/**
 * Ce que le robot retient de chaque onglet, d'une mission à l'autre (worker/robot.ts) : la dernière mission qui y a
 * travaillé, et la mission en attente (validation, question, préparée sans envoi, pause) qui le garde pour sa reprise
 * parce qu'il montre son dernier écran. undefined : aucune (ex. onglet ouvert à la main, ou robot redémarré).
 */
export type MemoireOnglets<T> = { derniereMission: (onglet: T) => string | undefined; gardePar: (onglet: T) => string | undefined };

/** La mémoire lue dans ce que garde le robot : onglets gardés (mission → onglet) et dernière mission de chaque onglet. */
export function memoireDesOnglets<T extends object>(gardes: ReadonlyMap<string, T>, dernieres: WeakMap<T, string>): MemoireOnglets<T> {
  return {
    derniereMission: (o) => dernieres.get(o),
    gardePar: (o) => { for (const [mission, x] of gardes) if (x === o) return mission; return undefined; },
  };
}

/** L'onglet est gardé pour la reprise d'une AUTRE mission en attente : aucune mission n'y va, aucune ne le ferme. */
export function gardePourUneAutre<T>(memoire: MemoireOnglets<T> | undefined, onglet: T, mission: string | undefined): boolean {
  const g = memoire?.gardePar(onglet);
  return !!g && g !== mission;
}

/** L'onglet a servi en dernier à une autre mission (ou à aucune mission connue) : l'IA doit être prévenue en y arrivant. */
export function ecranDUneAutreMission<T>(memoire: MemoireOnglets<T>, onglet: T, mission: string): boolean {
  return memoire.derniereMission(onglet) !== mission;
}

/** Au plus ce nombre d'onglets gardés : au-delà, la garde la plus ancienne est levée (les onglets ne s'empilent pas). */
export const MAX_ONGLETS_GARDES = 5;

/**
 * Garde l'onglet du dernier écran d'une mission qui s'arrête en attente, pour qu'elle le retrouve tel quel à sa reprise.
 * Un onglet n'est gardé que pour une mission ; au-delà de `max`, la garde la plus ancienne est levée.
 */
export function garderOnglet<T>(gardes: Map<string, T>, mission: string, onglet: T, max = MAX_ONGLETS_GARDES): void {
  gardes.delete(mission);
  for (const [id, o] of gardes) if (o === onglet) gardes.delete(id);
  gardes.set(mission, onglet);
  while (gardes.size > max) gardes.delete(gardes.keys().next().value as string);
}

/**
 * L'onglet gardé pour une mission l'est-il encore, d'après la mission enregistrée ? Oui tant qu'elle peut reprendre sur
 * cet écran : à valider, question, pause, relancée (en file ou en cours), ou « Préparer sans envoyer » terminée sans que
 * l'opticien ait encore cliqué « C'est bon, envoyer ». Non si elle est annulée, en échec, terminée autrement ou introuvable,
 * ni si l'opticien l'a réglée lui-même (« C'est réglé » : `donnees.reglee`, statut inchangé, lib/missions-reglees.ts), tant
 * qu'elle n'est pas repartie depuis (même règle que la fiche du dossier : lib/fiche-dossier.ts, regleeEnregistree).
 */
export function ongletEncoreGarde(mission: { statut?: string | null; donnees?: unknown; updated_at?: string | null } | null | undefined): boolean {
  if (!mission) return false;
  const statut = String(mission.statut ?? "");
  if (statut === "annulee" || statut === "echec") return false;
  const d = objet(mission.donnees);
  if (regleeEnregistree(d.reglee, mission.updated_at)) return false;
  if (statut !== "terminee") return true;
  return estSansEnvoi(d) && Object.keys(objet(d.envoi_accorde)).length === 0;
}

/**
 * Magasin à plusieurs postes : la garde est propre au Chrome d'un poste, mais une mission validée peut repartir sur un
 * autre poste puis revenir. A-t-elle tourné ailleurs depuis la fin de sa dernière exécution ici (`finIci`) ? Oui si son
 * journal enregistré (missions.journal, tel qu'au moment où ce poste la reprend) a une étape plus récente : le robot
 * écrit le journal de chaque exécution, le site jamais. Rien de connu ici (robot redémarré) : non.
 */
export function aTourneAilleurs(journal: unknown, finIci: string | null | undefined): boolean {
  const fin = Date.parse(String(finIci ?? ""));
  if (!Number.isFinite(fin) || !Array.isArray(journal)) return false;
  return journal.some((j) => {
    const t = Date.parse(String(objet(j).t ?? ""));
    return Number.isFinite(t) && t > fin;
  });
}

/** Réponse de l'outil onglets (ou d'un raccourci) qui viserait l'onglet gardé d'une autre mission. */
export const REFUS_ONGLET_GARDE = "Refusé : cet onglet garde le dernier écran d'une autre mission, qui attend la validation ou la réponse " +
  "de l'opticien. N'y va pas et ne le ferme pas : ouvre ton site avec ouvrir_site (un nouvel onglet s'ouvrira si besoin).";

/** Les onglets où cette mission peut aller (jamais celui gardé pour une autre) ; l'onglet actuel seulement s'il en est. */
function sansLesOngletsGardes<T>(e: { actuel: T | null; ouverts: readonly T[]; mission?: string; memoire?: MemoireOnglets<T> }): { actuel: T | null; ouverts: readonly T[] } {
  if (!e.memoire) return { actuel: e.actuel, ouverts: e.ouverts };
  const ouverts = e.ouverts.filter((o) => !gardePourUneAutre(e.memoire, o, e.mission));
  return { actuel: e.actuel !== null && !gardePourUneAutre(e.memoire, e.actuel, e.mission) ? e.actuel : null, ouverts };
}

/** L'onglet actuel s'il convient, sinon le premier onglet ouvert qui convient ; null s'il n'y en a aucun. */
function actuelSinonPremier<T>(e: { actuel: T | null; ouverts: readonly T[]; adresseDe: (onglet: T) => string }, convient: (adresse: string) => boolean): T | null {
  const ok = (o: T) => convient(e.adresseDe(o));
  if (e.actuel !== null && e.ouverts.includes(e.actuel) && ok(e.actuel)) return e.actuel;
  return e.ouverts.find(ok) ?? null;
}

/**
 * Début d'une mission, Chrome du magasin gardé ouvert : l'onglet déjà ouvert sur le site principal de la mission
 * (ex. MyEasy connecté) est repris tel quel, sans recharger ni rouvrir l'adresse de connexion (qui déconnecte MyEasy).
 * L'onglet actuel s'il est sur ce site, sinon le premier onglet ouvert sur ce site ; null s'il n'y en a aucun.
 */
export function ongletDuSitePrincipal<T>(e: {
  adresseSite: string; actuel: T | null; ouverts: readonly T[]; adresseDe: (onglet: T) => string;
  /** Mission en cours et mémoire des onglets : l'onglet gardé pour une autre mission en attente n'est jamais repris. */
  mission?: string; memoire?: MemoireOnglets<T>;
}): T | null {
  const domaine = domaineDeLAdresse(e.adresseSite);
  // Site « à trouver » : son adresse est une recherche Google, jamais un onglet Google déjà ouvert (Gmail, compte…)
  if (!domaine || estAdresseGoogle(e.adresseSite)) return null;
  return actuelSinonPremier({ ...e, ...sansLesOngletsGardes(e) }, (adresse) => domaineDeLAdresse(adresse) === domaine);
}

/**
 * La mission reprend son propre travail : pause (donnees.reprise), validation de l'opticien (« Valider » d'une ancienne
 * mission, geste validé avant la reprise) ou « C'est bon, envoyer » après « Préparer sans envoyer » (donnees.envoi_accorde,
 * lib/envoi-apres-preparation.ts). L'écran resté ouvert est alors le sien : jamais l'avertissement PHRASE_ONGLET_REPRIS,
 * qui lui dirait de n'y rien valider alors que l'opticien vient justement de valider ce geste.
 */
export function repriseDeLaMemeMission(e: { reprise?: unknown; envoiAccorde?: unknown; confirmationValidee?: boolean; gestesValides?: number }): boolean {
  const rempli = (v: unknown) => !!v && typeof v === "object" && Object.keys(v).length > 0;
  return rempli(e.reprise) || rempli(e.envoiAccorde) || e.confirmationValidee === true || (e.gestesValides ?? 0) > 0;
}

/**
 * Reprise de la même mission : l'onglet où elle travaillait, cherché parmi TOUS les onglets ouverts (la plateforme a pu
 * s'ouvrir dans un 2e onglet, à côté de MyEasy). L'onglet actuel s'il est sur un site de la mission, sinon le premier
 * onglet ouvert sur l'un d'eux ; null s'il n'y en a aucun (le robot ouvre alors le site).
 */
export function ongletDeLaMission<T>(e: { adressesSites: readonly string[]; actuel: T | null; ouverts: readonly T[]; adresseDe: (onglet: T) => string }): T | null {
  return actuelSinonPremier(e, (adresse) => e.adressesSites.some((s) => ongletSurLeSite(s, adresse)));
}

/**
 * Reprise de la même mission dans le Chrome du magasin : l'onglet de son dernier écran, gardé pour elle quand elle s'est
 * arrêtée en attente, repris exactement, où qu'il soit. Sinon (onglet du logiciel, jamais gardé car partagé ; garde
 * levée), un onglet sur l'un de ses sites où elle a travaillé en dernier, puis n'importe quel onglet sur l'un de ses
 * sites, jamais celui gardé pour une autre mission. `ecranChange` : l'onglet a servi depuis à une autre mission (ou à
 * aucune mission connue), ou la mission a tourné depuis sur un autre poste (`ailleurs`, voir aTourneAilleurs) ; l'IA en
 * est alors prévenue (PHRASE_REPRISE_ECRAN_CHANGE). null : aucun onglet, le robot rouvre le site dans un nouvel onglet
 * (PHRASE_REPRISE_ECRAN_ROUVERT).
 */
export function ongletDeReprise<T>(e: {
  mission: string; adressesSites: readonly string[]; actuel: T | null; ouverts: readonly T[]; adresseDe: (onglet: T) => string;
  memoire: MemoireOnglets<T>; ailleurs?: boolean;
}): { onglet: T; ecranChange: boolean } | null {
  const sien = e.ouverts.find((o) => e.memoire.gardePar(o) === e.mission);
  let onglet: T | null = sien ?? null;
  if (onglet === null) {
    const libres = sansLesOngletsGardes(e);
    const ouSaMission = libres.ouverts.filter((o) => e.memoire.derniereMission(o) === e.mission);
    onglet = ongletDeLaMission({ ...e, actuel: libres.actuel, ouverts: ouSaMission }) ?? ongletDeLaMission({ ...e, ...libres });
  }
  return onglet === null ? null : { onglet, ecranChange: e.ailleurs === true || ecranDUneAutreMission(e.memoire, onglet, e.mission) };
}

/** Où ouvrir un site : onglet déjà sur le site (« garder » l'actuel, « aller » sur un autre), onglet neuf, ou onglet actuel vide. */
export type ChoixOnglet<T> =
  | { action: "garder" | "aller"; onglet: T }
  | { action: "nouvel_onglet" | "ici" };

const estVide = (adresse: string) => !adresse || adresse === "about:blank";

/**
 * ouvrir_site : l'onglet actuel d'abord s'il est déjà sur le site (rien n'est rechargé), sinon un onglet déjà ouvert sur
 * ce site, sinon un onglet neuf (jamais à la place d'un onglet qui affiche un autre site, ex. MyEasy connecté).
 * Site « à trouver » (recherche Google) : jamais un onglet Google déjà ouvert (Gmail…) ; la recherche s'ouvre dans
 * l'onglet actuel s'il est vide ou s'il est lui-même une recherche Google, sinon dans un onglet neuf.
 */
export function ouvertureDuSite<T>(e: {
  adresseSite: string; actuel: T; ouverts: readonly T[]; adresseDe: (onglet: T) => string;
  /** Mission en cours et mémoire des onglets : l'onglet gardé pour une autre mission en attente n'est jamais choisi. */
  mission?: string; memoire?: MemoireOnglets<T>;
}): ChoixOnglet<T> {
  const libres = sansLesOngletsGardes(e);
  const existant = actuelSinonPremier({ ...e, ...libres }, (adresse) => ongletSurLeSite(e.adresseSite, adresse));
  if (existant !== null) return { action: existant === e.actuel ? "garder" : "aller", onglet: existant };
  // Onglet actuel gardé pour une autre mission (ne devrait pas arriver) : jamais rien n'y est ouvert
  if (libres.actuel === null) return { action: "nouvel_onglet" };
  const adresse = e.adresseDe(e.actuel);
  if (estVide(adresse)) return { action: "ici" };
  if (estMoteurGoogle(e.adresseSite) && estMoteurGoogle(adresse)) return { action: "ici" };
  return { action: "nouvel_onglet" };
}

/** Même adresse de page (origine et chemin, sans la suite « ?… » ni « #… »). */
function memePage(a: string, b: string): boolean {
  try {
    const x = new URL(a); const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname;
  } catch { return false; }
}

/**
 * Parcours d'entraînement dans le Chrome du magasin (démonstration surveillée « Montrez-moi », essai sur un chemin
 * appris) : le site visé ne remplace jamais l'onglet d'un autre site (ex. MyEasy connecté).
 * - « garder » : l'onglet actuel est déjà sur le site visé ;
 * - « aller » : le site visé est le logiciel du magasin et un autre onglet y est déjà (jamais un 2e onglet du logiciel) ;
 * - « nouvel_onglet » : l'onglet actuel affiche un autre site ; « ici » : l'onglet actuel est vide.
 * `charger` : l'adresse visée est à ouvrir dans l'onglet retenu. Toujours pour un onglet neuf ou vide ; pour un onglet
 * déjà sur le site, seulement quand le chemin appris exige une page précise et que l'onglet n'y est pas déjà.
 */
export function ongletDEntrainement<T>(e: {
  adresseVisee: string; logiciel: boolean; cheminExige: boolean; actuel: T; ouverts: readonly T[]; adresseDe: (onglet: T) => string;
}): ChoixOnglet<T> & { charger: boolean } {
  const surLeSite = (adresse: string) => ongletSurLeSite(e.adresseVisee, adresse);
  const existant = e.logiciel ? actuelSinonPremier(e, surLeSite) : actuelSinonPremier({ ...e, ouverts: e.ouverts.filter((o) => o === e.actuel) }, surLeSite);
  if (existant !== null) {
    return { action: existant === e.actuel ? "garder" : "aller", onglet: existant, charger: e.cheminExige && !memePage(e.adresseDe(existant), e.adresseVisee) };
  }
  return { action: estVide(e.adresseDe(e.actuel)) ? "ici" : "nouvel_onglet", charger: true };
}

/**
 * Fin de mission, Chrome du magasin gardé ouvert : les onglets que les sites ont ouverts pendant la mission (PDF, aperçus,
 * fenêtres) et qui ne servent plus sont refermés, pour qu'ils ne s'empilent pas d'une mission à l'autre. Un onglet ouvert
 * par le site est refermé s'il n'est sur aucun site du magasin, ou si un autre onglet resté ouvert est déjà sur le même
 * site. Jamais : un onglet du logiciel du magasin, un onglet gardé pour la reprise d'une mission en attente, l'onglet du
 * dernier écran, quel que soit son site (ex. fenêtre de connexion e-CPS ou portail atteint par connexion unique, que
 * l'opticien doit regarder ou terminer), un onglet ouvert par le robot ou avant la mission, ni tous les onglets.
 */
export function ongletsAFermer<T>(e: {
  ouverts: readonly T[]; ouvertsParLeSite: readonly T[]; actuel: T | null;
  garde: (onglet: T) => boolean; logiciel: (onglet: T) => boolean; siteDe: (onglet: T) => string | null;
}): T[] {
  const fermer: T[] = [];
  for (const o of e.ouvertsParLeSite) {
    if (o === e.actuel || !e.ouverts.includes(o) || fermer.includes(o) || e.garde(o) || e.logiciel(o)) continue;
    const site = e.siteDe(o);
    const doublon = site !== null && e.ouverts.some((x) => x !== o && !fermer.includes(x) && e.siteDe(x) === site);
    if (site === null || doublon) fermer.push(o);
  }
  while (fermer.length && fermer.length >= e.ouverts.length) fermer.pop();
  return fermer;
}

// Actions qui agissent sur la page (clic, saisie, touche, défilement, navigation) : choisies en regardant l'onglet
// d'avant, elles ne sont pas faites sur l'onglet que le robot vient d'afficher ; l'IA regarde d'abord ce nouvel onglet.
const AGIT_SUR_LA_PAGE = new Set([
  "left_click", "right_click", "middle_click", "double_click", "triple_click", "left_click_drag", "left_mouse_down", "left_mouse_up",
  "scroll", "type", "key", "hold_key", "cliquer", "remplir", "choisir", "ouvrir_url", "saisir_identifiant", "saisir_mot_de_passe",
]);
export const agitSurLaPage = (nomAction: string): boolean => AGIT_SUR_LA_PAGE.has(nomAction);

/** La phrase dite à l'IA quand le robot a changé d'onglet tout seul. */
export function phraseBascule(raison: "nouveau" | "ferme", titre: string, url: string): string {
  const quoi = `« ${titreCourt(titre)} » (${domaineAffiche(url)})`;
  return raison === "nouveau"
    ? `Un nouvel onglet s'est ouvert : ${quoi}. Tu es maintenant dessus ; les autres onglets restent ouverts (outil onglets pour les voir ou revenir).`
    : `L'onglet où tu étais s'est fermé : tu es revenue sur l'onglet ${quoi}.`;
}

/**
 * Raccourcis clavier de changement d'onglet (Ctrl+Tab, Ctrl+Maj+Tab, Ctrl+PageSuivante, Ctrl+PagePrécédente,
 * Ctrl+1 à Ctrl+8, Ctrl+9 = dernier) : l'index (à partir de 0) de l'onglet visé, ou null si ce n'est pas un tel raccourci.
 * Envoyés à la page, ils ne changeraient pas d'onglet : le robot change d'onglet lui-même.
 * `garde(i)` : l'onglet n° i est gardé pour une autre mission. Ctrl+Tab, Ctrl+PageSuivante et Ctrl+PagePrécédente passent
 * par-dessus (l'onglet libre suivant, ou l'actuel s'il n'y en a aucun) ; Ctrl+1 à Ctrl+9 visent leur numéro tel quel
 * (le robot refuse alors d'y aller).
 */
export function ongletDuRaccourci(combo: string, actuel: number, nombre: number, garde: (i: number) => boolean = () => false): number | null {
  const k = combo.toLowerCase().split("+").map((x) => x.trim()).filter(Boolean);
  if (k.length < 2 || nombre < 1) return null;
  const mods = new Set(k.slice(0, -1).map((x) => (x === "control" ? "ctrl" : x === "cmd" || x === "meta" || x === "super" ? "meta" : x)));
  const touche = k[k.length - 1];
  const ctrl = mods.has("ctrl"), meta = mods.has("meta"), shift = mods.has("shift"), alt = mods.has("alt");
  if (alt || !(ctrl || meta)) return null;
  const voisin = (sens: 1 | -1) => {
    for (let pas = 1; pas < nombre; pas++) {
      const i = (((actuel + sens * pas) % nombre) + nombre) % nombre;
      if (!garde(i)) return i;
    }
    return ((actuel % nombre) + nombre) % nombre;
  };
  if (ctrl && touche === "tab") return voisin(shift ? -1 : 1);
  if (ctrl && !shift && ["pagedown", "page_down", "next"].includes(touche)) return voisin(1);
  if (ctrl && !shift && ["pageup", "page_up", "prior"].includes(touche)) return voisin(-1);
  if (!shift && /^[1-9]$/.test(touche)) {
    const n = Number(touche);
    if (n === 9) return nombre - 1;
    return n <= nombre ? n - 1 : null;
  }
  return null;
}

/** Fermer l'onglet n° i (à partir de 0) : refusé pour le dernier onglet, et pour le dernier onglet du logiciel du magasin. */
export function refusFermeture(onglets: readonly { logiciel: boolean }[], i: number): string | null {
  if (!Number.isInteger(i) || i < 0 || i >= onglets.length) return `Aucun onglet n° ${i + 1} : appelle onglets avec action « lister ».`;
  if (onglets.length === 1) return "Refusé : c'est le seul onglet ouvert.";
  if (onglets[i].logiciel && onglets.filter((o) => o.logiciel).length === 1) return "Refusé : c'est le dernier onglet du logiciel du magasin, il reste ouvert.";
  return null;
}

/**
 * Le site de la mission qui correspond à l'adresse d'un onglet : même nom d'hôte d'abord, sinon même domaine. Comme
 * pour ongletSurLeSite, un service Google (messagerie, y compris enregistrée sous son adresse courte « gmail.com », qui
 * est sur « mail.google.com » ; site « à trouver ») n'est reconnu que sur son hôte : jamais une recherche Google ni le
 * compte Google pour la messagerie.
 * null : l'onglet n'est sur aucun site connu (aperçu, PDF…) ; le robot garde alors le site où il était.
 */
export function siteDeLAdresse<T extends { url: string }>(url: string, sites: readonly T[]): T | null {
  const h = hoteDuService(url);
  if (!h) return null;
  const domaine = domaineDeLAdresse(url);
  return sites.find((s) => hoteDuService(s.url) === h)
    ?? sites.find((s) => !estServiceGoogle(s.url) && domaineDeLAdresse(s.url) === domaine) ?? null;
}

/**
 * Site retenu pour un onglet du Chrome du magasin, d'une mission à l'autre (worker/robot.ts) : l'accès ouvert dans cet
 * onglet par ouvrir_site, ou celui où le robot était quand une mission s'est arrêtée sur un écran que son adresse ne dit
 * pas (PDF, portail atteint par connexion unique), avec l'hôte de l'onglet à ce moment-là.
 */
export type SiteRetenu = { acces: string; hote: string };

/**
 * Le site d'un onglet où le robot arrive, pour que les garde-fous jugent ses boutons pour ce site (ex. « Envoyer » de la
 * messagerie, jamais comme un geste du logiciel) : le site retenu pour cet onglet tant qu'il reste sur le même hôte
 * (« outlook.com » enregistré, onglet sur « outlook.live.com » ; reprise d'une mission sur l'onglet gardé pour elle), sinon
 * celui de son adresse parmi les sites de la mission, sinon le site retenu. Le site retenu n'est cherché que parmi les
 * sites de la mission puis les accès de son magasin. null : rien de connu, le robot garde le site où il était.
 */
export function siteDeLOnglet<T extends { id: string; url: string }>(e: {
  url: string; retenu?: SiteRetenu | null; sites: readonly T[]; accesDuMagasin?: readonly T[];
}): T | null {
  const r = e.retenu;
  const retenu = r ? e.sites.find((s) => s.id === r.acces) ?? (e.accesDuMagasin ?? []).find((s) => s.id === r.acces) ?? null : null;
  if (retenu && r && r.hote === hoteDeLAdresse(e.url)) return retenu;
  return siteDeLAdresse(e.url, e.sites) ?? retenu;
}

/**
 * Fin de mission : le site à retenir pour l'onglet du dernier écran quand son adresse ne le rattache à aucun site de la
 * mission (PDF, portail atteint par connexion unique) : celui où le robot était (`site`), pour que la mission le retrouve
 * à sa reprise. null : rien à retenir (onglet vide ou du navigateur, site déjà retenu pour ce même hôte, adresse suffisante).
 */
export function siteARetenirEnFin<T extends { id: string; url: string }>(e: {
  url: string; retenu?: SiteRetenu | null; sites: readonly T[]; site: T;
}): SiteRetenu | null {
  if (!/^(https?|blob|data|file):/i.test(e.url)) return null;
  const hote = hoteDeLAdresse(e.url);
  if ((e.retenu && e.retenu.hote === hote) || siteDeLAdresse(e.url, e.sites)) return null;
  return { acces: e.site.id, hote };
}

// ---------------------------------------------------------------------------
// Pièces à joindre
// ---------------------------------------------------------------------------
/** Nom lisible d'un fichier temporaire du robot (sans le dossier ni le préfixe unique ajouté au téléchargement). */
export function nomDuFichier(chemin: string): string {
  const base = chemin.split(/[\\/]/).pop() ?? chemin;
  return base.replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-/i, "");
}

/**
 * Les pièces nommées par l'IA (outil choisir_pieces), retrouvées parmi les fichiers joignables : nom exact d'abord
 * (sans tenir compte des majuscules), sinon un nom qui contient le texte donné, s'il n'y en a qu'un.
 */
export function trouverPieces(fichiers: readonly string[], noms: readonly string[]): { trouves: string[]; inconnus: string[] } {
  const uniques = [...new Set(fichiers)];
  const net = (t: string) => t.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^[«"' ]+|[»"' ]+$/g, "");
  const trouves: string[] = [];
  const inconnus: string[] = [];
  for (const brut of noms) {
    const n = net(String(brut ?? ""));
    if (!n) continue;
    const exact = uniques.filter((f) => net(nomDuFichier(f)) === n);
    const proches = exact.length ? exact : uniques.filter((f) => net(nomDuFichier(f)).includes(n));
    if (proches.length >= 1 && (exact.length || proches.length === 1)) {
      const f = proches[proches.length - 1];
      if (!trouves.includes(f)) trouves.push(f);
    } else inconnus.push(String(brut));
  }
  return { trouves, inconnus };
}

/**
 * Ce que le robot donne au sélecteur de fichiers, et ce qu'il en dit à l'IA. Si l'IA a choisi des pièces
 * (choisir_pieces), ce sont elles (la première seulement si le champ n'en accepte qu'un) ; sinon toutes les pièces si
 * le champ en accepte plusieurs, et la plus récente sinon.
 */
export function fichiersAJoindre(fichiers: readonly string[], multiple: boolean, choisis?: readonly string[] | null): { fichiers: string[]; message: string } {
  const uniques = [...new Set(fichiers)];
  if (!uniques.length) return { fichiers: [], message: "Le sélecteur de fichiers s'est ouvert, mais aucune pièce n'est disponible à joindre pour l'instant." };
  const retenus = (choisis ?? []).filter((f) => uniques.includes(f));
  if (retenus.length) {
    const donnes = multiple ? retenus : [retenus[0]];
    return { fichiers: donnes, message: `Pièce choisie jointe : ${donnes.map((f) => `« ${nomDuFichier(f)} »`).join(", ")}.` };
  }
  const autre = " Pour joindre une autre pièce, appelle choisir_pieces avec son nom, puis reclique sur le bouton de fichier.";
  if (multiple || uniques.length === 1) {
    return { fichiers: uniques, message: `Fichiers joints : ${uniques.map((f) => `« ${nomDuFichier(f)} »`).join(", ")}.${uniques.length > 1 ? " S'il ne fallait pas tout joindre, retire ceux en trop, ou appelle choisir_pieces avant de recliquer." : ""}` };
  }
  const dernier = uniques[uniques.length - 1];
  return {
    fichiers: [dernier],
    message: `Ce champ n'accepte qu'un fichier : « ${nomDuFichier(dernier)} » (le plus récent) a été joint.${autre}`,
  };
}
