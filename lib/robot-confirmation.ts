// Site pas encore appris et « Je valide ? » (22/12 : la version SP Santé de « Envoyer la facture à la mutuelle » n'avait
// pas d'étapes ; Miya disait ne pas pouvoir y aller, alors que l'accès SP Santé était enregistré).
// 1. La mission d'un dossier dont la plateforme (ou la mutuelle en direct) n'a aucune version utilisable porte en tête
//    « Sur <plateforme>, aucune étape apprise : suivez sa fiche », avec les réponses utiles de sa fiche, et la règle
//    dans missions.donnees.sites_a_apprendre.
// 2. Sur ce site, le clic qui envoie, valide, signe ou facture est refusé par le robot lui-même tant que l'opticien n'a
//    pas répondu « Valider » à « Je valide ? » (outil demander_confirmation, réponse gardée dans missions.donnees.confirmation).
// Fonctions pures : aucune lecture de base ici. Utilisées par le site, par le robot et par le banc du robot.
import { ENTETE_REPRISE } from "./reprise-mission";
import { memePlateforme, surSiteDeLaPlateforme } from "./facturation-portail";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const plat = (s: string) => sansAccent(s).replace(/[^a-z0-9]/g, "");

// ---------------------------------------------------------------------------
// Le site pas encore appris d'une mission
// ---------------------------------------------------------------------------
/** Gardé dans missions.donnees.sites_a_apprendre (un par site). Des noms et des identifiants de fiche : jamais un secret. */
export type SiteAApprendre = {
  /** Nom de la plateforme ou de la mutuelle, tel que le dossier ou la version le donnent. */
  plateforme: string;
  /** Tous les noms qui la reconnaissent (dossier, version, accès du magasin). */
  noms: string[];
  /** L'action dont la version manque (« Envoyer la facture à la mutuelle »), et sa version vide si elle existe. */
  action_id?: string | null;
  action?: string | null;
  version_id?: string | null;
  /** Fiche de la norme de la version (« p:<id> », « m:<id> »), quand elle est connue. */
  fiche?: string | null;
};

const DEBUT = "CONSIGNE PRIORITAIRE — site pas encore appris";
const FIN = "FIN DE LA CONSIGNE DU SITE PAS ENCORE APPRIS.";

/** Les clés d'une fiche qui ne partent jamais dans les instructions (secrets, ou règle déjà écrite par un autre bloc). */
const CLES_ECARTEES = /identifiant|login|mot.?de.?passe|password|secret|token|code|cle.?api|api.?key|facturation_portail/i;

/**
 * Les réponses utiles de la fiche d'un site (chemin, données à saisir, pièces, signature…), d'après les réponses mises à
 * plat du magasin et de la norme (reponsesDesFiches : « plateforme-<nom>.<clé> »). Libellé du champ de la norme quand il
 * est connu. Jamais un secret ; au plus 15 lignes de 300 caractères.
 */
export function lignesDeLaFiche(nom: string, reponses: Readonly<Record<string, string>>, libelles: Readonly<Record<string, string>> = {}): string[] {
  const lignes: string[] = [];
  for (const [k, v] of Object.entries(reponses)) {
    if (!k.startsWith("plateforme-")) continue;
    const point = k.indexOf(".", "plateforme-".length);
    if (point < 0) continue;
    const sujet = k.slice("plateforme-".length, point), cle = k.slice(point + 1);
    if (!cle || CLES_ECARTEES.test(cle)) continue;
    if (plat(sujet) !== plat(nom) && !memePlateforme(sujet, nom)) continue;
    const valeur = texte(v).replace(/\s+/g, " ");
    if (!valeur) continue;
    const libelle = texte(libelles[cle]) || cle.replace(/_/g, " ");
    lignes.push(`- ${libelle.charAt(0).toUpperCase()}${libelle.slice(1)} : ${valeur.slice(0, 300)}`);
    if (lignes.length >= 15) break;
  }
  return lignes;
}

