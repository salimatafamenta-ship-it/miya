// La norme (Former Miya) : fiches, champs réglables, actions et parcours, et la logique de leur état.
// Pas d'import serveur : partagé entre la page, ses actions et l'écran.

export const GENRES_FICHE = { logiciel: "logiciel", plateforme: "plateforme", mutuelle: "mutuelle", verrier: "verrier", autre: "autre site" } as const;
export type GenreFiche = keyof typeof GENRES_FICHE;

export const TYPES_CHAMP = { texte: "Texte libre", choix: "Choix dans une liste", oui_non: "Oui ou non", etapes: "Liste d’étapes", carnet: "Carnet de cas" } as const;
export type TypeChamp = keyof typeof TYPES_CHAMP;

/** Qui répond : la norme pour tous, la norme par défaut (modifiable), ou l'opticien. */
export const QUI_REPOND = {
  tous: { court: "Règle générale", aide: "Vous répondez une fois ici. Ça vaut pour tous les opticiens, ils ne voient pas la question." },
  defaut: { court: "Par défaut", aide: "Vous donnez une réponse ici. L’opticien la reçoit et peut la changer pour son magasin." },
  opticien: { court: "L’opticien répond", aide: "Pas de réponse dans la norme : il répond à l’inscription." },
} as const;
export type QuiRepond = keyof typeof QUI_REPOND;

export type ChampNorme = {
  id: string; genre: GenreFiche; cle: string; nom: string; question: string; type: TypeChamp;
  options: string[]; plusieurs: boolean; qui: QuiRepond; fiches: string[]; ordre: number;
  facultatif: boolean; options_fiche: Record<string, string[]>;
  /** Rubrique de la fiche (« Connexion », « Demande »…) : range les champs, vide = sans rubrique. */
  onglet?: string;
};
export type FicheNorme = {
  /** « p:<uuid> » plateforme, « m:<uuid> » mutuelle, « f:<uuid> » logiciel, verrier ou autre site. */
  id: string; nom: string; genre: GenreFiche; reponses: Record<string, string>; confirmes: string[];
  /** Ce que le magasin de test a enregistré comme accès (noms seulement) : jamais une réponse de la norme. */
  acces: string; supprimable: boolean;
  /**
   * Réponses confirmées puis effacées par un ancien enregistrement, dont la valeur montrée n'est qu'une proposition
   * (« Par quelle plateforme » d'après les plateformes reliées dans le catalogue) : « Réponse perdue », à valider.
   */
  perdues?: string[];
  /**
   * Réponses montrées sans être écrites dans la fiche (« Par quelle plateforme » d'après les plateformes reliées dans le
   * catalogue), perdues ou jamais répondues : « C'est bon, tout est juste » les écrit en les confirmant.
   */
  proposees?: string[];
};
export type OuAction = "logiciel" | "plateforme" | "verrier" | "dossier";
export type ActionNorme = {
  id: string; nom: string; ou: OuAction; nEtapes: number; essayee: boolean;
  /** Genres de fiches que l'action lit, et logiciels (fiches) pour lesquels son chemin est écrit. */
  genres: GenreFiche[]; logiciels: string[]; href: string;
};
export type GroupeParcours = "Nouvelle vente" | "Bouton du dossier" | "Suivi automatique";
export type ParcoursNorme = {
  id: string; nom: string; groupe: GroupeParcours; chaine: string[]; nLibres: number;
  plans: { id: string; libelle: string; actif: boolean }[]; href: string;
};
export type DonneesNorme = {
  champs: ChampNorme[]; fiches: FicheNorme[]; actions: ActionNorme[]; parcours: ParcoursNorme[];
  /** Sites du magasin de test pas encore rangés dans une fiche, par genre : [nom, précision]. */
  connus: Partial<Record<GenreFiche, [string, string][]>>;
  pret: boolean;
};

/** Plusieurs réponses à un même champ ; les étapes et les cas, eux, sont rangés une ligne chacun. */
export const SEP = " ; ";
export const SEP_LIGNES = "\n";
export const PROPRE_PORTAIL = "Son propre portail", SELON_CARTE = "Ça dépend de la carte";

export function champsDeFiche(champs: readonly ChampNorme[], genre: GenreFiche, ficheId: string): ChampNorme[] {
  return champs.filter((c) => c.genre === genre && (!c.fiches.length || c.fiches.includes(ficheId)))
    .sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, "fr"));
}
/** Champ qui ne bloque jamais une fiche : facultatif, ou carnet rempli au fil de l'eau. */
export const estLibre = (c: ChampNorme) => c.facultatif || c.type === "carnet";
export const valeur = (f: FicheNorme, c: ChampNorme) => (f.reponses[c.cle] ?? "").trim();
/**
 * Réponse « confirmée » mais vide : effacée par un ancien enregistrement des « Habitudes de base » (23/12). Elle
 * s'affiche « Réponse perdue : à ressaisir » et compte comme un trou, même pour un champ facultatif, tant qu'elle n'est
 * pas ressaisie ou retirée (une réponse retirée n'est plus confirmée). Les consignes (colonne à part) ne comptent pas.
 */
export const estPerdue = (f: FicheNorme, c: ChampNorme) => c.qui !== "opticien" && c.cle !== "consignes"
  && ((!valeur(f, c) && f.confirmes.includes(c.cle)) || !!f.perdues?.includes(c.cle));
export const REPONSE_PERDUE = "Réponse perdue : à ressaisir";
/** Réponse perdue dont une proposition est montrée (plateformes reliées dans le catalogue) : à valider d'un clic. */
export const REPONSE_PERDUE_PROPOSEE = "Réponse perdue : proposée d’après le catalogue, à valider";
/** Le mot d'état d'une réponse perdue (avec ou sans proposition), ou null. */
export const motPerdue = (f: FicheNorme, c: ChampNorme) => (!estPerdue(f, c) ? null : valeur(f, c) ? REPONSE_PERDUE_PROPOSEE : REPONSE_PERDUE);
export const estVide = (f: FicheNorme, c: ChampNorme) => c.qui !== "opticien" && !valeur(f, c) && (!estLibre(c) || estPerdue(f, c));
export function estConfirme(f: FicheNorme, c: ChampNorme) {
  if (c.qui === "opticien") return true;
  if (!valeur(f, c)) return estLibre(c);
  // Une proposition qui remplace une réponse perdue n'est pas confirmée tant qu'elle n'est pas validée
  if (f.perdues?.includes(c.cle)) return false;
  return f.confirmes.includes(c.cle);
}
export type Etat = "pret" | "conf" | "trou";
export const etatChamp = (f: FicheNorme, c: ChampNorme): Etat => estVide(f, c) ? "trou" : estConfirme(f, c) ? "pret" : "conf";
export function etatFicheChamps(f: FicheNorme, champs: readonly ChampNorme[]): Etat {
  const cs = champsDeFiche(champs, f.genre, f.id);
  if (cs.some((c) => estVide(f, c))) return "trou";
  return cs.some((c) => !estConfirme(f, c)) ? "conf" : "pret";
}
export function lignes(v: string): string[] { return v.split(/\r?\n/).map((x) => x.replace(/^\s*(?:\d+[.)]|[-•›])\s*/, "").trim()).filter(Boolean); }
export function cleDepuisNom(nom: string): string {
  return nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "champ";
}
