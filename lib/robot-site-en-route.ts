// Un site du magasin ouvert en route par ouvrir_site (22/12 : « il faut qu'il soit autonome au maximum, je ne peux pas
// passer ma vie à lui donner des autorisations »). Miya l'ouvre tout de suite, sans rien demander à l'opticien ; au même
// moment le site rejoint la mission (missions.autres_acces_ids) et ce que Miya sait de lui arrive avec, comme au départ.
// Les garde-fous restent ceux d'un site présent dès le départ : règle du portail (lib/facturation-portail.ts),
// « Je valide ? » sur un site pas encore appris (lib/robot-confirmation.ts), réglages du magasin (lib/robot-garde.ts),
// messagerie fermée seulement pour une facturation dont l'envoi de la facture n'est pas permis.
// Fonctions pures : aucune lecture de base ici (utilisées par worker/robot.ts et le banc du robot).
import type { DocumentationMission } from "./catalogue-mission";
import { decisionSiteAApprendre, siteAApprendreSous, type Confirmation, type SiteAApprendre } from "./robot-confirmation";
import { estBoutonFacturationPortail, surSiteDeLaPlateforme, type ReglePortail } from "./facturation-portail";

type SiteMin = { id: string; nom: string; type?: string | null; url?: string | null; owner_id?: string | null; indisponible?: boolean };

// ---------------------------------------------------------------------------
// Quel site, et peut-il être ouvert ?
// ---------------------------------------------------------------------------
/**
 * Le site demandé par son nom : d'abord le nom exact, puis un nom qui contient l'autre ; un site de la mission avant un
 * autre site du magasin, et un accès utilisable avant un accès « Je ne l'utilise pas » du même nom.
 */
export function trouverSite<T extends SiteMin>(nom: string, mission: readonly T[], magasin: readonly T[]): T | null {
  const n = nom.trim().toLowerCase();
  if (!n) return null;
  const candidats = [...mission, ...magasin.filter((x) => !mission.some((s) => s.id === x.id))];
  const meilleur = (l: T[]) => l.find((s) => !s.indisponible) ?? l[0] ?? null;
  return meilleur(candidats.filter((s) => s.nom.toLowerCase() === n))
    ?? meilleur(candidats.filter((s) => s.nom.toLowerCase().includes(n) || n.includes(s.nom.toLowerCase())));
}

/**
 * La messagerie du magasin peut-elle être ouverte (et listée) dans cette mission ? Oui, comme avant ce lot, sauf pour
 * une mission de facturation dont l'envoi de la facture n'est pas permis : là seulement, elle reste fermée. Hors
 * facturation, Miya y lit un code de connexion, une ordonnance ou un accord reçus par e-mail ; tout envoi reste jugé
 * par les réglages du magasin (deciderGeste, lib/robot-garde.ts).
 */
export const messagerieOuvrable = (o: { facturation: boolean; envoiFacture: boolean }) => !o.facturation || o.envoiFacture;

export type DecisionOuverture = { action: "ouvrir"; ajout: boolean } | { action: "refuser"; message: string };

/**
 * Ouvrir ce site ? Un site de la mission : oui. Un autre site du magasin : oui, tout de suite, sans demander (« ajout » :
 * il rejoint la mission). Jamais l'accès d'un autre magasin, ni un accès « Je ne l'utilise pas », ni la messagerie du
 * magasin quand « messagerie » est faux (messagerieOuvrable : facturation dont l'envoi de la facture n'est pas permis).
 */
export function decisionOuvrirSite(o: { cible: SiteMin; mission: readonly { id: string }[]; ownerId: string; messagerie: boolean }): DecisionOuverture {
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
export function sitesOuvrables<T extends SiteMin>(mission: readonly T[], magasin: readonly T[], o: { ownerId: string; messagerie: boolean }): string[] {
  const tous = [...mission, ...magasin.filter((x) => !mission.some((s) => s.id === x.id))];
  const noms = tous.filter((s) => decisionOuvrirSite({ cible: s, mission, ownerId: o.ownerId, messagerie: o.messagerie }).action === "ouvrir").map((s) => s.nom);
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

/**
 * Un site de plateforme ou de mutuelle ouvert en route dont Miya ne connaît aucune procédure est un site pas encore
 * appris, comme le site l'aurait déclaré au départ : le clic qui envoie y attend « Je valide ? ». Déjà couvert par un
 * site pas encore appris de la mission (même nom ou même adresse) : rien de plus.
 */
export function siteAApprendreEnRoute(o: { cible: Pick<SiteMin, "nom" | "url" | "type">; connus: readonly SiteAApprendre[]; procedures: number }): SiteAApprendre | null {
  if (o.procedures > 0 || !GENRES_A_APPRENDRE.has(o.cible.type ?? "")) return null;
  if (siteAApprendreSous(o.connus, o.cible, o.cible.url)) return null;
  const nom = o.cible.nom.trim();
  return nom ? { plateforme: nom, noms: [nom] } : null;
}

/** Ce que Miya lit pour un site ajouté en route qui n'a aucune étape apprise. */
export const consigneSiteAApprendreEnRoute = (nom: string) =>
  `Sur « ${nom} », aucune étape apprise : lis chaque page et avance prudemment, sans t'arrêter pour cela. Avant le clic qui ` +
  "envoie, valide, signe ou facture sur ce site : appelle demander_confirmation en disant, en une ou deux lignes, ce qui va " +
  "être envoyé, puis attends la réponse. Sans réponse, tu n'envoies jamais seule.";

export type DecisionDuSite = { action: "refuser_portail"; regle: ReglePortail } | { action: "confirmer"; site: SiteAApprendre } | { action: "continuer"; confirme: boolean };

/**
 * Les deux premiers garde-fous du clic, dans l'ordre du robot (garde, worker/robot.ts), pour le site où il se trouve,
 * qu'il soit là dès le départ ou ouvert en route : 1. plateforme facturée par l'opticien → aucun clic de facturation sur
 * son portail ; 2. site pas encore appris → « Je valide ? » avant le clic qui envoie. Ensuite viennent les réglages du
 * magasin (deciderGeste, lib/robot-garde.ts).
 */
export function gardeDuSite(o: {
  reglePortail: ReglePortail | null; sitesAApprendre: readonly SiteAApprendre[];
  site: { nom?: string | null; url?: string | null; type?: string | null }; pageUrl: string | null | undefined;
  cible: { libelle: string; ecran?: string | null; connexion?: boolean }; apresMotDePasse?: boolean; confirmation: Confirmation | null;
}): DecisionDuSite {
  if (o.reglePortail && surSiteDeLaPlateforme(o.site, o.pageUrl, o.reglePortail) && estBoutonFacturationPortail(o.cible.libelle, o.cible.ecran)) {
    return { action: "refuser_portail", regle: o.reglePortail };
  }
  return decisionSiteAApprendre({ sites: o.sitesAApprendre, site: o.site, pageUrl: o.pageUrl, cible: o.cible, apresMotDePasse: o.apresMotDePasse, confirmation: o.confirmation });
}