/** Le bloc écrit en tête des instructions pour les sites pas encore appris d'une mission. */
export function consigneSitesAApprendre(sites: readonly SiteAApprendre[], fiches: Readonly<Record<string, string[]>> = {}): string {
  const noms = [...new Set(sites.map((s) => s.plateforme))];
  const liste = noms.map((n) => `« ${n} »`).join(", ");
  const parties: string[] = [`${DEBUT} ${liste} (règle de Miya : elle passe avant les étapes de la procédure ci-dessous).`];
  for (const nom of noms) {
    const actions = [...new Set(sites.filter((s) => s.plateforme === nom).map((s) => texte(s.action)).filter(Boolean))];
    parties.push(`Sur ${nom}, aucune étape apprise : suivez sa fiche${actions.length ? ` (pour ${actions.map((a) => `« ${a} »`).join(", ")})` : ""}.`);
    const lignes = fiches[nom] ?? [];
    parties.push(lignes.length ? `Ce que dit la fiche de ${nom} :\n${lignes.join("\n")}` : `La fiche de ${nom} ne dit rien de plus : suis la procédure ci-dessous et ce que tu lis à l'écran.`);
  }
  parties.push(
    `L'accès à ${liste} est dans les sites de cette mission : ne t'arrête pas parce qu'aucune étape n'est écrite pour ce site. ` +
      "Ouvre-le avec ouvrir_site, lis chaque page et avance prudemment.",
    `Avant le clic qui envoie, valide, signe ou facture sur ${liste} : appelle demander_confirmation en disant, en une ou deux lignes, ` +
      "ce qui va être envoyé, puis attends la réponse. « Valider » : fais ce clic une seule fois, puis continue. « Ne pas valider » : " +
      "n'envoie rien. Sans réponse, tu n'envoies jamais seule. Si l'outil demander_confirmation n'existe pas, appelle " +
      "demander_prise_en_main avec ce qui va être envoyé et laisse l'opticien faire ce dernier clic ; s'il te rend la main sans " +
      "l'avoir fait (ou si le délai passe), ne clique pas : appelle besoin_humain.",
    FIN,
  );
  return parties.join("\n");
}

/**
 * Les instructions avec le bloc des sites pas encore appris (en tête, ou juste après le bloc de reprise), ou sans lui
 * quand la liste est vide. Rejouable : l'ancien bloc est toujours retiré avant d'écrire le nouveau.
 */
export function instructionsAvecSitesAApprendre(instructions: string | null | undefined, sites: readonly SiteAApprendre[], fiches: Readonly<Record<string, string[]>> = {}): string {
  let t = instructions ?? "";
  const debut = t.indexOf(DEBUT);
  if (debut >= 0) {
    const fin = t.indexOf(FIN, debut);
    if (fin >= 0) t = t.slice(0, debut) + t.slice(fin + FIN.length).replace(/^\n+/, "");
  }
  if (!sites.length) return t;
  const bloc = `${consigneSitesAApprendre(sites, fiches)}\n\n`;
  if (t.startsWith(ENTETE_REPRISE)) {
    const i = t.indexOf("\n\n");
    if (i >= 0) return `${t.slice(0, i + 2)}${bloc}${t.slice(i + 2)}`;
    return `${t}\n\n${bloc.trimEnd()}`;
  }
  return bloc + t;
}

/**
 * Les phrases « la version X n'est pas suivie, car cette version n'a pas encore d'étapes » des sites que la mission
 * suit par leur fiche : retirées, sinon le robot s'arrête « faute d'étapes » alors que l'accès est là.
 */
export function methodesSansSitesAApprendre(methodes: readonly string[] | undefined, sites: readonly SiteAApprendre[]): string[] | undefined {
  if (!methodes || !sites.length) return methodes ? [...methodes] : methodes;
  return methodes.filter((l) => !(/pas encore d'étapes/.test(l)
    && sites.some((s) => s.noms.some((n) => l.includes(`la version ${n} n'est pas suivie`)) || l.includes(`la version ${s.plateforme} n'est pas suivie`))));
}

