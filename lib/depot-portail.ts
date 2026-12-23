// « Je l'ai réglé moi-même » dans la conversation d'un dossier dont une facture est encore « à facturer par vous sur X » :
// Miya pose UNE question (« Déposé sur X ? ») et, sur « Oui, le JJ/MM », applique « Facturé sur X » à cette date ; sur
// « Pas encore », elle le note et la facture reste dans « À facturer sur les plateformes ». Fonctions pures.

/** L'auteur (agent_id) de la question dans le fil du dossier : sa réponse est reconnue au message suivant seulement. */
export const AGENT_DEPOT_PORTAIL = "depot_portail";

const sansAccents = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’']/g, "'");

/**
 * L'opticien dit-il avoir fait lui-même la facture sur le portail ? « réglé / fait / facturé / déposé / envoyé » avec
 * « moi-même » / « je l'ai … » ET un mot qui parle de la facture, du portail ou du dépôt (ou le nom de la plateforme).
 * Une question (« … ? ») ou une négation (« pas encore fait ») ne compte pas.
 */
export function regleSoiMeme(texte: string, plateforme = ""): boolean {
  const t = sansAccents(texte).trim();
  if (!t || /\?/.test(t) || /\b(pas encore|pas fait|pas regle|pas depose|pas facture|n'ai pas|ne l'ai pas|jamais)\b/.test(t)) return false;
  // Les participes : « facturé », « déposé », « réglé » avec leur accent (« la facture », « il dépose », « la règle » ne
  // comptent pas), « fait », « envoyé », « transmis », « saisi »
  const brut = texte.toLowerCase().replace(/[’']/g, "'");
  const fait = /(?:factur|d[ée]pos|r[ée]gl|envoy)(?:é|ée|és|ées|ee|ees)(?![a-zà-ÿ])|(?<![a-zà-ÿ])(?:faite?s?|transmise?s?|saisie?s?|envoye)(?![a-zà-ÿ])/.test(brut);
  const moi = /\b(moi[- ]meme|par moi|je l'ai|j'ai|c'est fait|c'est regle|deja)\b/.test(t);
  const p = sansAccents(plateforme).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((m) => m.length >= 4);
  const sujet = /\b(factur\w*|portail|plateforme|depos\w*|depot|dossier)\b/.test(t) || p.some((m) => t.includes(m))
    || (/\bmoi[- ]meme\b/.test(t) && /\bregle/.test(t));
  return fait && moi && sujet;
}

const jjmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

/** La question posée une seule fois. */
export function questionDepot(plateforme: string, numero: string): string {
  return `La facture n° ${numero} est-elle déposée sur ${plateforme} ? Répondez « Oui, le JJ/MM » (ou « Oui » pour aujourd'hui) `
    + "ou « Pas encore ». Je l'enregistre alors comme « Facturé sur " + plateforme + " » à cette date.";
}

export type ReponseDepot = { genre: "oui"; date: string } | { genre: "pas_encore" } | null;

/** Une date sans année lue à l'année d'avant (« le 28/12 » écrit le 5/01) n'est acceptée que si elle a au plus ce nombre de jours. */
const ANNEE_AVANT_JOURS = 60;

const isoDe = (a: number, m: number, j: number) => {
  const d = new Date(Date.UTC(a, m - 1, j));
  return d.getUTCFullYear() === a && d.getUTCMonth() === m - 1 && d.getUTCDate() === j ? d.toISOString().slice(0, 10) : null;
};

/**
 * La réponse de l'opticien à la question : « Oui » (aujourd'hui), « Oui, le 12/01 », « oui le 12/01/2027 », « oui hier »,
 * ou « Pas encore » / « non ». Une date future, impossible ou de plus d'un an : pas comprise (null), Miya ne devine rien.
 */
export function reponseDepot(texte: string, aujourdhui: string): ReponseDepot {
  const t = sansAccents(texte).trim();
  if (/^(non\b|pas encore|pas fait|pas depose|pas encore depose|toujours pas)/.test(t)) return { genre: "pas_encore" };
  if (!/^(oui|c'est fait|fait|depose|c'est depose|yes)\b/.test(t)) return null;
  const [a, m, j] = aujourdhui.split("-").map(Number);
  let date: string | null = aujourdhui;
  if (/\bavant[- ]hier\b/.test(t)) date = new Date(Date.UTC(a, m - 1, j - 2)).toISOString().slice(0, 10);
  else if (/\bhier\b/.test(t)) date = new Date(Date.UTC(a, m - 1, j - 1)).toISOString().slice(0, 10);
  const d = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2}|\d{4}))?\b/.exec(t);
  if (d) {
    const jour = Number(d[1]), mois = Number(d[2]);
    let annee = d[3] ? Number(d[3].length === 2 ? `20${d[3]}` : d[3]) : a;
    // « le 28/12 » écrit en janvier : l'année d'avant, seulement si cette date est récente (60 jours au plus). Un
    // jour à venir de cette année (« le 28/12 » écrit le 23/12) n'est pas compris : Miya ne devine rien.
    if (!d[3] && (mois > m || (mois === m && jour > j))) {
      annee -= 1;
      const avant = isoDe(annee, mois, jour);
      if (!avant || Date.parse(`${aujourdhui}T00:00:00Z`) - Date.parse(`${avant}T00:00:00Z`) > ANNEE_AVANT_JOURS * 86_400_000) return null;
    }
    date = isoDe(annee, mois, jour);
  }
  if (!date || date > aujourdhui) return null;
  const unAn = new Date(Date.UTC(a - 1, m - 1, j)).toISOString().slice(0, 10);
  if (date < unAn) return null;
  return { genre: "oui", date };
}

/** Ce que Miya écrit après la réponse. */
export const reponseApresDepot = (plateforme: string, numero: string, r: Exclude<ReponseDepot, null>) => r.genre === "oui"
  ? `C'est noté : facture n° ${numero} facturée sur ${plateforme} le ${jjmm(r.date)}. Elle sort de « À facturer sur les plateformes ».`
  : `C'est noté : la facture n° ${numero} reste à facturer sur ${plateforme}. Elle reste dans « À facturer sur les plateformes ».`;

/** L'avertissement de la fiche quand l'opticien a mis le dossier « Clos » à la main (sans bloquer). */
export const avertissementClos = (numero: string, plateforme: string, etape = "clos") =>
  `${etape === "sans_suite" ? "Dossier classé « Sans suite »" : "Dossier clos"}, mais la facture n° ${numero} est encore à facturer sur ${plateforme}. `
  + `Faites-la sur le portail, puis cliquez « Facturé sur ${plateforme} ».`;
