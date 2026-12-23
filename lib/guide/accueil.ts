import type { EspaceGuide } from "./types";

export const ACCUEIL: Record<EspaceGuide, { adresse: string; chapo: string; envies: [string, string, string][]; pas: { id: string; texte: string; href: string }[] }> = {
  createur: {
    adresse: "/espace/admin/guide",
    chapo: "Dites ce que vous voulez faire. Miya vous emmène au bon endroit et vous explique chaque réglage.",
    envies: [
      ["Apprendre un travail à Miya", "Créer une action", "/espace/admin/taches?action=creer&guide=1"],
      ["Changer une action, une règle ou un parcours", "Choisir lequel", "/espace/admin/guide/faire?quoi=modifier"],
      ["Mettre des actions dans l’ordre", "Créer un parcours", "/espace/admin/taches?action=creer&type=principales&guide=1"],
      ["Changer une question posée aux opticiens", "Formulaires", "/espace/admin/guide/faire?quoi=modifier&objet=question"],
      ["Dire à Miya comment marche une plateforme", "La norme", "/espace/admin/guide/faire?quoi=modifier&objet=fiche"],
      ["Comprendre pourquoi Miya s’est trompée", "Essais & activité", "/espace/missions"],
      ["Changer l’abonnement d’un magasin", "Clients", "/espace/admin/guide/faire?quoi=modifier&objet=client"],
      ["Voir ce que Miya dépense", "Consommation IA", "/espace/admin/consommation"],
    ],
    pas: [
      { id: "fiche", texte: "Remplir la fiche d’un premier logiciel ou d’une plateforme", href: "/espace/admin/former" },
      { id: "action", texte: "Apprendre une première action à Miya", href: "/espace/admin/taches?action=creer&guide=1" },
      { id: "essai", texte: "La tester sur le magasin de test", href: "/espace/admin/taches" },
      { id: "parcours", texte: "Relier les actions dans un parcours", href: "/espace/admin/taches?action=creer&type=principales&guide=1" },
      { id: "publier", texte: "Publier, puis regarder un dossier avancer", href: "/espace/missions" },
    ],
  },
  opticien: {
    adresse: "/espace/guide",
    chapo: "Miya fait les démarches, vous gardez la main. Voici comment lui confier un dossier et régler sa façon de travailler.",
    envies: [
      ["Confier un dossier à Miya", "Nouvelle vente", "/espace/vente?guide=1"],
      ["Voir ce qui m’attend aujourd’hui", "À traiter", "/espace/a-traiter"],
      ["Retrouver un dossier", "Dossiers", "/espace/dossiers"],
      ["Changer un mot de passe de site", "Sites et accès", "/espace/acces?guide=1"],
      ["Décider ce que Miya fait seule", "Ce que Miya sait", "/espace/connaissances?guide=1"],
      ["Changer le délai avant que Miya commence", "Paramètres", "/espace/reglages?guide=1"],
      ["Brancher l’ordinateur du magasin", "Robot du magasin", "/espace/robot"],
      ["Poser une question à l’équipe Miya", "Support", "/espace/support"],
    ],
    pas: [
      { id: "sites", texte: "Ajouter vos sites et vos mots de passe", href: "/espace/acces?guide=1" },
      { id: "reponses", texte: "Répondre aux questions sur votre façon de travailler", href: "/espace/connaissances?guide=1" },
      { id: "robot", texte: "Connecter l’ordinateur du magasin", href: "/espace/robot" },
      { id: "vente", texte: "Confier un premier dossier", href: "/espace/vente?guide=1" },
      { id: "traiter", texte: "Regarder ce qui vous attend dans À traiter", href: "/espace/a-traiter" },
    ],
  },
};
