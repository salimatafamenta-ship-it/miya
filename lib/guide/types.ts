/**
 * Le guide de Miya : une partie par écran, avec TOUS ses paramètres.
 * Il sert à trois endroits : la page Guide, le bouton « Guide » de chaque écran, et le mode guidé,
 * qui passe d'un réglage à l'autre sur le vrai écran (création comme modification).
 * Le contrôle tests/guide.test.ts refuse un écran ou un champ qui n'est pas expliqué ici.
 */
export type EspaceGuide = "createur" | "opticien";

export type Parametre = {
  /**
   * Comment retrouver le réglage sur l'écran, du plus sûr au moins sûr :
   * « nom:xxx » (attribut name ; finir par * pour un début de nom), « libelle:Texte » (début du libellé),
   * « bouton:Texte » (début du texte d'un bouton ou d'un lien), « css:.classe ».
   */
  champ: string[];
  /** Le nom écrit à l'écran, au mot près. */
  nom: string;
  /** À quoi il sert, en une ou deux phrases simples. */
  role: string;
  /** Ce que Miya fait ensuite avec ce réglage. */
  effet: string;
  /** Une valeur d'exemple, inventée. */
  exemple?: string;
  /** Pour un choix : toutes les valeurs possibles, au mot près, et ce que chacune change. */
  valeurs?: [string, string][];
  obligatoire?: boolean;
  /** Ce qui se passe si on le laisse vide, ou la valeur de départ. */
  defaut?: string;
  /** Quand il n'est pas toujours visible : ce qu'il faut faire pour le voir. */
  apparait?: string;
  /** Le bouton qui l'affiche sans rien enregistrer (onglet, sujet) : le mode guidé l'ouvre tout seul. Même format que champ. */
  ouvrir?: string[];
  /** Piège à connaître avant de changer ce réglage. */
  attention?: string;
};

export type EcranGuide = {
  id: string;
  espace: EspaceGuide;
  /** Groupe du menu où on le trouve, au mot près (« Au quotidien » s'il n'a pas de titre). */
  groupe: string;
  titre: string;
  /** Adresses couvertes. « [x] » vaut pour n'importe quel morceau : /espace/dossiers/[id]. */
  chemins: string[];
  /** Où aller depuis le guide. Absent quand il faut d'abord choisir un élément. */
  lien?: string;
  /** Comment y arriver, en une phrase. */
  acces: string;
  chapo: string;
  sert: string;
  quand: string;
  /** Quand plusieurs parties partagent un écran : ce qui doit être à l'écran pour que celle-ci soit proposée. */
  si?: string[];
  /** Les onglets de l'écran (même format que Parametre.champ) : le mode guidé propose de passer de l'un à l'autre. */
  onglets?: string[];
  /** Où cliquer, dans l'ordre. « cible » a le même format que Parametre.champ. */
  etapes: { titre: string; texte: string; cible?: string[] }[];
  exemple: { titre: string; faire: [string, string][]; voir: [string, string][] };
  suite: [string, string][];
  savoir: string[];
  parametres: Parametre[];
  /** Les boutons qui enregistrent, publient ou suppriment, et leur portée exacte. */
  boutons: { champ: string[]; nom: string; effet: string; immediat?: boolean }[];
  /** Nom de la capture, sans extension. */
  capture?: string;
  /** Mots que l'on taperait pour trouver cette partie. */
  mots: string[];
  /** Fichiers .tsx dont les champs sont expliqués dans cette partie. */
  fichiers: string[];
  /** Par fichier : nombre de champs sans attribut name fixe, relus et expliqués ci-dessus. Sert d'alarme. */
  sansNom?: Record<string, number>;
};
