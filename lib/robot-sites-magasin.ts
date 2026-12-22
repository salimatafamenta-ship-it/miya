// Les autres sites du magasin, dans les instructions du robot (22/12 : une facture faite dans MyEasy devait partir sur
// le portail d'une plateforme ; la mission n'avait que MyEasy et Miya a répondu « je n'ai accès qu'à MyEasy », alors que
// le magasin avait le compte du portail dans « Sites & accès »). Miya reçoit la liste des comptes du magasin qui ne
// sont pas déjà des sites de la mission, et les ouvre elle-même avec ouvrir_site quand la tâche le demande.
// Des noms et un genre seulement : jamais un identifiant, un mot de passe ni les consignes d'un accès.
// Fonctions pures : aucune lecture de base ici (utilisées par worker/robot.ts et le banc du robot).
import { accesDesSitesDuDossier } from "./sites-dossier";
import { marquerNonUtilises, reponsesDesFiches, type AccesConnu } from "./versions-action";

/** Un accès du magasin tel que le robot le lit (colonnes sans secret seulement). */
export type AccesDuMagasin = AccesConnu & { type?: string | null; owner_id?: string | null };

/**
 * Entre deux accès du même site (doublon d'import), le vrai compte d'abord : 0 = vrai compte (colonne calculée
 * « compte », ou un identifiant ou un mot de passe enregistré : seule leur présence est regardée, jamais leur valeur),
 * 1 = on ne sait pas (ex. robot du magasin, qui ne lit pas le mot de passe), 2 = simple favori (adresse seule).
 */
export function rangCompte(a: { compte?: boolean; identifiant?: string | null; mot_de_passe_chiffre?: string | null }): number {
  if (a.compte === true || String(a.identifiant ?? "").trim() || String(a.mot_de_passe_chiffre ?? "").trim()) return 0;
  return a.compte === false ? 2 : 1;
}
export type AutreSite = { id: string; nom: string; genre: string; dossier: boolean };

/** Au plus ce nombre de noms dans la liste (les sites du dossier d'abord, puis plateformes et mutuelles). */
export const MAX_AUTRES_SITES = 40;

const plat = (s: string) => s.toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Un nom sur une ligne, sans guillemets qui casseraient la liste. */
const nomPropre = (s: string) => s.replace(/[«»\s]+/g, " ").trim().slice(0, 60);

/** Le genre d'un accès, en mots simples (catégories de « Sites & accès », lib/categories-acces.ts). */
export function genreDuSite(a: Pick<AccesDuMagasin, "type" | "plateforme_id" | "mutuelle_id">): string {
  switch (a.type) {
    case "logiciel": return "logiciel";
    case "verrier": return "verrier";
    case "email": return "messagerie";
    case "monture": return "fournisseur de montures";
    case "administratif": return "démarches administratives";
    case "mutuelle": return "mutuelle";
    case "plateforme": return "plateforme";
    case "portail_mutuelle": return a.mutuelle_id && !a.plateforme_id ? "mutuelle" : "plateforme";
    default: return "autre";
  }
}

// Ordre de la liste après les sites du dossier : ce qui sert le plus souvent en route d'abord
const RANG: Record<string, number> = { plateforme: 0, mutuelle: 1, logiciel: 2, verrier: 3, "fournisseur de montures": 4, "démarches administratives": 5, messagerie: 6, autre: 7 };

/**
 * Les accès du magasin avec ceux qu'il dit ne pas utiliser marqués indisponibles (« Je ne l'utilise pas », réponses
 * des fiches dans parametres.connaissances), limités au magasin de la mission quand il est connu.
 */
export function accesDuMagasinMarques<T extends AccesDuMagasin>(tous: readonly T[], o: { ownerId?: string | null; connaissances?: unknown } = {}): T[] {
  const duMagasin = tous.filter((a) => !o.ownerId || !a.owner_id || a.owner_id === o.ownerId);
  return marquerNonUtilises(duMagasin, reponsesDesFiches(o.connaissances));
}

/**
 * Les autres sites du magasin pour les instructions du robot : ni un site de la mission, ni un accès « Je ne l'utilise
 * pas », ni la messagerie quand l'envoi de la facture n'est pas permis, ni l'accès d'un autre magasin ; un seul nom par
 * site (doublons d'import). Les sites du dossier (plateforme et mutuelle, comme lib/sites-dossier.ts les trouve) en
 * tête, marqués ; puis plateformes, mutuelles, logiciels, verriers… Au plus « max » noms ; « restants » : les autres.
 */
