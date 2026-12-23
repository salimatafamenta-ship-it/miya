/**
 * « Chemin de connexion » (La norme, champ chemin_connexion, règle générale de la créatrice) : comment Miya arrive sur
 * la page de connexion d'un site. Sur certains sites, ouvrir directement l'adresse enregistrée fait apparaître un
 * contrôle « Je ne suis pas un robot » (Korelio, 23/12) ; passer par une recherche Google, puis cliquer sur le résultat
 * officiel, est le chemin d'une personne. Le robot suit ce chemin, sans rien contourner : il ne résout jamais un
 * CAPTCHA, ne masque pas qu'il est automatisé, et passe la main à l'opticien devant un blocage, comme ailleurs.
 *
 * Réponse vide ou « Ouvrir l'adresse enregistrée » : exactement le comportement d'avant (MyEasy, messagerie, verriers…).
 * Les réponses viennent des fiches du catalogue commun (cartes des plateformes et mutuelles, fiches des verriers et des
 * autres sites) ; un magasin ne règle rien. Le logiciel du magasin et la messagerie ne sont jamais concernés.
 */
import { portailSansRobot, surSiteDeLaPlateforme, type ReglePortail } from "./facturation-portail";
import { accesDeLaFiche } from "./versions-action";

export const CLE_CHEMIN_CONNEXION = "chemin_connexion";

/** Les choix du champ, mot pour mot (supabase/migrations/20270123_chemin_connexion.sql). */
export const CHOIX_CHEMIN_CONNEXION = {
  adresse: "Ouvrir l'adresse enregistrée",
  google: "Passer par une recherche Google",
  accueil: "Passer par la page d'accueil du site",
} as const;
export type CheminConnexion = keyof typeof CHOIX_CHEMIN_CONNEXION;

const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ").trim();

/**
 * Le chemin d'une réponse de fiche : le libellé exact d'un choix, sinon une réponse écrite à la main (« par Google »,
 * « page d'accueil »). Vide, illisible ou négatif (« jamais par Google ») : l'adresse enregistrée, comme avant.
 */
export function cheminDeLaReponse(reponse: unknown): CheminConnexion {
  const v = Array.isArray(reponse) ? reponse[0] : reponse;
  if (typeof v !== "string" || !v.trim()) return "adresse";
  const t = sansAccents(v);
  for (const [cle, libelle] of Object.entries(CHOIX_CHEMIN_CONNEXION)) if (t === sansAccents(libelle)) return cle as CheminConnexion;
  if (/\b(ne pas|jamais|sans|pas par|aucune?)\b/.test(t)) return "adresse";
  if (/google/.test(t)) return "google";
  if (/accueil/.test(t)) return "accueil";
  return "adresse";
}

/**
 * Fiche du catalogue commun et son chemin (« p:<id> » plateforme, « m:<id> » mutuelle, « f:<id> » verrier ou autre site).
 * `domaines` : les adresses officielles de l'organisme au catalogue (colonnes url et domaines des plateformes et des
 * mutuelles), dont sa page de connexion unique quand elle est ailleurs (ex. « viamedisb2c.b2clogin.com »).
 */
export type FicheChemin = { cle: string; nom: string; chemin: CheminConnexion; domaines?: readonly string[] };

/** Accès du magasin, tel que le robot le lit (plateforme_id / mutuelle_id seulement quand la colonne lui est lisible). */
export type SiteChemin = {
  id?: string; nom: string; url: string; type?: string | null;
  plateforme_id?: string | null; mutuelle_id?: string | null;
};

const plat = (s: string | null | undefined) => (s ?? "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");

/** Hôte d'une adresse http(s), en minuscules ; vide sinon. */
function hoteDe(url: string | null | undefined): string {
  try {
    const u = new URL(String(url ?? ""));
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.toLowerCase() : "";
  } catch { return ""; }
}

/** Suffixes publics à deux niveaux les plus courants (« co.uk », « gouv.fr », « com.au »…). */
const SECOND_NIVEAU = new Set(["co", "com", "org", "net", "gouv", "gov", "ac", "asso", "edu", "nom", "or", "ne"]);

/**
 * Hébergeurs partagés et services de connexion unique : chaque client y a son propre sous-domaine
 * (« viamedisb2c.b2clogin.com », « exemple.my.site.com »). Le site est alors l'hôte complet, jamais le domaine commun,
 * qui porte aussi les pages de n'importe quel autre client (« piege.b2clogin.com »).
 */
