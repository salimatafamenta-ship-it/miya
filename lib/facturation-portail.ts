// Plateformes où l'opticien facture lui-même sur le portail (22/12 : Mercer Pro Santé refuse la facturation depuis le
// Chrome piloté par Miya, erreur 403). Réglage de « La norme », par plateforme : « Qui facture sur le portail »,
// rangé dans cartes_catalogue.reponses.facturation_portail. Vide ou « Miya facture sur le portail » : comme avant.
// Pour une telle plateforme, Miya fait et vérifie la facture dans le logiciel, relève ce qu'il faut pour facturer
// sur le portail, ne clique jamais sur « Facturer » du portail et termine la mission : l'opticien facture ensuite.
// Fonctions pures (testées dans tests/facturation-portail.test.ts), utilisées par le site et par le robot.

/** Clé du réglage dans cartes_catalogue.reponses (et champ de « La norme », genre plateforme). */
export const CLE_FACTURATION_PORTAIL = "facturation_portail";
/** Les choix proposés dans « La norme » (le premier est aussi le fonctionnement quand rien n'est réglé). */
export const CHOIX_FACTURATION_PORTAIL = ["Miya facture sur le portail", "L'opticien facture lui-même sur le portail"] as const;

/** La règle d'une mission, gardée dans missions.donnees.facturation_portail. */
export type ReglePortail = {
  par: "opticien";
  /** Nom de la plateforme, tel que le catalogue le donne (sinon tel que le dossier le donne). */
  plateforme: string;
  /** Tous les noms sous lesquels la plateforme peut apparaître (catalogue, dossier) : pour reconnaître son site. */
  noms: string[];
};

/** Ce qu'il faut d'une carte de plateforme : son identifiant, son nom au catalogue et ses réponses. */
export type CarteFacturationPortail = { plateforme_id?: string | null; nom?: string | null; reponses?: unknown };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const slugP = (s: string) => sansAccent(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * La réponse dit-elle que l'opticien facture lui-même ? « opticien » (valeur courte) ou le libellé du choix
 * (« L'opticien facture lui-même sur le portail »). Vide, « miya », « Miya facture sur le portail » : non.
 */
export function valeurFactureParOpticien(v: unknown): boolean {
  const t = sansAccent(texte(Array.isArray(v) ? v.join(" ") : v));
  return /\bopticien/.test(t);
}

/**
 * Deux noms désignent-ils la même plateforme ? Tolérant : « Mercer » et « Mercer Pro Santé », « Mercer ProSanté »
 * et « Mercer Pro-Santé ». Un nom de moins de 3 lettres ne reconnaît rien d'autre que lui-même.
 */
export function memePlateforme(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = slugP(a ?? ""), y = slugP(b ?? "");
  if (!x || !y) return false;
  if (x === y || x.replace(/-/g, "") === y.replace(/-/g, "")) return true;
  const [court, long] = x.length <= y.length ? [x, y] : [y, x];
  return court.length >= 3 && long.startsWith(`${court}-`);
}

/**
 * La plateforme est-elle réglée « L'opticien facture lui-même sur le portail » ? Reconnue par son identifiant, sinon
 * par son nom (correspondance tolérante). Plateforme inconnue ou sans réglage : non (Miya facture, comme avant).
 */
export function factureParOpticien(
  plateforme: string | { id?: string | null; nom?: string | null } | null | undefined, cartes: readonly CarteFacturationPortail[],
): boolean {
  return !!carteDe(plateforme, cartes);
}

/** La carte « opticien » qui correspond à cette plateforme, ou undefined. */
function carteDe(plateforme: string | { id?: string | null; nom?: string | null } | null | undefined, cartes: readonly CarteFacturationPortail[]) {
  if (!plateforme) return undefined;
  const p = typeof plateforme === "string" ? { id: plateforme, nom: plateforme } : plateforme;
  const opticien = cartes.filter((c) => valeurFactureParOpticien(objet(c.reponses)[CLE_FACTURATION_PORTAIL]));
  return (p.id ? opticien.find((c) => c.plateforme_id && c.plateforme_id === p.id) : undefined)
    ?? (p.nom ? opticien.find((c) => memePlateforme(c.nom, p.nom)) : undefined);
}

/**
 * La règle d'une mission d'après les noms que le dossier donne (nomsDuDossier : plateformes, puis mutuelles) : la
 * première plateforme réglée « opticien », ou null.
 */
export function regleFacturationPortail(
  noms: { plateformes: readonly string[]; mutuelles?: readonly string[] }, cartes: readonly CarteFacturationPortail[],
): ReglePortail | null {
  for (const nom of [...noms.plateformes, ...(noms.mutuelles ?? [])]) {
    const carte = carteDe({ nom }, cartes);
    if (!carte) continue;
    const plateforme = texte(carte.nom) || nom.trim();
    const tous = [plateforme, nom.trim()].filter((x, i, l) => x && l.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
    return { par: "opticien", plateforme, noms: tous };
  }
  return null;
}
