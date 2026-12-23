// « Sur quel site dois-je aller ? » (23/12, l'opticienne : « quand c'est une mutuelle en direct, Miya me demande à
// chaque fois, met la mission en pause et me demande sur quel site elle doit aller ; je veux le même fonctionnement que
// pour une plateforme »). Le site où se fait une opération chez la plateforme ou la mutuelle ne se demande jamais à
// l'opticien :
// - le magasin a l'accès (nom ou adresse, comme lib/sites-dossier.ts) : la question est refusée et Miya reçoit le nom de
//   l'accès à ouvrir avec ouvrir_site ; elle continue seule ;
// - le magasin n'a AUCUN accès à ce nom : pas de question ni de pause répétée ; la mission s'arrête proprement avec
//   « Ajoutez l'accès … dans Sites & accès » (messageAccesDossierManquant), écrit une seule fois dans le dossier.
// Seulement pour une mission qui se fait chez la plateforme ou la mutuelle (missionChezLesSites) et une vraie question
// de choix du site (questionDuSite) : une information du dossier (numéro, carte, ordonnance), un problème de connexion
// (mot de passe, compte bloqué, code) ou une commande chez un verrier suit toujours son chemin habituel.
// Fonctions pures : aucune lecture de base ici (utilisées par worker/robot.ts et testées dans tests/robot-question-site.test.ts).
import { accesDeLaFiche, memeSite, siteNomme, type AccesConnu } from "./versions-action";
import { memePlateforme } from "./facturation-portail";
import {
  DEBUT_SITES, OPERATIONS_DES_SITES, demandeHorsDuSite, emporteSitesDuDossier, messageAccesDossierManquant, mutuelleEnDirect, mutuelleParPlateforme,
  type CatalogueSites,
} from "./sites-dossier";
import { operationsDuSavoir } from "./garde-mission";
import { intentionMission } from "./robot-garde";

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, " ");
const plat = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, "");