export const HEBERGEURS_PARTAGES: readonly string[] = [
  "b2clogin.com", "onmicrosoft.com", "microsoftonline.com", "sharepoint.com", "okta.com", "oktapreview.com", "auth0.com", "onelogin.com",
  "my.site.com", "force.com", "salesforce-sites.com", "my.salesforce.com",
  "azurewebsites.net", "azurestaticapps.net", "azureedge.net", "azurefd.net", "cloudapp.net", "cloudapp.azure.com", "trafficmanager.net",
  "amazonaws.com", "cloudfront.net", "elasticbeanstalk.com", "awsapps.com",
  "github.io", "gitlab.io", "web.app", "firebaseapp.com", "appspot.com", "herokuapp.com", "netlify.app", "vercel.app", "pages.dev",
  "workers.dev", "onrender.com", "fly.dev", "glitch.me", "ngrok.io", "ngrok-free.app", "blogspot.com", "wordpress.com", "wixsite.com",
  "squarespace.com", "webflow.io", "myshopify.com", "atlassian.net", "zendesk.com", "freshdesk.com", "service-now.com",
];
const surHebergeurPartage = (hote: string) => HEBERGEURS_PARTAGES.some((s) => hote === s || hote.endsWith(`.${s}`));

/**
 * Domaine enregistrable d'une adresse : « www.korelio.com/… » → « korelio.com », « www.exemple.co.uk » → « exemple.co.uk »,
 * « portail.ameli.gouv.fr » → « ameli.gouv.fr ». Chez un hébergeur partagé (« viamedisb2c.b2clogin.com »), l'hôte complet.
 * Adresse IP ou nom local : l'hôte tel quel. Vide si l'adresse n'est pas une adresse web.
 */
export function domaineEnregistrable(url: string | null | undefined): string {
  const h = hoteDe(url);
  if (!h) return "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || !h.includes(".")) return h;
  if (surHebergeurPartage(h)) return h;
  const l = h.split(".");
  const n = l.length >= 3 && l[l.length - 1].length === 2 && SECOND_NIVEAU.has(l[l.length - 2]) ? 3 : 2;
  return l.slice(-n).join(".");
}

/**
 * Un domaine officiel lu au catalogue (« viamedis.net », « viamedisb2c.b2clogin.com », ou une adresse complète) : en
 * minuscules, sans « www. ». Vide s'il est illisible ou trop large pour dire un site : une extension (« fr », « co.uk »,
 * « gouv.fr »), un hébergeur partagé lui-même (« b2clogin.com »), Google.
 */
