import "server-only";

// Lecture de la liste des champs de la fiche du dossier, côté site (table `champs_dossier`). Le code est dans
// lib/champs-dossier-lecture.ts, que le robot lit aussi. Tout marche AVANT la migration : les 12 champs d'origine.
export { COLONNES_CHAMPS_DOSSIER, champsActifs, lireChampsDossier, type ListeChamps } from "./champs-dossier-lecture";
