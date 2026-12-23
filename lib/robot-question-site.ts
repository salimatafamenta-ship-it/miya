// « Sur quel site dois-je aller ? » (23/12, l'opticienne : « quand c'est une mutuelle en direct, Miya me demande à
// chaque fois, met la mission en pause et me demande sur quel site elle doit aller ; je veux le même fonctionnement que
// pour une plateforme »). Le site où se fait une opération chez la plateforme ou la mutuelle ne se demande jamais à
// l'opticien :
// - le magasin a l'accès (nom ou adresse, comme lib/sites-dossier.ts) : la question est refusée et Miya reçoit le nom de
//   l'accès à ouvrir avec ouvrir_site ; elle continue seule ;
// - le magasin n'a AUCUN accès à ce nom : pas de question ni de pause répétée ; la mission s'arrête proprement avec
//   « Ajoutez l'accès … dans Sites & accès » (messageAccesDossierManquant), écrit une seule fois dans le dossier.
// Une autre question (information du client, document) n'est jamais retenue ici.
// Fonctions pures : aucune lecture de base ici (utilisées par worker/robot.ts et testées dans tests/robot-question-site.test.ts).
import { accesDeLaFiche, siteNomme, type AccesConnu } from "./versions-action";
import { messageAccesDossierManquant, mutuelleParPlateforme } from "./sites-dossier";

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, " ");

// « Quel site / portail / quelle plateforme », « sur quel site », « l'adresse du site », « où dois-je aller / faire la
// demande », « je n'ai accès qu'à MyEasy ». Jamais « quelle est l'adresse du client » ni « où saisir ce champ ».
const MOTS_SITE = "(site|sites|portail|portails|plateforme|plateformes|espace|extranet|url|acces)";
const QUESTION_SITE = new RegExp([
  `\\b(quel|quelle|quels|quelles)\\s+(est\\s+(le|la|l)\\s+|sont\\s+les\\s+)?${MOTS_SITE}\\b`,
  `\\bsur\\s+(quel|quelle|quels|quelles)\\s+${MOTS_SITE}\\b`,
  "\\b(adresse|url|lien)\\s+(du|de\\s+la|de\\s+l|de)\\s+(site|portail|plateforme|espace|extranet|mutuelle)\\b",
  "\\bou\\s+(dois[- ]je|faut[- ]il|je\\s+dois|est[- ]ce\\s+que\\s+je\\s+dois)\\s+(aller|envoyer|deposer|facturer|transmettre|me\\s+connecter|faire\\s+(la|cette)\\s+(demande|prise\\s+en\\s+charge|facturation|facture))\\b",
  "\\bacces\\s+(qu|que)\\s+a\\b",
].join("|"));
// « je n'ai pas (d') accès à … », « aucun accès pour … » : seulement s'il s'agit d'un site (mot « site », « portail »…,
// ou nom de la plateforme ou de la mutuelle du dossier), jamais d'un document
const PAS_ACCES = /\b(pas|aucun|plus|sans)\s+(d\s+|de\s+l\s+)?acces\b/;
const MOT_SITE = /\b(site|portail|plateforme|espace|extranet|mutuelle|tiers payant)\b/;

const plat = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, "");

/**
 * La question (ou la raison d'un arrêt) porte-t-elle sur le site où aller ou sur un accès qui manque ? « noms » : les
 * plateformes et mutuelles du dossier, qui comptent comme des noms de site.
 */
export function questionDuSite(texte: string | null | undefined, noms: readonly string[] = []): boolean {
  const t = sansAccent(texte ?? "");
  if (!t.trim()) return false;
  if (QUESTION_SITE.test(t)) return true;
  if (!PAS_ACCES.test(t)) return false;
  const tPlat = plat(t);
  return MOT_SITE.test(t) || noms.some((n) => plat(n).length > 2 && tPlat.includes(plat(n)));
}

export type ReponseSite =
  /** Le magasin a l'accès : la question est refusée, Miya l'ouvre elle-même. */
  | { action: "ouvrir"; site: string; acces: string; message: string }
  /** Aucun accès à ce nom : la mission s'arrête proprement, « Ajoutez l'accès … » (une seule fois dans le dossier). */
  | { action: "arreter"; site: string; message: string };

/**
 * Que faire d'une question sur le site ? Les sites visés : la plateforme nommée, sinon la mutuelle (sauf si le magasin a
 * répondu qu'elle passe par une plateforme). Le premier dont le magasin a un accès utilisable (hors logiciel et
 * messagerie) : « ouvrir ». Aucun accès à aucun des sites visés : « arreter » sur le premier. Un accès « Je ne l'utilise
 * pas », une question qui n'est pas sur le site, ou rien de nommé : null (la question suit son chemin habituel).
 */
export function reponseQuestionSite(o: {
  texte: string | null | undefined;
  noms: { plateformes: readonly string[]; mutuelles: readonly string[] };
  /** Les accès du magasin (accesDuMagasinMarques : ceux qu'il dit ne pas utiliser sont indisponibles). */
  acces: readonly AccesConnu[];
  reponses?: Readonly<Record<string, string>>;
}): ReponseSite | null {
  if (!questionDuSite(o.texte, [...o.noms.plateformes, ...o.noms.mutuelles])) return null;
  const plateformes = o.noms.plateformes.filter(siteNomme);
  const visees = plateformes.length ? plateformes : o.noms.mutuelles.filter((m) => siteNomme(m) && !mutuelleParPlateforme(m, o.reponses ?? {}));
  if (!visees.length) return null;
  const sites = o.acces.filter((a) => a.type !== "logiciel" && a.type !== "email");
  let indisponible = false;
  for (const nom of visees) {
    const trouves = accesDeLaFiche(sites, { nom });
    const a = trouves.find((x) => !x.indisponible);
    if (a) {
      return { action: "ouvrir", site: nom.trim(), acces: a.nom, message: `Ne pose pas cette question à l'opticien : le site de ${nom.trim()} est ` +
        `l'accès « ${a.nom} » du magasin (Sites & accès). Ouvre-le avec ouvrir_site (nom : « ${a.nom} »), connecte-toi et fais ` +
        "l'opération toi-même jusqu'au bout." };
    }
    if (trouves.length) indisponible = true;
  }
  if (indisponible) return null;
  const site = visees[0].trim();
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

/** Au plus ce nombre de questions sur le site refusées par mission : au-delà, la question suit son chemin habituel. */
export const MAX_REFUS_QUESTION_SITE = 2;

/** La règle des instructions du robot (magasin et créatrice). */
export const CONSIGNE_SITE_SANS_QUESTION =
  "- Le site où se fait une opération chez la plateforme ou la mutuelle ne se demande jamais à l'opticien : c'est la " +
  "plateforme du dossier, sinon la mutuelle du dossier (dans les sites de cette mission, ou marquée « (dossier) » parmi les " +
  "autres sites du magasin), à ouvrir toi-même avec ouvrir_site sous le nom de son accès. Si le magasin n'a aucun accès à ce nom, termine la mission (terminer_mission, succes = false) " +
  "en disant d'ajouter cet accès dans « Sites & accès ».";
