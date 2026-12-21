// Lancement d'une mission à une date (« Dossier existant », « Tâche du magasin », « Plus tard » de Nouvelle vente).
// Une mission prévue reste « à valider » (le robot ne prend jamais une mission « à valider ») avec
// donnees.lancement = { le: "AAAA-MM-JJ" } ; le passage horaire (app/api/cron) la met « en attente » le jour venu.
// Fonctions pures : aucune lecture de base ici. Les dates sont celles de Paris.

export const FREQUENCES = ["quotidien", "hebdomadaire", "mensuel"] as const;
export type Frequence = (typeof FREQUENCES)[number];

export type Lancement = {
  /** Jour du départ, à Paris (AAAA-MM-JJ). */
  le: string;
  /** Heure de Paris (HH:MM) avant laquelle la mission ne part pas ; sans heure, elle part au premier passage du jour. */
  heure?: string;
  /** Mission répétée : la suivante est préparée quand celle-ci part. */
  frequence?: Frequence;
  jour_semaine?: number;
  jour_mois?: number;
  /** Statut donné au départ : « en_attente », ou « a_valider » quand le magasin veut valider d'abord. */
  apres?: "en_attente" | "a_valider";
  /** Rempli quand la mission est partie (passage du jour ou « Lancer maintenant ») : elle n'est plus « prévue ». */
  parti_le?: string;
};

const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Le jour et l'heure à Paris. */
export function maintenantParis(d: Date = new Date()): { date: string; heure: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, heure: `${p.hour}:${p.minute}` };
}

/** Une date AAAA-MM-JJ qui existe vraiment (pas de 31 février). */
export function jourValide(s: unknown): s is string {
  if (typeof s !== "string" || !JOUR.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Le lancement enregistré dans les données d'une mission, ou null s'il n'y en a pas (ou s'il est illisible). */
export function lireLancement(donnees: unknown): Lancement | null {
  const l = donnees && typeof donnees === "object" ? (donnees as Record<string, unknown>).lancement : null;
  if (!l || typeof l !== "object") return null;
  const o = l as Record<string, unknown>;
  if (!jourValide(o.le)) return null;
  const frequence = FREQUENCES.find((f) => f === o.frequence);
  return {
    le: o.le,
    ...(typeof o.heure === "string" && HEURE.test(o.heure) ? { heure: o.heure } : {}),
    ...(frequence ? { frequence } : {}),
    ...(Number.isInteger(o.jour_semaine) && Number(o.jour_semaine) >= 1 && Number(o.jour_semaine) <= 7 ? { jour_semaine: Number(o.jour_semaine) } : {}),
    ...(Number.isInteger(o.jour_mois) && Number(o.jour_mois) >= 1 && Number(o.jour_mois) <= 28 ? { jour_mois: Number(o.jour_mois) } : {}),
    ...(o.apres === "a_valider" || o.apres === "en_attente" ? { apres: o.apres } : {}),
    ...(typeof o.parti_le === "string" && o.parti_le ? { parti_le: o.parti_le } : {}),
  };
}

/** Le moment du lancement est-il atteint ? (jour passé, ou jour même et heure atteinte) */
export function momentAtteint(l: Pick<Lancement, "le" | "heure">, maintenant: { date: string; heure: string }): boolean {
  if (maintenant.date !== l.le) return maintenant.date > l.le;
  return !l.heure || maintenant.heure >= l.heure;
}

/** La mission attend encore sa date : elle est « Prévue le … » et ne doit pas partir. */
export function estPrevue(donnees: unknown, maintenant: { date: string; heure: string }): boolean {
  const l = lireLancement(donnees);
  return !!l && !l.parti_le && !momentAtteint(l, maintenant);
}

/**
 * Le statut à la création. Un lancement dont le moment n'est pas atteint est TOUJOURS « a_valider » : le robot
 * en service prend toute mission « en_attente » dès qu'il la voit.
 */
export function statutDeCreation(
  statutGarde: "en_attente" | "a_valider", lancement: Pick<Lancement, "le" | "heure"> | null, maintenant: { date: string; heure: string },
): "en_attente" | "a_valider" {
  if (lancement && !momentAtteint(lancement, maintenant)) return "a_valider";
  return statutGarde;
}

/**
 * Le passage horaire peut-il faire partir cette mission ? Seulement une mission « a_valider » prévue, jamais partie,
 * jamais commencée par le robot (journal vide) et qui n'attend pas une validation de geste : une mission arrêtée en
 * cours de route pour validation n'est jamais relancée par l'horloge.
 */
export function aLancer(m: { statut: string; donnees: unknown; journal?: unknown }, maintenant: { date: string; heure: string }): boolean {
  if (m.statut !== "a_valider") return false;
  const l = lireLancement(m.donnees);
  if (!l || l.parti_le || !momentAtteint(l, maintenant)) return false;
  if (Array.isArray(m.journal) && m.journal.length > 0) return false;
  const d = (m.donnees ?? {}) as Record<string, unknown>;
  if (d.validation_geste || d.reprise) return false;
  return true;
}

const ajouterJours = (jour: string, n: number) => {
  const d = new Date(`${jour}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** 1 = lundi … 7 = dimanche. */
export const jourDeSemaine = (jour: string) => ((new Date(`${jour}T12:00:00Z`).getUTCDay() + 6) % 7) + 1;

/**
 * Le premier jour d'une répétition, à partir d'aujourd'hui (inclus) : chaque jour, le jour de semaine choisi, ou le
 * jour du mois choisi (1 à 28, pour exister chaque mois).
 */
export function premierJour(frequence: Frequence, aujourdhui: string, o: { jourSemaine?: number; jourMois?: number } = {}): string {
  if (frequence === "quotidien") return aujourdhui;
  if (frequence === "hebdomadaire") {
    const voulu = o.jourSemaine && o.jourSemaine >= 1 && o.jourSemaine <= 7 ? o.jourSemaine : 1;
    return ajouterJours(aujourdhui, (voulu - jourDeSemaine(aujourdhui) + 7) % 7);
  }
  const voulu = o.jourMois && o.jourMois >= 1 && o.jourMois <= 28 ? o.jourMois : 1;
  const [a, m, j] = aujourdhui.split("-").map(Number);
  const ce = `${a}-${String(m).padStart(2, "0")}-${String(voulu).padStart(2, "0")}`;
  if (voulu >= j) return ce;
  const [a2, m2] = m === 12 ? [a + 1, 1] : [a, m + 1];
  return `${a2}-${String(m2).padStart(2, "0")}-${String(voulu).padStart(2, "0")}`;
}

/** Le jour du passage suivant, strictement après « le ». */
export function jourSuivant(l: Pick<Lancement, "le" | "frequence" | "jour_semaine" | "jour_mois">): string | null {
  if (!l.frequence) return null;
  if (l.frequence === "quotidien") return ajouterJours(l.le, 1);
  if (l.frequence === "hebdomadaire") return ajouterJours(l.le, 7);
  return premierJour("mensuel", ajouterJours(l.le, 1), { jourMois: l.jour_mois ?? Number(l.le.slice(8, 10)) });
}

/**
 * Le jour de la suivante d'une répétition qui part maintenant : jamais un jour déjà venu. Après une panne du passage
 * horaire (ou un départ en retard), on repart d'aujourd'hui au lieu de créer d'un coup toutes les missions manquées,
 * en gardant le jour de semaine ou du mois choisi.
 */
export function prochainJour(l: Pick<Lancement, "le" | "heure" | "frequence" | "jour_semaine" | "jour_mois">, maintenant: { date: string; heure: string }): string | null {
  const suivant = jourSuivant(l);
  if (!suivant || !l.frequence || !momentAtteint({ le: suivant, heure: l.heure }, maintenant)) return suivant;
  return premierJour(l.frequence, ajouterJours(maintenant.date, 1), {
    jourSemaine: l.jour_semaine ?? jourDeSemaine(l.le), jourMois: l.jour_mois ?? Number(l.le.slice(8, 10)),
  });
}

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
/** « lundi 22 décembre 2026 » */
export function jourEnClair(jour: string): string {
  if (!jourValide(jour)) return jour;
  return new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${jour}T12:00:00Z`));
}

