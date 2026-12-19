// Une question posée à l'opticien dans les fenêtres « Ce que Miya sait ».
// L'inscription du magasin a ses propres pages : lib/inscription.ts.
export type Question = {
  id: string;
  label: string;
  aide?: string;
  type: "text" | "textarea" | "number" | "choix" | "multi";
  options?: string[];
  autre?: boolean; // champ libre « autre » pour les choix multiples
  defaut?: string;
  requis?: boolean;
};
