// Le numéro rendu par une mission, lu à la bonne place du compte rendu (`missions.resultat`).
// Le robot rend des numéros précis (`numero_pec`, `numero_facture`, `numero_commande`, `numero_vente`) et garde
// `numero` pour les anciens comptes rendus (robot du 7 décembre : seulement `numero`). Le site lit donc d'abord le
// numéro précis, puis `numero`.
// Rien n'est parti (« Préparer sans envoyer », envoi refusé par les réglages) : le robot vide `numero` et note
// `etat_envoi: "prepare"` ; le numéro précis éventuellement rendu n'est alors pas lu non plus (même règle que
// champsDeFin dans lib/robot-resultat.ts) : il ne crée ni facture ni trace d'envoi.
// Testé dans tests/numero-resultat.test.ts.
import { numeroValable } from "./robot-resultat";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

export type CleNumero = "numero_pec" | "numero_facture" | "numero_commande" | "numero_vente";

/**
 * Le numéro de genre `cle` rendu par la mission, ou null. `precis` dit s'il vient du champ précis (le robot l'a
 * nommé ainsi) ou de l'ancien champ `numero` (qui peut être un autre genre de numéro).
 */
export function numeroDuResultat(resultat: unknown, cle: CleNumero): { numero: string; precis: boolean } | null {
  const r = objet(resultat);
  const rienParti = r.etat_envoi === "prepare";
  const precis = rienParti ? null : numeroValable(typeof r[cle] === "string" ? r[cle] as string : null);
  if (precis) return { numero: precis, precis: true };
  const ancien = numeroValable(typeof r.numero === "string" ? r.numero : null);
  return ancien ? { numero: ancien, precis: false } : null;
}