// Les mots qui désignent un site
const MOTS_SITE = "(site|sites|portail|portails|plateforme|plateformes|espace|extranet|url|acces)";
const OBJET_SITE = "(site|sites|portail|portails|plateforme|plateformes|espace|espaces|extranet)";
// « Quel site / portail / quelle plateforme », « sur quel site », « l'adresse (le lien) du site », « le lien vers le site
// de Génération », « où dois-je aller / faire la demande », « comment accéder au site de la mutuelle », « où se trouve
// l'espace professionnel », « passer par Almerys ou par le site d'APGIS ? », « je n'ai accès qu'à MyEasy », « je ne
// trouve pas le site de la mutuelle ». Jamais « quelle est l'adresse du client » ni « où saisir ce champ ».
const QUESTION_SITE = new RegExp([
  `\\b(quel|quelle|quels|quelles)\\s+(est\\s+(le|la|l)\\s+|sont\\s+les\\s+)?${MOTS_SITE}\\b`,
  `\\bsur\\s+(quel|quelle|quels|quelles)\\s+${MOTS_SITE}\\b`,
  `\\b(adresse|url|lien)\\s+(vers|pour|du|des|de\\s+la|de\\s+l|de)\\s+(le\\s+|la\\s+|l\\s+|les\\s+)?(${OBJET_SITE}|mutuelle)\\b`,
  "\\bou\\s+(dois[- ]je|faut[- ]il|je\\s+dois|est[- ]ce\\s+que\\s+je\\s+dois)\\s+(aller|envoyer|deposer|facturer|transmettre|me\\s+connecter|faire\\s+(la|cette)\\s+(demande|prise\\s+en\\s+charge|facturation|facture))\\b",
  `\\b(comment|ou)\\b[^.?!]{0,30}\\b(acceder|aller|me\\s+connecter|se\\s+connecter|ouvrir|trouver)\\s+(au|aux|a\\s+la|a\\s+l|a|sur\\s+le|sur\\s+la|sur\\s+l|sur|le|la|l)\\s+(${OBJET_SITE}|mutuelle)\\b`,
  `\\bou\\s+(se\\s+trouve|se\\s+trouvent|trouver|est|sont)\\s+(le|la|l|les)\\s+${OBJET_SITE}\\b`,
  `\\b(ne\\s+trouve\\s+pas|ne\\s+vois\\s+pas)\\s+(le|la|l|les|aucun|aucune)\\s+(${OBJET_SITE}|acces)\\b`,
  "\\bacces\\s+(qu|que)\\s+a\\b",
].join("|"));
// « Dois-je passer par Almerys ou par le site d'APGIS ? » : seulement si le texte nomme aussi un site (mot ou nom)
const OU_ENTRE = /\b(passer|aller|faire[^.?!]{0,30}?)\s+(par|sur)\s+[^,.;:?!]{2,60}\s+ou\s+(bien\s+)?(par|sur)\s+/;
const MOT_SITE = /\b(site|sites|portail|portails|plateforme|plateformes|espace|extranet|mutuelle|tiers payant)\b/;
// « Par le logiciel ou par le portail ? », « par e-mail ou sur le site ? » : le canal est un choix du magasin (fiches), pas
// une question de site
const CANAL = /\b(logiciel|logiciels|mail|email|e mail|courrier|teletransmission|noemie)\b/;
// « je n'ai pas (d') accès au portail … », « aucun accès à APGIS » : seulement si « pas d'accès » est DIRECTEMENT suivi
// d'un mot de site ou d'un nom de site (« pas accès au numéro d'adhérent », « sans accès à la carte » ne le sont pas)
const PAS_ACCES = /\b(pas|aucun|plus|sans)\s+(d\s+|de\s+l\s+|l\s+|les\s+)?acces\s+(?:(?:au|aux|a\s+la|a\s+l|a|sur\s+le|sur\s+la|sur\s+l|sur|pour\s+le|pour\s+la|pour|du|de\s+la|de\s+l|de|d|le|la|l)\s+)?(.{0,60})/;
const MOT_SITE_EN_TETE = /^(site|sites|portail|portails|plateforme|plateformes|espace|espaces|extranet|tiers payant|mutuelle)\b/;
// Une question qui demande autre chose que le site : une information du dossier, ou un problème de connexion
const HORS_SUJET = /\b(mot de passe|mots de passe|identifiant|identifiants|login|bloque|bloquee|verrouille|verrouillee|suspendu|suspendue|connexion|code|codes|sms|numero|numeros|adherent|adherente|ordonnance|ordonnances)\b|\bn\s*°/;
const CARTE_ABSENTE = /\b(acces\s+a\s+la|sans\s+la|pas\s+de)\s+carte\b|\bcarte(\s+(tiers\s+payant|mutuelle|vitale))?\s+(n\s+est\s+pas|est\s+absente|manque|est\s+illisible|introuvable)/;
// Une opération qui ne se fait pas chez la plateforme ou la mutuelle : commande chez un verrier ou un fournisseur
const AUTRE_OPERATION = /\b(verrier|verriers|fournisseur|fournisseurs|commande|commandes|commander|livraison|monture|montures|lentille|lentilles|edi)\b/;

/** Les mots d'un texte, sans accents ni ponctuation. */
const motsDe = (texte: string) => sansAccent(texte).split(/[^a-z0-9]+/).filter(Boolean);
/** Le texte (en mots) nomme-t-il ce nom ? Mots qui se suivent et forment tout le nom (« SP Santé », « spsante »). */
function nommeDans(mots: readonly string[], nom: string): boolean {
  const p = plat(nom);
  if (p.length < 3) return false;
  for (let i = 0; i < mots.length; i++) {
    let suite = "";
    for (let j = i; j < mots.length && suite.length < p.length; j++) {
      suite += mots[j];
      if (suite === p) return true;
    }
  }
  return false;
}
/** Le début de ce qui suit « pas d'accès » (« pas d'accès au portail Viamedis » : « portail viamedis »), ou "". */
const apresPasAcces = (texte: string) => (PAS_ACCES.exec(sansAccent(texte))?.[3] ?? "").split(/[,.;:?!]/)[0].trim();

