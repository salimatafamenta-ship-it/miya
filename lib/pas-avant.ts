// « Délai avant que Miya commence » : une mission en attente dont donnees.pas_avant est dans le futur n'est pas prise
// avant cette heure. Même règle que la fonction de la base robot_prendre_mission (migration 20270113) : seule une heure
// au format ISO (« 2027-01-13T09:30:00.000Z ») compte ; une valeur abîmée est ignorée, elle ne bloque jamais la file.
// Lu par le repli du robot (prendreMission, worker/robot.ts), quand la fonction de la base n'est pas là.
// Aucune dépendance : ce fichier entre dans le paquet du robot. Testé dans tests/depart-differe-partout.test.ts.

/** Le format accepté, le même que la condition de robot_prendre_mission. */
export const FORMAT_PAS_AVANT = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

/** L'heure de `donnees.pas_avant` en millisecondes, ou null (absente, pas au format ISO, illisible). */
export function heurePasAvant(donnees: unknown): number | null {
  const d = donnees && typeof donnees === "object" && !Array.isArray(donnees) ? donnees as Record<string, unknown> : {};
  const v = d.pas_avant;
  if (typeof v !== "string" || !FORMAT_PAS_AVANT.test(v)) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

/** La mission attend-elle encore son heure de départ ? */
export function departPasEncore(donnees: unknown, maintenant: number): boolean {
  const t = heurePasAvant(donnees);
  return t !== null && t > maintenant;
}
