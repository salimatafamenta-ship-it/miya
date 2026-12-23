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

/** Fiche du catalogue commun et son chemin (« p:<id> » plateforme, « m:<id> » mutuelle, « f:<id> » verrier ou autre site). */
export type FicheChemin = { cle: string; nom: string; chemin: CheminConnexion };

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
 * Domaine enregistrable d'une adresse : « www.korelio.com/… » → « korelio.com », « www.exemple.co.uk » → « exemple.co.uk »,
 * « portail.ameli.gouv.fr » → « ameli.gouv.fr ». Adresse IP ou nom local : l'hôte tel quel. Vide si l'adresse n'est pas
 * une adresse web.
 */
export function domaineEnregistrable(url: string | null | undefined): string {
  const h = hoteDe(url);
  if (!h) return "";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || !h.includes(".")) return h;
  const l = h.split(".");
  const n = l.length >= 3 && l[l.length - 1].length === 2 && SECOND_NIVEAU.has(l[l.length - 2]) ? 3 : 2;
  return l.slice(-n).join(".");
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
  /** Domaine enregistrable de l'adresse enregistrée : le seul où le compte du site peut être saisi. */
  domaine: string;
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
  const domaine = domaineEnregistrable(site.url);
  if (!domaine || estAdresseGoogle(site.url)) return null;
  if (reglePortail && portailSansRobot(reglePortail) && surSiteDeLaPlateforme({ nom: site.nom, url: site.url, type: site.type }, null, reglePortail)) return null;
  const nom = (fiche.nom || site.nom).trim();
  if (fiche.chemin === "google") {
    return {
      chemin: "google", nom, domaine, adresse: adresseRechercheGoogle(nom),
      consigne: `${nom} : Miya passe par une recherche Google (jamais directement par l'adresse enregistrée) ; la recherche « ${nom} » est ouverte. ` +
        `Clique sur le résultat officiel ${domaine} (jamais une annonce, jamais un autre domaine), puis suis les consignes du site (Où cliquer) ` +
        `jusqu'à la connexion. Le compte du site ne se saisit que sur ${domaine}. ${CONSIGNE_BLOCAGE}`,
      journal: `🔎 ${nom} : passage par une recherche Google`,
    };
  }
  const accueil = adresseAccueil(site.url);
  if (!accueil) return null;
  return {
    chemin: "accueil", nom, domaine, adresse: accueil,
    consigne: `${nom} : Miya passe par la page d'accueil du site (${domaine}), jamais directement par l'adresse enregistrée. ` +
      `Suis les consignes du site (Où cliquer) jusqu'à la connexion. Le compte du site ne se saisit que sur ${domaine}. ${CONSIGNE_BLOCAGE}`,
    journal: `🏠 ${nom} : passage par la page d'accueil du site`,
  };
}

/** Adresse sur le site d'un plan (même domaine enregistrable que l'adresse enregistrée). */
export const surLeSiteDuPlan = (url: string | null | undefined, plan: Pick<PlanChemin, "domaine">): boolean =>
  !!plan.domaine && domaineEnregistrable(url) === plan.domaine;

export const REFUS_SAISIE_HORS_SITE = "Ce n'est pas le site officiel : reviens à la recherche";

/**
 * Avant toute saisie de l'identifiant ou du mot de passe d'un site réglé par la recherche Google (ou la page d'accueil) :
 * la page affichée doit être sur le même domaine que l'adresse enregistrée. Sinon le refus dit à l'IA ; rien n'est saisi.
 * Site sans plan (réglage vide) : null, rien ne change.
 */