/**
 * La question (ou la raison d'un arrêt) porte-t-elle sur le site où aller ou sur un accès qui manque ? « noms » : les
 * plateformes et mutuelles du dossier (et les autres noms de sites connus), qui comptent comme des noms de site.
 * Jamais une question sur une information du dossier (numéro, adhérent, carte absente, ordonnance), un problème de
 * connexion (mot de passe, identifiant, compte bloqué, code) ou une commande chez un verrier ou un fournisseur.
 */
export function questionDuSite(texte: string | null | undefined, noms: readonly string[] = []): boolean {
  const t = sansAccent(texte ?? "");
  if (!t.trim()) return false;
  if (HORS_SUJET.test(t) || CARTE_ABSENTE.test(t) || AUTRE_OPERATION.test(t)) return false;
  if (QUESTION_SITE.test(t)) return true;
  const mots = motsDe(t);
  if (OU_ENTRE.test(t) && !CANAL.test(t) && (MOT_SITE.test(t) || noms.some((n) => nommeDans(mots, n)))) return true;
  const apres = apresPasAcces(t);
  if (!apres) return false;
  if (MOT_SITE_EN_TETE.test(apres)) return true;
  const debut = motsDe(apres);
  return noms.some((n) => nommeDans(debut.slice(0, motsDe(n).length + 1), n) && plat(debut.join("")).startsWith(plat(n)));
}

/**
 * La mission se fait-elle chez la plateforme ou la mutuelle (même règle qu'à sa création, emporteSitesDuDossier) ? Oui si
 * ses instructions ont le bloc « site du dossier », si elle a un site à apprendre, si son parcours touche la prise en
 * charge, la facturation, les paiements… (operationsDuSavoir), pour une demande libre (toutes les opérations), ou si
 * son type ou son titre le dit (intentionMission). Une commande de verres ou un devis seuls : non.
 */
export function missionChezLesSites(m: { type: string; titre?: string | null; parcours?: string | null; instructions?: string | null; donnees?: unknown }): boolean {
  const d = m.donnees && typeof m.donnees === "object" && !Array.isArray(m.donnees) ? m.donnees as Record<string, unknown> : {};
  if ((m.instructions ?? "").includes(DEBUT_SITES)) return true;
  if (Array.isArray(d.sites_a_apprendre) && d.sites_a_apprendre.length) return true;
  if (m.parcours) return emporteSitesDuDossier({ savoirId: m.parcours, operations: operationsDuSavoir({ id: m.parcours }) });
  if (d.tache && typeof d.tache === "object") return true;
  return intentionMission({ typeMission: m.type, titreMission: m.titre ?? "" }).some((op) => OPERATIONS_DES_SITES.has(op));
}

export type ReponseSite =
  /** Le magasin a l'accès : la question est refusée, Miya l'ouvre elle-même. */
  | { action: "ouvrir"; site: string; acces: string; accesId: string; message: string }
  /** Aucun accès à ce nom : la mission s'arrête proprement, « Ajoutez l'accès … » (une seule fois dans le dossier). */
  | { action: "arreter"; site: string; message: string };

const GENRES_PLATEFORME = new Set(["portail_mutuelle", "plateforme", "mutuelle"]);

/**
 * Les plateformes de tiers payant que le texte nomme : celles du catalogue de la créatrice, et les accès « Mutuelles et
 * tiers payant » du magasin qui portent un nom (pas une adresse) et ne sont pas une mutuelle du catalogue. Nom entier en
 * mots qui se suivent, ou premier mot d'au moins 5 lettres (« Mercer » pour « Mercer Pro Santé »).
 */