export function autresSitesDuMagasin<T extends AccesDuMagasin>(o: {
  tous: readonly T[]; mission: readonly { id: string }[]; ownerId?: string | null;
  dossier?: { plateformes: readonly string[]; mutuelles: readonly string[] } | null;
  connaissances?: unknown; messagerie?: boolean; max?: number;
}): { sites: AutreSite[]; restants: number } {
  const liste = accesDuMagasinMarques(o.tous, { ownerId: o.ownerId, connaissances: o.connaissances });
  const dansMission = new Set(o.mission.map((s) => s.id));
  const reponses = reponsesDesFiches(o.connaissances);
  const noms = o.dossier ?? { plateformes: [], mutuelles: [] };
  // Sites du dossier repérés par leur nom : un doublon d'import du même site compte pour le même site
  const nomsDe = (ids: readonly string[]) => ids.map((id) => plat(nomPropre(liste.find((a) => a.id === id)?.nom ?? ""))).filter(Boolean);
  const duDossier = nomsDe(accesDesSitesDuDossier(liste, noms, [], reponses).ids);
  const mutuellesDuDossier = new Set(nomsDe(accesDesSitesDuDossier(liste, { plateformes: [], mutuelles: noms.mutuelles }, [], reponses).ids));
  const plateformesDuDossier = new Set(nomsDe(accesDesSitesDuDossier(liste, { plateformes: noms.plateformes, mutuelles: [] }, [], reponses).ids));
  // Le site de la mission porte peut-être un autre accès du même nom (favori importé) : il ne revient pas dans la liste
  const nomsDeLaMission = new Set(liste.filter((a) => dansMission.has(a.id)).map((a) => plat(nomPropre(a.nom ?? ""))));
  const vus = new Set<string>();
  const retenus: (AutreSite & { rang: number; ordre: number })[] = [];
  // Le vrai compte passe avant le favori du même nom (tri stable : l'ordre de la base est gardé à rang égal)
  const tries = [...liste].sort((x, y) => rangCompte(x) - rangCompte(y));
  for (const a of tries) {
    const nom = nomPropre(a.nom ?? "");
    const cle = plat(nom);
    if (!cle || dansMission.has(a.id) || nomsDeLaMission.has(cle) || a.indisponible) continue;
    if (a.type === "email" && !o.messagerie) continue;
    if (vus.has(cle)) continue;
    vus.add(cle);
    const dossier = duDossier.indexOf(cle);
    // Accès de la mutuelle du dossier (et pas de sa plateforme) : « mutuelle », même sans fiche reliée
    const genre = a.type === "portail_mutuelle" && mutuellesDuDossier.has(cle) && !plateformesDuDossier.has(cle) ? "mutuelle" : genreDuSite(a);
    retenus.push({ id: a.id, nom, genre, dossier: dossier >= 0, rang: dossier >= 0 ? -100 + dossier : RANG[genre] ?? 9, ordre: retenus.length });
  }
  retenus.sort((x, y) => x.rang - y.rang || x.ordre - y.ordre);
  const max = o.max ?? MAX_AUTRES_SITES;
  return { sites: retenus.slice(0, max).map(({ id, nom, genre, dossier }) => ({ id, nom, genre, dossier })), restants: Math.max(0, retenus.length - max) };
}

/** La consigne qui suit la liste. */
export const CONSIGNE_AUTRES_SITES = "Quand une étape se fait sur un site de cette liste, ouvre-le toi-même : ne t'arrête pas pour demander l'accès.";

/** Le paragraphe des instructions du robot : la liste courte, puis la consigne. */
export function texteAutresSites(r: { sites: readonly AutreSite[]; restants: number }): string {
  if (!r.sites.length) return "Autres sites du magasin : aucun.";
  const liste = r.sites.map((s) => `« ${s.nom} » (${s.genre})${s.dossier ? " (dossier)" : ""}`).join(" ; ");
  const reste = r.restants ? ` ; et ${r.restants} autre${r.restants > 1 ? "s" : ""} (donne son nom à ouvrir_site)` : "";
  return `Autres sites du magasin (tu peux les ouvrir avec ouvrir_site quand la tâche le demande) : ${liste}${reste}.\n${CONSIGNE_AUTRES_SITES}`;
}