export function domaineDuCatalogue(d: unknown): string {
  let s = String(d ?? "").trim().toLowerCase();
  if (/^[a-z][a-z0-9+.-]*:\/\//.test(s)) s = hoteDe(s);
  s = s.replace(/^\*?\./, "").replace(/[/?#].*$/, "").replace(/:\d+$/, "").replace(/\.$/, "").replace(/^www\./, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s)) return "";
  const l = s.split(".");
  if (l.length === 2 && l[1].length === 2 && SECOND_NIVEAU.has(l[0])) return "";
  if (HEBERGEURS_PARTAGES.includes(s) || /^google\.[a-z]+(\.[a-z]+)?$/.test(domaineEnregistrable(`https://${s}/`))) return "";
  return s;
}

/** Adresse chez Google (www.google.fr, mail.google.com, google.co.uk…) : celle d'un site « à trouver » ou de la messagerie. */
export const estAdresseGoogle = (url: string | null | undefined): boolean => /^google\.[a-z]+(\.[a-z]+)?$/.test(domaineEnregistrable(url));

/** Recherche Google du nom du site (https://www.google.fr/search?q=<nom>). */
export const adresseRechercheGoogle = (nom: string): string => `https://www.google.fr/search?q=${encodeURIComponent(nom.trim())}`;
/**
 * Origines à laisser ouvrir dans les parcours d'entraînement (qui limitent les pages ouvertes au site travaillé) pour un
 * site réglé par la recherche Google : la recherche elle-même et la page de consentement de Google.
 */
export const ORIGINES_GOOGLE: readonly string[] = ["https://www.google.fr", "https://consent.google.com"];

/** Page d'accueil du site : l'origine de l'adresse enregistrée (« https://www.korelio.com/ »). */
export function adresseAccueil(url: string): string {
  try { return `${new URL(url).origin}/`; } catch { return ""; }
}

/**
 * La fiche d'un accès : d'abord celle à laquelle il est relié (plateforme_id / mutuelle_id), sinon celle qui porte son
 * nom ou son adresse (accesDeLaFiche, comme ailleurs). Plusieurs fiches : le nom identique, puis le nom le plus précis.
 * Jamais pour le logiciel du magasin ni la messagerie.
 */
export function ficheDuSite(site: SiteChemin, fiches: readonly FicheChemin[]): FicheChemin | null {
  if (site.type === "logiciel" || site.type === "email") return null;
  const reliee = fiches.find((f) => (!!site.plateforme_id && f.cle === `p:${site.plateforme_id}`) || (!!site.mutuelle_id && f.cle === `m:${site.mutuelle_id}`));
  if (reliee) return reliee;
  const candidates = fiches.filter((f) => accesDeLaFiche([{ id: site.id ?? "", nom: site.nom, url: site.url }], { nom: f.nom }).length > 0);
  if (!candidates.length) return null;
  const score = (f: FicheChemin) => (plat(f.nom) === plat(site.nom) ? 1000 : 0) + plat(f.nom).length;
  return [...candidates].sort((a, b) => score(b) - score(a))[0];
}

/** Ce que le robot fait pour ouvrir un site réglé autrement que « Ouvrir l'adresse enregistrée ». */
export type PlanChemin = {
  chemin: Exclude<CheminConnexion, "adresse">;
  /** Nom dit dans le journal, la consigne et la recherche (nom de la fiche, sinon de l'accès). */
  nom: string;
  /** Adresse que le robot ouvre, dans un nouvel onglet, à la place de l'adresse enregistrée. */
  adresse: string;
  /**
   * Domaine officiel à cliquer dans la recherche : celui de l'adresse enregistrée (« korelio.com »), sauf si elle est chez
   * un hébergeur partagé et que le catalogue donne le domaine de l'organisme.
   */
  domaine: string;
  /**
   * Tous les domaines où le compte du site peut être saisi : celui de l'adresse enregistrée, puis ceux du catalogue (dont
   * la page de connexion unique, ex. « viamedisb2c.b2clogin.com »). Une page y est si son hôte est l'un d'eux ou se
   * termine par « .<domaine> ».
   */
  domaines: readonly string[];
  /** Consigne donnée à l'IA juste après l'ouverture. */
  consigne: string;
  /** Ligne du journal de la mission. */
  journal: string;
};

const CONSIGNE_BLOCAGE = "Un CAPTCHA (« Je ne suis pas un robot », images à choisir) ou un blocage : ne le résous jamais toi-même, " +
  "demander_prise_en_main pour que l'opticien s'en occupe.";

/**
 * Le plan d'ouverture d'un site : null quand rien ne change (réponse vide ou « Ouvrir l'adresse enregistrée », logiciel
 * du magasin, messagerie, site « à trouver » dont l'adresse est déjà une recherche Google, adresse illisible), et pour
 * le portail qui n'accepte pas les robots (règle « Qui facture sur le portail ») : il reste refusé quel que soit le chemin.
 */
export function planOuverture(site: SiteChemin, fiches: readonly FicheChemin[], reglePortail?: ReglePortail | null): PlanChemin | null {
  const fiche = ficheDuSite(site, fiches);
  if (!fiche || fiche.chemin === "adresse") return null;
  const principal = domaineEnregistrable(site.url);
  if (!principal || estAdresseGoogle(site.url)) return null;
  if (reglePortail && portailSansRobot(reglePortail) && surSiteDeLaPlateforme({ nom: site.nom, url: site.url, type: site.type }, null, reglePortail)) return null;
  const domaines = [...new Set([principal, ...(fiche.domaines ?? []).map(domaineDuCatalogue).filter(Boolean)])];
  const domaine = surHebergeurPartage(principal) ? domaines.find((d) => !surHebergeurPartage(d)) ?? principal : principal;
  const ouSaisir = domaines.join(" ou ");
  const nom = (fiche.nom || site.nom).trim();
  if (fiche.chemin === "google") {
    return {
      chemin: "google", nom, domaine, domaines, adresse: adresseRechercheGoogle(nom),
      consigne: `${nom} : Miya passe par une recherche Google (jamais directement par l'adresse enregistrée) ; la recherche « ${nom} » est ouverte. ` +
        `Clique sur le résultat officiel ${domaine} (jamais une annonce, jamais un autre domaine), puis suis les consignes du site (Où cliquer) ` +
        `jusqu'à la connexion. Le compte du site ne se saisit que sur ${ouSaisir}. ${CONSIGNE_BLOCAGE}`,
      journal: `🔎 ${nom} : passage par une recherche Google`,
    };
  }
  const accueil = adresseAccueil(site.url);
  if (!accueil) return null;
  return {
    chemin: "accueil", nom, domaine, domaines, adresse: accueil,
    consigne: `${nom} : Miya passe par la page d'accueil du site (${principal}), jamais directement par l'adresse enregistrée. ` +
      `Suis les consignes du site (Où cliquer) jusqu'à la connexion. Le compte du site ne se saisit que sur ${ouSaisir}. ${CONSIGNE_BLOCAGE}`,
    journal: `🏠 ${nom} : passage par la page d'accueil du site`,
  };
}

/**
 * Adresse sur le site d'un plan : son hôte est l'un des domaines officiels du plan, ou se termine par « .<domaine> »
 * (« connexion.korelio.com » pour « korelio.com » ; jamais « korelio.com.annonce.example », ni « piege.b2clogin.com »
 * pour « viamedisb2c.b2clogin.com »).
 */
export function surLeSiteDuPlan(url: string | null | undefined, plan: { domaine: string; domaines?: readonly string[] }): boolean {
  const h = hoteDe(url);
  if (!h) return false;
  const officiels = plan.domaines?.length ? plan.domaines : plan.domaine ? [plan.domaine] : [];
  return officiels.some((d) => !!d && (h === d || h.endsWith(`.${d}`)));
}

export const REFUS_SAISIE_HORS_SITE = "Ce n'est pas le site officiel : reviens à la recherche";

/**
 * Avant toute saisie de l'identifiant ou du mot de passe d'un site réglé par la recherche Google (ou la page d'accueil) :
 * la page affichée doit être sur l'un de ses domaines officiels (adresse enregistrée, domaines de l'organisme au
 * catalogue). Sinon le refus dit à l'IA ; rien n'est saisi.
 * Site sans plan (réglage vide) : null, rien ne change.
 */
export function refusSaisie(e: { pageUrl: string | null | undefined; plan: PlanChemin | null | undefined }): string | null {
  if (!e.plan || surLeSiteDuPlan(e.pageUrl, e.plan)) return null;
  const ici = domaineEnregistrable(e.pageUrl) || "une page qui n'est pas un site";
  const autres = (e.plan.domaines ?? []).filter((d) => d !== e.plan!.domaine);
  return `${REFUS_SAISIE_HORS_SITE} : rien n'a été saisi. Cette page est sur ${ici} ; le site officiel de ${e.plan.nom} est ${e.plan.domaine}` +
    `${autres.length ? ` (connexion aussi sur ${autres.join(", ")})` : ""}. ` +
    (e.plan.chemin === "google"
      ? `Reviens à la recherche Google (onglets ou retour arrière) et clique sur le résultat ${e.plan.domaine}, jamais une annonce. `
      : `Reviens sur ${e.plan.domaine}. `) +
    "Si la page de connexion officielle est vraiment sur une autre adresse, demander_prise_en_main.";
}

/**
 * Le texte tapé est-il exactement cet identifiant (texte entier, sans les espaces autour ni les majuscules ; au moins 3
 * caractères) ? Un numéro qui le contient (référence, n° de sécurité sociale, FINESS dans une phrase) n'en est pas un.
 */
export function estIdentifiant(texte: string | null | undefined, identifiant: string | null | undefined): boolean {
  const id = (identifiant ?? "").trim().toLowerCase();
  return id.length >= 3 && (texte ?? "").trim().toLowerCase() === id;
}

/** Hôte d'une adresse pour reconnaître un site du magasin (la messagerie enregistrée « gmail.com » est « mail.google.com »). */
const hoteDuService = (url: string | null | undefined) => {
  const h = hoteDe(url);
  return h === "gmail.com" || h === "www.gmail.com" ? "mail.google.com" : h;
};
const estGoogle = (hote: string) => /^google\.[a-z]+(\.[a-z]+)?$/.test(domaineEnregistrable(`https://${hote}/`));

/**
 * La page est-elle sur l'un des sites connus du magasin (sites de la mission, accès du magasin) ? Même domaine
 * enregistrable (l'hôte complet chez un hébergeur partagé) ; pour un service Google (messagerie), même hôte. Un site
 * « à trouver » (adresse = recherche Google) n'en fait pas une page connue.
 */
export function surUnSiteConnu(pageUrl: string | null | undefined, sites: readonly { url: string }[]): boolean {
  const h = hoteDuService(pageUrl);
  if (!h) return false;
  const d = domaineEnregistrable(`https://${h}/`);
  return sites.some((s) => {
    const hs = hoteDuService(s.url);
    if (!hs || /^(www\.)?google\.[a-z]+(\.[a-z]+)?$/.test(hs)) return false;
    return estGoogle(hs) || estGoogle(h) ? hs === h : domaineEnregistrable(`https://${hs}/`) === d;
  });
}

/** Compte du magasin vu par le contrôle de saisie : son site et son identifiant (jamais son mot de passe). */
export type CompteSaisie = SiteChemin & { identifiant?: string | null };

/**
 * Avant une action de l'IA (worker/robot.ts) : saisie du compte d'un site réglé par un chemin de connexion hors de son
 * site officiel. Le refus dit à l'IA ; null : l'action se fait, comme avant.
 * - saisir_identifiant / saisir_mot_de_passe : le compte visé (le même que celui que le robot saisirait) doit avoir sa
 *   page sur son site officiel (refusSaisie). Compte d'un site sans chemin réglé : rien ne change.
 * - identifiant tapé (type, remplir) : refusé seulement si le texte entier est l'identifiant d'un compte réglé, que la
 *   page n'est sur aucun site connu du magasin (logiciel, messagerie, autre plateforme : jamais de refus) ni sur le
 *   site officiel de ce compte, et que cet identifiant ne sert à aucun compte sans chemin réglé.
 */
export function refusSaisieDuCompte<C extends CompteSaisie>(e: {
  outil: string; input: Record<string, unknown>; pageUrl: string | null | undefined;
  /** Le compte que saisir_identifiant / saisir_mot_de_passe saisiraient (compteDe du robot). */
  compteVise: (nom: unknown) => C | null;
  comptes: readonly C[];
  /** Sites de la mission et accès du magasin. */
  sitesConnus: readonly { url: string }[];
  planDe: (compte: C | null) => PlanChemin | null;
}): string | null {
  if (e.outil === "saisir_identifiant" || e.outil === "saisir_mot_de_passe") return refusSaisie({ pageUrl: e.pageUrl, plan: e.planDe(e.compteVise(e.input.compte)) });
  const texte = e.outil === "type" ? String(e.input.text ?? "") : e.outil === "remplir" ? String(e.input.texte ?? "") : "";
  if (!texte.trim()) return null;
  const memes = e.comptes.filter((c) => estIdentifiant(texte, c.identifiant));
  if (!memes.length || surUnSiteConnu(e.pageUrl, e.sitesConnus)) return null;
  const plans = memes.map((c) => e.planDe(c));
  if (plans.some((p) => !p || surLeSiteDuPlan(e.pageUrl, p))) return null;
  return refusSaisie({ pageUrl: e.pageUrl, plan: plans[0] });
}

/** enregistrer_adresse_site sur un site réglé par la recherche Google : l'adresse n'est jamais remplacée. */
export function refusEnregistrerAdresse(plan: PlanChemin | null | undefined): string | null {
  if (!plan || plan.chemin !== "google") return null;
  return `Adresse non enregistrée : pour ${plan.nom}, Miya passe toujours par une recherche Google (réglage de l'équipe Miya), ` +
    "l'adresse enregistrée reste telle quelle. Continue la mission sur cette page.";
}

/**
 * ouvrir_url vers un site réglé par la recherche Google (ou la page d'accueil) : refusé tant que la page affichée n'est
 * pas déjà sur ce site (on y arrive par la recherche ; une fois dessus, ses autres pages s'ouvrent normalement).
 */
export function refusOuvrirUrl(e: { url: string; pageUrl: string | null | undefined; plans: readonly PlanChemin[] }): string | null {
  const plan = e.plans.find((p) => surLeSiteDuPlan(e.url, p));
  if (!plan || surLeSiteDuPlan(e.pageUrl, plan)) return null;
  return plan.chemin === "google"
    ? `Refusé : pour ${plan.nom}, Miya passe par la recherche Google. Utilise ouvrir_site (« ${plan.nom} »), puis clique sur le résultat officiel ${plan.domaine}.`
    : `Refusé : pour ${plan.nom}, Miya passe par la page d'accueil du site. Utilise ouvrir_site (« ${plan.nom} »).`;
}

/**
 * Onglet que le robot peut reprendre pour un site réglé par la recherche Google (ou la page d'accueil) : seulement
 * l'onglet gardé par cette mission pour sa reprise, ou un onglet que cette exécution a ouvert par ce chemin. Jamais un
 * autre onglet déjà ouvert sur ce site (le robot ne recharge ni ne reprend l'adresse enregistrée). Autres onglets : libres.
 */
export function ongletPermis(e: { adresse: string; plans: readonly PlanChemin[]; gardeParCetteMission: boolean; ouvertParLeChemin: boolean }): boolean {
  return refusOnglet(e) === null;
}

/**
 * Passer sur un onglet (outil onglets « aller », Ctrl+Tab, Ctrl+1…) : refusé pour un onglet déjà ouvert sur un site
 * réglé par un chemin de connexion (laissé par une autre mission ou ouvert à la main), sauf l'onglet gardé pour la reprise
 * de cette mission ou ouvert par ce chemin. Le refus dit à l'IA comment y aller ; null : permis.
 */
export function refusOnglet(e: { adresse: string; plans: readonly PlanChemin[]; gardeParCetteMission: boolean; ouvertParLeChemin: boolean }): string | null {
  if (e.gardeParCetteMission || e.ouvertParLeChemin) return null;
  const plan = e.plans.find((p) => surLeSiteDuPlan(e.adresse, p));
  if (!plan) return null;
  return `Refusé : cet onglet ${plan.domaine} était déjà ouvert avant cette mission (n'y travaille pas). ` + (plan.chemin === "google"
    ? `Pour ${plan.nom}, Miya passe par la recherche Google : utilise ouvrir_site (« ${plan.nom} »).`
    : `Pour ${plan.nom}, Miya passe par la page d'accueil du site : utilise ouvrir_site (« ${plan.nom} »).`);
}

/**
 * Onglets ouverts par un chemin de connexion lors des missions précédentes, à refermer quand le robot en ouvre un
 * nouveau (Chrome du magasin gardé ouvert : ils ne s'empilent pas d'une mission à l'autre). Jamais : l'onglet actuel,
 * un onglet ouvert pendant cette exécution, l'onglet gardé pour la reprise d'une mission en attente, le logiciel du
 * magasin, un onglet que le robot n'a pas ouvert par un chemin (ouvert par l'opticien), ni tous les onglets.
 */
export function ongletsDeCheminAFermer<T>(e: {
  ouverts: readonly T[]; actuel: T | null; parUnChemin: (o: T) => boolean; deCetteExecution: (o: T) => boolean;
  garde: (o: T) => boolean; logiciel: (o: T) => boolean;
}): T[] {
  const fermer = e.ouverts.filter((o) => o !== e.actuel && e.parUnChemin(o) && !e.deCetteExecution(o) && !e.garde(o) && !e.logiciel(o));
  while (fermer.length && fermer.length >= e.ouverts.length) fermer.pop();
  return fermer;
}

/** Parcours d'entraînement sur un site réglé par un chemin : ce que l'opticien fait avant de rendre la main. */
export function priseEnMainParLeChemin(plan: PlanChemin, suite: string): string {
  return plan.chemin === "google"
    ? `${plan.nom} : Miya passe par une recherche Google. Cliquez sur le résultat officiel ${plan.domaine} (pas une annonce), connectez-vous, ${suite}`
    : `${plan.nom} : Miya passe par la page d'accueil du site. Connectez-vous depuis cette page, ${suite}`;
}

/** Les sites de la mission réglés par un chemin, pour les consignes de l'IA (vide : aucun). */
export function texteCheminsConnexion(plans: readonly PlanChemin[]): string {
  if (!plans.length) return "";
  const aussi = (p: PlanChemin) => {
    const autres = (p.domaines ?? []).filter((d) => d !== p.domaine);
    return autres.length ? ` Sa connexion peut aussi se faire sur ${autres.join(", ")}.` : "";
  };
  const lignes = plans.map((p) => p.chemin === "google"
    ? `- ${p.nom} : toujours par une recherche Google, puis le résultat officiel ${p.domaine} (jamais une annonce, jamais un autre domaine).${aussi(p)}`
    : `- ${p.nom} : toujours par la page d'accueil du site (${p.domaine}).${aussi(p)}`);
  return "Chemin de connexion (réglage de l'équipe Miya) : Miya n'ouvre jamais directement l'adresse enregistrée de ces sites. " +
    "ouvrir_site ouvre le bon point de départ ; le compte du site ne se saisit que sur son domaine officiel ; un CAPTCHA ou un " +
    `blocage n'est jamais résolu par toi (demander_prise_en_main).\n${lignes.join("\n")}`;
}

/** Une réponse de fiche lue dans la base (cartes_catalogue.reponses ou fiches_norme.reponses), ou une ligne du catalogue. */
type Ligne = {
  id?: string | null; plateforme_id?: string | null; mutuelle_id?: string | null; genre?: string | null; nom?: string | null; reponses?: unknown;
  url?: string | null; domaines?: unknown;
};

/**
 * Les fiches du catalogue commun et leur chemin, à partir des lignes lues : cartes des plateformes et des mutuelles
 * (avec les noms du catalogue), fiches des verriers et des autres sites. Une fiche sans nom est ignorée.
 */
export function fichesAvecChemin(e: { cartes: readonly Ligne[]; plateformes: readonly Ligne[]; mutuelles: readonly Ligne[]; fiches: readonly Ligne[] }): FicheChemin[] {
  const catalogue = new Map<string, Ligne>([...e.plateformes, ...e.mutuelles].filter((x) => x.id && x.nom).map((x) => [x.id as string, x]));
  const chemin = (r: unknown) => cheminDeLaReponse((r as Record<string, unknown> | null)?.[CLE_CHEMIN_CONNEXION]);
  // Adresses officielles au catalogue : son adresse, puis ses domaines (dont la connexion unique)
  const officiels = (x: Ligne) => [...new Set([x.url ? domaineEnregistrable(x.url) : "", ...(Array.isArray(x.domaines) ? x.domaines : [])]
    .map(domaineDuCatalogue).filter(Boolean))];
  const r: FicheChemin[] = [];
  for (const c of e.cartes) {
    const id = c.plateforme_id ?? c.mutuelle_id;
    const x = id ? catalogue.get(id) : undefined;
    if (!id || !x) continue;
    const domaines = officiels(x);
    r.push({ cle: `${c.plateforme_id ? "p" : "m"}:${id}`, nom: x.nom as string, chemin: chemin(c.reponses), ...(domaines.length ? { domaines } : {}) });
  }
  for (const f of e.fiches) {
    if (f.id && f.nom && (f.genre === "verrier" || f.genre === "autre")) r.push({ cle: `f:${f.id}`, nom: f.nom, chemin: chemin(f.reponses) });
  }
  return r;
}

type Db = { from: (t: string) => any };

/**
 * Les chemins de connexion réglés par la créatrice, lus dans les mêmes tables que les réglages de base du robot
 * (lib/cartes-plateformes.ts, chargerDefautsPlateformes) et la fiche consultée en route (lib/robot-consulter-fiche.ts).
 * Tolérant : une lecture en échec (champ pas encore créé, table absente) ne donne rien, et le robot fait comme avant.
 */
export async function chargerCheminsConnexion(db: Db): Promise<FicheChemin[]> {
  const essayer = async (q: () => PromiseLike<{ data?: unknown; error?: unknown }>): Promise<Ligne[] | null> => {
    try { const r = await q(); return !r?.error && Array.isArray(r?.data) ? (r.data as Ligne[]) : null; } catch { return null; }
  };
  const lire = async (q: () => PromiseLike<{ data?: unknown; error?: unknown }>): Promise<Ligne[]> => (await essayer(q)) ?? [];
  // Catalogue avec ses adresses officielles ; si elles ne se lisent pas, les noms seuls (le contrôle garde alors
  // l'adresse enregistrée)
  const catalogue = async (table: string) => (await essayer(() => db.from(table).select("id, nom, url, domaines").is("owner_id", null)))
    ?? lire(() => db.from(table).select("id, nom").is("owner_id", null));
  const [cartes, plateformes, mutuelles, fiches] = await Promise.all([
    lire(() => db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses")),
    catalogue("plateformes_tp"),
    catalogue("mutuelles"),
    lire(() => db.from("fiches_norme").select("id, genre, nom, reponses").in("genre", ["verrier", "autre"]).eq("publie", true)),
  ]);
  return fichesAvecChemin({ cartes, plateformes, mutuelles, fiches });
}