export function plateformesNommees(texte: string, o: { catalogue?: CatalogueSites | null; acces?: readonly AccesConnu[] }): string[] {
  const mots = motsDe(texte);
  const mutuelleDuCatalogue = (n: string) => (o.catalogue?.mutuelles ?? []).some((m) => plat(m) === plat(n) || memePlateforme(m, n));
  const candidats = [
    ...(o.catalogue?.plateformes ?? []),
    ...(o.acces ?? []).filter((a) => GENRES_PLATEFORME.has(String(a.type ?? "")) && !/\.[a-z]{2,4}(\b|\/)/i.test(a.nom) && !/https?:/i.test(a.nom)
      && !mutuelleDuCatalogue(a.nom)).map((a) => a.nom),
  ];
  const r: string[] = [];
  for (const n of candidats) {
    const premier = motsDe(n)[0] ?? "";
    const nomme = nommeDans(mots, n) || (premier.length >= 5 && mots.includes(premier));
    if (nomme && siteNomme(n) && !r.some((x) => plat(x) === plat(n) || memePlateforme(x, n))) r.push(n.trim());
  }
  return r;
}

/**
 * Que faire d'une question sur le site ? Les sites visés : la plateforme nommée, sinon la mutuelle (sauf si le magasin a
 * répondu qu'elle passe par une plateforme). Le premier dont le magasin a un accès utilisable (hors logiciel et
 * messagerie) : « ouvrir ». Aucun accès à aucun des sites visés : « arreter » sur le premier. Sans plateforme nommée, une
 * autre plateforme de tiers payant nommée par la question (lue sur la carte : celle à qui l'accès manque, ou la seule
 * nommée quand la question ne nomme pas la mutuelle) passe avant la mutuelle, sauf si le magasin a répondu que la
 * mutuelle passe « Par son site, en direct » : ouverte si le magasin a son accès, sinon « Ajoutez l'accès <cette
 * plateforme> ». Null (la question suit son chemin habituel) : un accès « Je ne l'utilise pas », une demande que le
 * magasin fait depuis son logiciel ou par e-mail, une autre plateforme nommée quand le dossier en nomme une, une question
 * qui n'est pas sur le site, ou rien de nommé.
 */
export function reponseQuestionSite(o: {
  texte: string | null | undefined;
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] };
  /** Les accès du magasin (accesDuMagasinMarques : ceux qu'il dit ne pas utiliser sont indisponibles). */
  acces: readonly AccesConnu[];
  reponses?: Readonly<Record<string, string>>;
  /** Le catalogue de la créatrice : reconnaît une plateforme nommée par la question. */
  catalogue?: CatalogueSites | null;
}): ReponseSite | null {
  const reponses = o.reponses ?? {};
  const texte = o.texte ?? "";
  const sites = o.acces.filter((a) => a.type !== "logiciel" && a.type !== "email");
  const nommees = plateformesNommees(texte, { catalogue: o.catalogue, acces: sites });
  const tousNoms = [...o.noms.plateformes, ...o.noms.mutuelles];
  // Rien de nommé par le dossier ou la demande : Miya ne sait pas quel site est le bon, la question suit son chemin
  if (!tousNoms.some(siteNomme) || !questionDuSite(texte, [...tousNoms, ...nommees])) return null;
  const plateformes = o.noms.plateformes.filter(siteNomme);
  const mutuelles = o.noms.mutuelles.filter((m) => siteNomme(m) && !mutuelleParPlateforme(m, reponses));
  const duDossier = (n: string) => tousNoms.some((x) => plat(x) === plat(n) || memePlateforme(x, n)
    || (Math.min(plat(x).length, plat(n).length) >= 5 && memeSite(x, n)));
  const autres = nommees.filter((n) => !duDossier(n));
  // Le dossier nomme sa plateforme : une autre plateforme dans la question, c'est à l'opticien de trancher (comme avant)
  if (plateformes.length && autres.length) return null;
  // Sans plateforme nommée : la plateforme lue sur la carte passe avant la mutuelle (sauf réponse « en direct » du magasin)
  const enDirect = mutuelles.some((m) => mutuelleEnDirect(m, reponses));
  const mots = motsDe(texte);
  const manque = motsDe(apresPasAcces(texte));
  const sansAccesA = autres.find((n) => nommeDans(manque.slice(0, motsDe(n).length + 2), n) || manque.slice(0, 3).includes(motsDe(n)[0] ?? "-"));
  const carte = plateformes.length || enDirect ? null
    : sansAccesA ?? (autres.length === 1 && !tousNoms.some((n) => nommeDans(mots, n)) ? autres[0] : null);
  if (!carte && autres.length > 1) return null;
  const cibles = carte ? [carte] : plateformes.length ? plateformes : mutuelles;
  if (!cibles.length) return null;
  let indisponible = false;
  for (const nom of cibles) {
    if (demandeHorsDuSite(reponses, nom)) return null;
    const trouves = accesDeLaFiche(sites, { nom });
    const a = trouves.find((x) => !x.indisponible);
    if (a) {
      const exception = !plateformes.length && !carte && !enDirect
        ? " Seule exception : si la carte mutuelle du client nomme une plateforme de tiers payant dont le magasin a l'accès, va sur cette plateforme." : "";
      return { action: "ouvrir", site: nom.trim(), acces: a.nom, accesId: a.id, message: `Ne pose pas cette question à l'opticien : le site de ${nom.trim()} est ` +
        `l'accès « ${a.nom} » du magasin (Sites & accès). Ouvre-le avec ouvrir_site (nom : « ${a.nom} »), connecte-toi et fais ` +
        `l'opération toi-même jusqu'au bout.${exception}` };
    }
    if (trouves.length) indisponible = true;
  }
  if (indisponible) return null;
  const site = cibles[0].trim();
  return { action: "arreter", site, message: messageAccesDossierManquant(site) };
}