/** La répétition en clair : « chaque jour », « chaque lundi », « chaque mois, le 5 ». */
export function repetitionEnClair(l: Pick<Lancement, "frequence" | "jour_semaine" | "jour_mois" | "le">): string {
  if (l.frequence === "quotidien") return "chaque jour";
  if (l.frequence === "hebdomadaire") return `chaque ${JOURS[(l.jour_semaine ?? jourDeSemaine(l.le)) - 1]}`;
  if (l.frequence === "mensuel") return `chaque mois, le ${l.jour_mois ?? Number(l.le.slice(8, 10))}`;
  return "";
}

/** « Prévue le lundi 22 décembre 2026 », avec l'heure et la répétition s'il y en a. */
export function libellePrevue(l: Lancement): string {
  const repetition = repetitionEnClair(l);
  return `Prévue le ${jourEnClair(l.le)}${l.heure ? ` à ${l.heure.replace(":", " h ")}` : ""}${repetition ? `, puis ${repetition}` : ""}`;
}

/** Ce que l'écran dit du départ d'une mission prévue. */
export const DEPART_MATIN = "Elle part au début du jour choisi, avant l’ouverture du magasin. D’ici là, Miya n’y touche pas.";

/** La consigne écrite en tête des instructions d'une mission prévue (si jamais le robot la prenait avant). */
export function consigneLancement(l: Lancement): string {
  return `DATE DE DÉPART — consigne de l'opticien, plus forte que la procédure : cette mission est prévue le ${jourEnClair(l.le)}` +
    `${l.heure ? ` à partir de ${l.heure}` : ""}. Si ce jour n'est pas arrivé, ne fais rien et préviens l'opticien (demander_prise_en_main).`;
}

/**
 * « Début souhaité : à une date et une heure » de Nouvelle vente : la mission, déjà retenue « à valider », part
 * d'elle-même ce jour-là, à cette heure (passage horaire). Une date illisible ou déjà passée ne donne rien : la
 * mission reste à lancer par l'opticien, comme avant.
 */
export function lancementDeDebut(debut: { quand: string; valeur: string }, maintenant: { date: string; heure: string }): Lancement | null {
  if (debut.quand !== "date") return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(debut.valeur.trim());
  if (!m || !jourValide(m[1]) || !HEURE.test(m[2])) return null;
  const l: Lancement = { le: m[1], heure: m[2], apres: "en_attente" };
  return momentAtteint(l, maintenant) ? null : l;
}

/** Ce que l'écran dit d'une mission de Nouvelle vente prévue à une date et une heure. */
export function departVenteEnClair(l: Lancement): string {
  return `Elle part d’elle-même le ${jourEnClair(l.le)}${l.heure ? ` à ${l.heure.replace(":", " h ")}` : ""} (au passage horaire suivant) ; d’ici là, Miya n’y touche pas.`;
}