/** Les sites pas encore appris d'une mission : missions.donnees.sites_a_apprendre, sinon lus dans le bloc des instructions. */
export function sitesAApprendreDe(donnees: unknown, instructions?: string | null): SiteAApprendre[] {
  const brut = objet(donnees).sites_a_apprendre;
  const lus = (Array.isArray(brut) ? brut : []).flatMap((x) => {
    const o = objet(x);
    const plateforme = texte(o.plateforme);
    if (!plateforme) return [];
    const noms = (Array.isArray(o.noms) ? o.noms.map(texte).filter(Boolean) : []);
    return [{
      plateforme, noms: noms.length ? noms : [plateforme],
      action_id: texte(o.action_id) || null, action: texte(o.action) || null, version_id: texte(o.version_id) || null, fiche: texte(o.fiche) || null,
    }];
  });
  if (lus.length) return lus;
  const ligne = new RegExp(`${DEBUT} ([^\\n]+?) \\(règle de Miya`).exec(instructions ?? "")?.[1] ?? "";
  return [...ligne.matchAll(/« ([^»\n]{2,80}) »/g)].map((m) => ({ plateforme: m[1].trim(), noms: [m[1].trim()] }));
}

/** Le site pas encore appris sur lequel le robot se trouve (adresse de la page, nom ou adresse de l'accès), ou null. */
export function siteAApprendreSous(sites: readonly SiteAApprendre[], site: { nom?: string | null; url?: string | null; type?: string | null }, pageUrl: string | null | undefined): SiteAApprendre | null {
  return sites.find((s) => surSiteDeLaPlateforme(site, pageUrl, { par: "opticien", plateforme: s.plateforme, noms: s.noms })) ?? null;
}

// ---------------------------------------------------------------------------
// Le clic qui envoie, valide, signe ou facture
// ---------------------------------------------------------------------------
const VERBES = /\b(envoyer|envoyez|envoi|transmettre|transmettez|transmission|teletransmettre|teletransmission|valider|validez|validation|signer|signez|facturer|facturez|soumettre|soumettez|deposer|deposez|confirmer|confirmez|commander|commandez|payer|regler|finaliser|finalisez|generer|generez|adresser|adressez)\b/;
// « Demander la prise en charge », « Faire la demande », « Lancer la facturation » : l'opération est nommée
const OPERATION_NOMMEE = /\b(demander|demandez) (la|une|l) (prise en charge|pec|facture|facturation|derogation|accord|teletransmission)\b|\b(faire|faites) (la|ma|cette) demande\b|\b(lancer|lancez) (la|l|le) (facturation|teletransmission|envoi|demande|paiement)\b/;
const NOMS_ENVOI = /\b(facture|factures|demande|signature|dossier|envoi|paiement)\b/;
const ENREGISTRER = /\b(enregistrer|enregistrez|emettre|emettez|cloturer|terminer)\b/;
// Valider une recherche, des critères, une connexion : rien ne part
const SANS_ENVOI = /\b(recherch\w*|criteres?|filtres?|connexion|connecter|identifi\w*|mot de passe|cookies?)\b/;
// Confirmation générale : elle n'envoie que si l'écran parle d'envoyer, de valider, de signer ou de facturer
const CONFIRMATION = /^(oui|ok|d accord|je confirme|continuer|poursuivre|confirmer|valider|terminer|accepter|j accepte|accepter et (poursuivre|continuer))$/;
const ECRAN_ENVOI = /(envo|transm|teletransm|valid|sign|factur|soum|depos|definiti|finalis)/;
// Un écran ou un bouton de connexion (« Déconnexion » ne compte pas : pas de limite de mot avant « connexion »)
const CONNEXION = /\b(connexion|connecter|connectez|identification|identifiez|identifier|authentification|login|ouvrir (la |une )?session)\b/;

/**
 * Le bouton envoie-t-il, valide-t-il, signe-t-il ou facture-t-il ? « Envoyer la demande », « Valider », « Signer »,
 * « Facturer », « Finaliser la facture », « Demander la prise en charge », « Enregistrer la facture », ou une
 * confirmation (« Oui », « OK », « Terminer ») sur un écran qui parle d'envoyer ou de transmettre.
 * Chercher, consulter, ouvrir un menu (« Factures »), se connecter ou valider une recherche reste permis.
 */
