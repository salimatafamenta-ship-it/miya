// La norme (Former Miya) : les champs de chaque genre de fiche, réglables par la créatrice.
// Pas d'import serveur : partagé entre la page, ses actions et l'écran.

export const GENRES_FICHE = { logiciel: "logiciels", plateforme: "plateformes", mutuelle: "mutuelles", verrier: "verriers", autre: "autres sites" } as const;
export type GenreFiche = keyof typeof GENRES_FICHE;

export const TYPES_CHAMP = {
  texte: "Texte libre", choix: "Choix dans une liste", oui_non: "Oui ou non", etapes: "Liste d'étapes", carnet: "Carnet de cas (au fil de l'eau)",
} as const;
export type TypeChamp = keyof typeof TYPES_CHAMP;

/** Qui répond : la norme pour tous, la norme par défaut (modifiable), ou l'opticien. */
export const QUI_REPOND = {
  tous: { court: "Règle générale", aide: "Vous répondez une fois. Ça vaut pour tous les opticiens, qui ne voient pas la question." },
  defaut: { court: "Par défaut", aide: "Vous donnez une réponse. L'opticien la reçoit et peut la changer pour son magasin." },
  opticien: { court: "L'opticien répond", aide: "Pas de réponse dans la norme. Vous préparez les choix, l'opticien répond." },
} as const;
export type QuiRepond = keyof typeof QUI_REPOND;

export type ChampNorme = {
  id: string; genre: GenreFiche; cle: string; nom: string; question: string; type: TypeChamp;
  options: string[]; plusieurs: boolean; qui: QuiRepond; fiches: string[]; ordre: number;
};

export const SEPARATEUR_REPONSES = " ; ";

/** Les champs d'une fiche, dans l'ordre : ceux de son genre, sauf ceux réservés à d'autres fiches. */
export function champsDeFiche(champs: readonly ChampNorme[], genre: GenreFiche, ficheId: string): ChampNorme[] {
  return champs.filter((c) => c.genre === genre && (!c.fiches.length || c.fiches.includes(ficheId)))
    .sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, "fr"));
}

/** Champs qui attendent encore une réponse de la norme (le carnet et les réponses de l'opticien ne bloquent pas). */
export function champsARemplir(champs: readonly ChampNorme[], reponses: Record<string, string>): ChampNorme[] {
  return champs.filter((c) => c.qui !== "opticien" && c.type !== "carnet" && !(reponses[c.cle] ?? "").trim());
}

export function cleDepuisNom(nom: string): string {
  return nom.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 50) || "champ";
}
