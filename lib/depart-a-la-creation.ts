// « Délai avant que Miya commence » posé dès la création de la mission d'une vente confiée à Miya (missionDepuisSavoir,
// lib/savoirs.ts) : la mission est insérée « en attente » avec donnees.pas_avant, le robot ne peut donc pas la prendre
// entre sa création et l'écriture du délai. Mêmes cas que la Nouvelle vente (differerDepart, app/espace/actions.ts) :
// - seulement une mission de vente (origine « vente ») qui part tout de suite (« en attente », pas « à valider ») ;
// - jamais « Préparer sans envoyer » (vente.mode), ni un début souhaité à une date ou un événement (la mission est
//   alors retenue jusqu'au début choisi) ;
// - le délai du magasin (2 minutes par défaut, 0 = tout de suite).
// Testé dans tests/depart-differe-partout.test.ts.
import { lireDelaiDepart, pasAvantDe } from "./changer-tache";
import { MODE_SANS_ENVOI } from "./vente";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Le début souhaité retient-il la mission (date, événement, réception des pièces) ? */
export function debutRetenu(vente: unknown): boolean {
  const quand = objet(objet(objet(vente).fiche).debut).quand;
  return typeof quand === "string" && !!quand && quand !== "maintenant";
}

/** `donnees.pas_avant` à écrire à l'insertion de la mission, ou null (aucun délai). */
export function pasAvantALaCreation(o: {
  origine: string; statut: string; vente: unknown; parametres: unknown; maintenant: Date;
}): string | null {
  if (o.origine !== "vente" || o.statut !== "en_attente") return null;
  if (objet(o.vente).mode === MODE_SANS_ENVOI || debutRetenu(o.vente)) return null;
  return pasAvantDe(o.maintenant, lireDelaiDepart(o.parametres));
}