export function estClicDEnvoi(libelle: string | null | undefined, ecran?: string | null): boolean {
  const l = sansAccent(texte(libelle)).replace(/[’'`]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  if (!l) return false;
  // « S'identifier et signer » : la connexion n'excuse pas l'envoi nommé dans le même bouton
  if (SANS_ENVOI.test(l) && !(CONNEXION.test(l) && OBJET_ENVOI.test(l))) return false;
  if (CONFIRMATION.test(l)) {
    if (l === "confirmer" || l === "valider") return true;
    return ECRAN_ENVOI.test(sansAccent(texte(ecran)));
  }
  if (VERBES.test(l) || OPERATION_NOMMEE.test(l)) return true;
  return ENREGISTRER.test(l) && NOMS_ENVOI.test(l);
}

// Ce que le bouton envoie, quand il le nomme (« Valider et envoyer la facture »)
const OBJET_ENVOI = /\b(envo\w*|transm\w*|teletransm\w*|factur\w*|sign\w*|soum\w*|depos\w*|demande|paiement|commande)\b/;
// Un écran qui parle d'envoyer, de signer, de facturer ou de payer (« … vous identifier pour signer la facture »)
const ECRAN_OBJET_ENVOI = /\b(sign|factur|transm|teletransm|envo|soum|depos|valid|paiement|payer)/;

/**
 * Un clic de connexion : un champ mot de passe est visible (ou vient d'être rempli) ET le bouton ou l'écran parle de se
 * connecter. Un bouton qui nomme un envoi (« Valider et envoyer la facture » sous « Mot de passe de signature ») n'en
 * est jamais un. Un bouton général (« Valider », « OK ») non plus quand l'écran parle aussi d'envoyer, de signer ou de
 * facturer (« Veuillez vous identifier pour signer la facture ») : dans le doute, « Je valide ? » d'abord.
 */
export function estClicDeConnexion(libelle: string | null | undefined, ecran?: string | null): boolean {
  const t = (s: string | null | undefined) => sansAccent(texte(s)).replace(/[’'`]/g, " ").replace(/\s+/g, " ");
  const l = t(libelle);
  // « Se connecter » : connexion ; « S'identifier et signer » nomme aussi un envoi : pas une simple connexion
  if (CONNEXION.test(l)) return !OBJET_ENVOI.test(l);
  const e = t(ecran);
  return (CONNEXION.test(e) || /\b(identifiant|mot de passe oublie)\b/.test(e)) && !OBJET_ENVOI.test(l) && !ECRAN_OBJET_ENVOI.test(e);
}

// ---------------------------------------------------------------------------
// « Je valide ? » : la réponse de l'opticien, gardée dans missions.donnees.confirmation
// ---------------------------------------------------------------------------
export type EtatConfirmation = "attente" | "validee" | "refusee" | "utilisee";
export type Confirmation = {
  etat: EtatConfirmation;
  /** Ce qui va être envoyé, en une ou deux lignes (écrit par Miya). */
  envoi: string;
  site: string;
  demandee_le: string;
  repondu_le?: string;
  commentaire?: string;
  utilisee_le?: string;
  /** « Valider » lu au démarrage d'une exécution du robot : il ne vaut que pour cette exécution. */
  prise_le?: string;
};
const ETATS: EtatConfirmation[] = ["attente", "validee", "refusee", "utilisee"];

/** La demande « Je valide ? » d'une mission, ou null. */
export function confirmationDe(donnees: unknown): Confirmation | null {
  const c = objet(objet(donnees).confirmation);
  const etat = c.etat as EtatConfirmation;
  if (!ETATS.includes(etat) || !texte(c.demandee_le)) return null;
  return {
    etat, envoi: texte(c.envoi), site: texte(c.site), demandee_le: texte(c.demandee_le),
    ...(texte(c.repondu_le) ? { repondu_le: texte(c.repondu_le) } : {}),
    ...(texte(c.commentaire) ? { commentaire: texte(c.commentaire) } : {}),
    ...(texte(c.utilisee_le) ? { utilisee_le: texte(c.utilisee_le) } : {}),
    ...(texte(c.prise_le) ? { prise_le: texte(c.prise_le) } : {}),
  };
}

/** Une nouvelle demande « Je valide ? » (elle remplace la précédente). */
export function nouvelleConfirmation(envoi: string, site: string, le: string): Confirmation {
  const t = texte(envoi).replace(/\s+/g, " ").slice(0, 300) || "Envoi sur le site";
  // Un point final : la phrase suivante (« Rien n'est parti. ») ne se colle pas au texte de Miya
  return { etat: "attente", envoi: /[.!?…»)]$/.test(t) ? t : `${t}.`, site: texte(site).slice(0, 120), demandee_le: le };
}

/**
 * missions.donnees avec la réponse de l'opticien (« Valider » ou « Ne pas valider », commentaire facultatif), en gardant
 * tout le reste. Seule une demande en attente reçoit une réponse : une réponse déjà donnée ne change jamais.
 */
export function donneesAvecReponse(donnees: unknown, valide: boolean, commentaire: string | null | undefined, le: string): { donnees: Record<string, unknown>; confirmation: Confirmation } | { erreur: string } {
  const c = confirmationDe(donnees);
  if (!c) return { erreur: "Miya ne vous demande rien à valider sur cette mission." };
  if (c.etat !== "attente") return { erreur: "Vous avez déjà répondu à cette demande." };
  const mot = texte(commentaire).replace(/\s+/g, " ").slice(0, 500);
  const confirmation: Confirmation = { ...c, etat: valide ? "validee" : "refusee", repondu_le: le, ...(mot ? { commentaire: mot } : {}) };
  return { donnees: { ...objet(donnees), confirmation }, confirmation };
}

/**
 * Une réponse à « Je valide ? » a-t-elle encore un sens ? Seulement pendant que la mission attend, travaille ou a
 * besoin de l'opticien. Arrêtée, finie ou en échec : plus de question affichée, et « Valider » ne la relance jamais.
 */
export const reponsePossible = (statut: string | null | undefined) =>
  ["en_attente", "en_cours", "prise_en_main", "besoin_humain"].includes(String(statut ?? ""));

/** La validation a servi au clic : elle ne vaut plus pour un autre envoi. */
export const confirmationUtilisee = (c: Confirmation, le: string): Confirmation => ({ ...c, etat: "utilisee", utilisee_le: le });

/**
 * Au démarrage d'une exécution du robot : un « Valider » ne vaut que pour UNE exécution. Pas encore pris : il est pris
 * par celle-ci (prise_le, à écrire en base avant d'agir). Déjà pris par une exécution précédente qui ne l'a pas utilisé
 * (échec, plantage) : il ne vaut plus, Miya redemandera « Je valide ? ».
 */
export function confirmationAuDemarrage(c: Confirmation | null, le: string): { confirmation: Confirmation | null; change: boolean } {
  if (!c || c.etat !== "validee") return { confirmation: c, change: false };
  if (c.prise_le) return { confirmation: confirmationUtilisee(c, le), change: true };
  return { confirmation: { ...c, prise_le: le }, change: true };
}

/** En fin d'exécution (hors attente de la réponse) : un « Valider » resté inutilisé ne vaut plus pour la suivante. */
export const confirmationEnFin = (c: Confirmation | null, le: string): Confirmation | null =>
  c && c.etat === "validee" ? confirmationUtilisee(c, le) : c;

/**
 * Le garde-fou, pour un clic ou une touche Entrée : sur un site pas encore appris, un clic qui envoie, valide, signe
 * ou facture n'est permis qu'après « Valider ». « confirme » : ce clic utilise la validation (à marquer utilisée).
 * - aFormer : tâche « à former » lancée par la créatrice (donnees.a_former) : la règle vaut sur TOUS les sites ;
 * - engage : le garde-fou du magasin (gesteEngageant) reconnaît sûrement un envoi (« Finaliser la facture »…) ;
 * - un clic de connexion (mot de passe visible ou tout juste saisi, ET bouton ou écran de connexion) reste permis.
 */
export function decisionSiteAApprendre(o: {
  sites: readonly SiteAApprendre[]; site: { nom?: string | null; url?: string | null; type?: string | null }; pageUrl: string | null | undefined;
  cible: { libelle: string; ecran?: string | null; connexion?: boolean }; apresMotDePasse?: boolean; confirmation: Confirmation | null;
  aFormer?: boolean; engage?: boolean;
}): { action: "continuer"; confirme: boolean } | { action: "confirmer"; site: SiteAApprendre } {
  const continuer = { action: "continuer", confirme: false } as const;
  if (!o.sites.length && !o.aFormer) return continuer;
  if ((o.cible.connexion || o.apresMotDePasse) && estClicDeConnexion(o.cible.libelle, o.cible.ecran)) return continuer;
  if (!estClicDEnvoi(o.cible.libelle, o.cible.ecran) && !o.engage) return continuer;
  const nom = texte(o.site.nom) || "ce site";
  const site = siteAApprendreSous(o.sites, o.site, o.pageUrl) ?? (o.aFormer ? { plateforme: nom, noms: [nom] } : null);
  if (!site) return continuer;
  if (o.confirmation?.etat === "validee") return { action: "continuer", confirme: true };
  return { action: "confirmer", site };
}

/** Ce que le robot répond à l'IA quand il refuse le clic faute de « Valider ». */
export function messageConfirmerDabord(s: SiteAApprendre, libelle: string, aFormer = false): string {
  return `Geste refusé : « ${texte(libelle).slice(0, 60)} » sur ${s.plateforme}, ${aFormer ? "tâche en apprentissage" : "site pas encore appris"}. Appelle d'abord demander_confirmation ` +
    "en disant en une ou deux lignes ce qui va être envoyé, puis attends la réponse de l'opticien. Ne cherche aucun autre chemin " +
    "(autre bouton, touche Entrée) pour envoyer.";
}
/** Ce que l'opticien lit dans le journal quand le clic attend son « Valider ». */
export const journalConfirmerDabord = (s: SiteAApprendre, libelle: string) =>
  `« ${texte(libelle).slice(0, 60)} » non cliqué : sur ${s.plateforme}, Miya vous demande d'abord « Je valide ? ».`;
/** Journal de la mission quand Miya pose la question. */
export const journalDemande = (c: Confirmation) => `Je valide ? ${c.envoi}`;
/** La phrase écrite dans la conversation du dossier. */
export const noteDemande = (c: Confirmation, titre: string) =>
  `Miya vous demande « Je valide ? » pour « ${titre} »${c.site ? ` (${c.site})` : ""} : ${c.envoi} ` +
  "Répondez « Valider » ou « Ne pas valider » dans l'écran de Miya. Sans votre réponse, rien ne part.";
/** Pourquoi la mission s'est arrêtée après « Ne pas valider ». */
export const raisonNonValidee = (c: Confirmation) =>
  `Vous n'avez pas validé l'envoi : rien n'est parti, Miya s'est arrêtée.${c.commentaire ? ` Votre commentaire : « ${c.commentaire} ».` : ""}`;
/** Pourquoi la mission attend, quand l'opticien n'a pas encore répondu (le robot passe aux autres dossiers). */
export const raisonAttenteConfirmation = (c: Confirmation) =>
  `Miya attend votre réponse à « Je valide ? » : ${c.envoi} Rien n'est parti. Répondez « Valider » ou « Ne pas valider » dans la page de la mission.`;
/** Ce que le robot dit à l'IA après la réponse. */
export function messageReponsePourIA(c: Confirmation): string {
  const mot = c.commentaire ? ` Son commentaire : « ${c.commentaire} ».` : "";
  return c.etat === "validee"
    ? `L'opticien a validé.${mot} Vérifie d'abord à l'écran que rien n'a changé, puis fais ce clic une seule fois et continue la mission.`
    : `L'opticien n'a pas validé.${mot} N'envoie rien. La mission s'arrête ici : n'agis plus.`;
}