export function refusSaisie(e: { pageUrl: string | null | undefined; plan: PlanChemin | null | undefined }): string | null {
  if (!e.plan || surLeSiteDuPlan(e.pageUrl, e.plan)) return null;
  const ici = domaineEnregistrable(e.pageUrl) || "une page qui n'est pas un site";
  return `${REFUS_SAISIE_HORS_SITE} : rien n'a été saisi. Cette page est sur ${ici} ; le site officiel de ${e.plan.nom} est ${e.plan.domaine}. ` +
    (e.plan.chemin === "google"
      ? `Reviens à la recherche Google (onglets ou retour arrière) et clique sur le résultat ${e.plan.domaine}, jamais une annonce. `
      : `Reviens sur ${e.plan.domaine}. `) +
    "Si la page de connexion officielle est vraiment sur une autre adresse, demander_prise_en_main.";
}

/** Le texte tapé contient-il cet identifiant (au moins 3 caractères, sans tenir compte des majuscules) ? */
export function contientIdentifiant(texte: string | null | undefined, identifiant: string | null | undefined): boolean {
  const id = (identifiant ?? "").trim().toLowerCase();
  return id.length >= 3 && (texte ?? "").toLowerCase().includes(id);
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
  if (e.gardeParCetteMission || e.ouvertParLeChemin) return true;
  return !e.plans.some((p) => surLeSiteDuPlan(e.adresse, p));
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
  const lignes = plans.map((p) => p.chemin === "google"
    ? `- ${p.nom} : toujours par une recherche Google, puis le résultat officiel ${p.domaine} (jamais une annonce, jamais un autre domaine).`
    : `- ${p.nom} : toujours par la page d'accueil du site (${p.domaine}).`);
  return "Chemin de connexion (réglage de l'équipe Miya) : Miya n'ouvre jamais directement l'adresse enregistrée de ces sites. " +
    "ouvrir_site ouvre le bon point de départ ; le compte du site ne se saisit que sur son domaine officiel ; un CAPTCHA ou un " +
    `blocage n'est jamais résolu par toi (demander_prise_en_main).\n${lignes.join("\n")}`;
}

/** Une réponse de fiche lue dans la base (cartes_catalogue.reponses ou fiches_norme.reponses). */
type Ligne = { id?: string | null; plateforme_id?: string | null; mutuelle_id?: string | null; genre?: string | null; nom?: string | null; reponses?: unknown };

/**
 * Les fiches du catalogue commun et leur chemin, à partir des lignes lues : cartes des plateformes et des mutuelles
 * (avec les noms du catalogue), fiches des verriers et des autres sites. Une fiche sans nom est ignorée.
 */
export function fichesAvecChemin(e: { cartes: readonly Ligne[]; plateformes: readonly Ligne[]; mutuelles: readonly Ligne[]; fiches: readonly Ligne[] }): FicheChemin[] {
  const noms = new Map<string, string>([...e.plateformes, ...e.mutuelles].filter((x) => x.id && x.nom).map((x) => [x.id as string, x.nom as string]));
  const chemin = (r: unknown) => cheminDeLaReponse((r as Record<string, unknown> | null)?.[CLE_CHEMIN_CONNEXION]);
  const r: FicheChemin[] = [];
  for (const c of e.cartes) {
    const id = c.plateforme_id ?? c.mutuelle_id;
    const nom = id ? noms.get(id) : undefined;
    if (id && nom) r.push({ cle: `${c.plateforme_id ? "p" : "m"}:${id}`, nom, chemin: chemin(c.reponses) });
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
  const lire = async (q: () => PromiseLike<{ data?: unknown; error?: unknown }>): Promise<Ligne[]> => {
    try { const r = await q(); return !r?.error && Array.isArray(r?.data) ? (r.data as Ligne[]) : []; } catch { return []; }
  };
  const [cartes, plateformes, mutuelles, fiches] = await Promise.all([
    lire(() => db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses")),
    lire(() => db.from("plateformes_tp").select("id, nom").is("owner_id", null)),
    lire(() => db.from("mutuelles").select("id, nom").is("owner_id", null)),
    lire(() => db.from("fiches_norme").select("id, genre, nom, reponses").in("genre", ["verrier", "autre"]).eq("publie", true)),
  ]);
  return fichesAvecChemin({ cartes, plateformes, mutuelles, fiches });
}