/**
 * Le compte rendu d'un arrêt dit-il « Ajoutez l'accès <site> … » (messageAccesDossierManquant) pour un site de la
 * mission ? Rend ce site, ou null. Sert à n'écrire ce message qu'une fois dans le dossier.
 */
export function siteSansAcces(resume: string | null | undefined, noms: { plateformes: readonly string[]; mutuelles: readonly string[] }): string | null {
  const r = resume ?? "";
  if (!r) return null;
  return [...noms.plateformes, ...noms.mutuelles].find((n) => n.trim() && r.includes(messageAccesDossierManquant(n.trim())))?.trim() ?? null;
}

/**
 * Au plus ce nombre de questions sur le site refusées par mission (le magasin a l'accès). À la suivante, Miya ouvre
 * elle-même l'accès (ouvrir_site d'office) ; si elle repose encore la question, la mission s'arrête proprement
 * (messageSiteSansReussite) : jamais de pause pour demander le site à l'opticien.
 */
export const MAX_REFUS_QUESTION_SITE = 2;

/** Ce que l'opticien lit quand Miya, sur le site du dossier qu'elle a ouvert elle-même, n'arrive pas à faire l'opération. */
export const messageSiteSansReussite = (site: string, acces: string) =>
  `Miya a ouvert elle-même votre accès « ${acces} » (le site de ${site}), mais n'a pas réussi à y faire l'opération. Elle s'est ` +
  "arrêtée au lieu de vous demander sur quel site aller. Relancez la mission depuis la page Missions.";

/** La règle des instructions du robot (magasin et créatrice). */
export const CONSIGNE_SITE_SANS_QUESTION =
  "- Le site où se fait une opération chez la plateforme ou la mutuelle ne se demande jamais à l'opticien : c'est la " +
  "plateforme du dossier ; sans plateforme nommée, la plateforme de tiers payant écrite sur la carte du client si le magasin a son accès " +
  "(sauf si le magasin a répondu que la mutuelle passe par son site, en direct), sinon la mutuelle du dossier (dans les sites de cette " +
  "mission, ou marquée « (dossier) » parmi les autres sites du magasin), à ouvrir toi-même avec ouvrir_site sous le nom de son accès. " +
  "Si le magasin n'a aucun accès à ce nom, termine la mission (terminer_mission, succes = false) en disant d'ajouter cet accès dans " +
  "« Sites & accès ». Cette règle ne vaut ni pour une commande chez un verrier ou un fournisseur, ni pour une information du dossier " +
  "(numéro, carte, ordonnance), ni pour un problème de connexion (mot de passe, compte bloqué, code).";
