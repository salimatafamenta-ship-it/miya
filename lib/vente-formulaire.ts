// Écran « Nouvelle vente » : les rubriques, leurs sous-pages et chaque champ, avec un identifiant stable et lisible
// (« client.nom », « mutuelle.organisme »…). Chaque champ de l'écran passe par ce registre et par le même composant
// d'habillage (app/espace/vente/ChampVente.tsx : libellé, aide, champ). Un éditeur de formulaires pourra ensuite
// masquer, renommer, réordonner ou ajouter des champs par cet identifiant, sans changer les noms envoyés au serveur
// (`noms`, contrat de docs/nouvelle-vente-processus.md). Un identifiant ne se renomme jamais : on en ajoute un autre.
// Fonctions pures, partagées par l'écran et les tests.
import { TYPES_PIECE_VENTE } from "./vente";

/** Les rubriques dans l'ordre du cahier : « Où en est le dossier ? », puis les six rubriques ; le mode « Plusieurs dossiers » à part. `court` : libellé des pastilles. */
export const RUBRIQUES_VENTE = [
  { id: "depart", numero: 0, titre: "Où en est le dossier ?", court: "Où en est le dossier ?", ecran: "un", pages: [{ id: "depart.choix", titre: "Où en est le dossier ?" }] },
  { id: "documents", numero: 1, titre: "Documents", court: "Documents", ecran: "un", pages: [{ id: "documents.pieces", titre: "Pièces" }] },
  { id: "client", numero: 2, titre: "Client et visite", court: "Client", ecran: "un", pages: [
    { id: "client.identite", titre: "Identité" }, { id: "client.visite", titre: "Assurance et visite" }] },
  { id: "mutuelle", numero: 3, titre: "Mutuelle et prise en charge", court: "Mutuelle", ecran: "un", pages: [
    { id: "mutuelle.organisme", titre: "Financement et organisme" }, { id: "mutuelle.existant", titre: "Ce qui est déjà fait" },
    { id: "mutuelle.exceptions", titre: "Exceptions pour cette vente" }] },
  { id: "equipement", numero: 4, titre: "Équipement", court: "Équipement", ecran: "un", pages: [
    { id: "equipement.type", titre: "Équipement" }, { id: "equipement.ordonnance", titre: "Ordonnance" }, { id: "equipement.articles", titre: "Articles" }] },
  { id: "apres_accord", numero: 5, titre: "Après l’accord", court: "Après l’accord", ecran: "un", pages: [
    { id: "apres_accord.commande", titre: "Commande" }, { id: "apres_accord.suite", titre: "Facturation et suite" }] },
  { id: "recapitulatif", numero: 6, titre: "Récapitulatif et lancement", court: "Récapitulatif", ecran: "un", pages: [{ id: "recapitulatif.lancement", titre: "Récapitulatif" }] },
  { id: "lot", numero: 0, titre: "Plusieurs dossiers", court: "Plusieurs dossiers", ecran: "lot", pages: [{ id: "lot.communs", titre: "Réglages du lot" }, { id: "lot.lignes", titre: "Une ligne par dossier" }] },
] as const;

export type IdRubrique = (typeof RUBRIQUES_VENTE)[number]["id"];
export type IdPage = (typeof RUBRIQUES_VENTE)[number]["pages"][number]["id"];

type DefChamp = {
  page: IdPage;
  /** Noms envoyés au serveur (contrat). « * » remplace une partie variable (ex. une paire de verres). */
  noms: readonly string[];
  libelle: string;
  aide?: string;
};

/** Tous les champs de l'écran, dans l'ordre d'affichage. */
export const CHAMPS_VENTE = {
  // Où en est le dossier ?
  "depart.choix": { page: "depart.choix", noms: ["choix"], libelle: "Où en est le dossier ?",
    aide: "Une seule question : Miya reprend là où vous en êtes, sans refaire ce qui est déjà fait dans votre logiciel." },
  "depart.commande_partie": { page: "depart.choix", noms: ["commande_partie"], libelle: "La commande est-elle déjà partie ?",
    aide: "En cas de doute, Miya consulte le fournisseur avant tout nouvel envoi." },
  "depart.demandes": { page: "depart.choix", noms: ["point_information_*", "point_document_*"], libelle: "Demandé pour ce point de départ",
    aide: "Réglé dans Miya pour ce départ : sans ce qui est requis, le dossier n’est pas créé." },
  "depart.cas_particuliers": { page: "depart.choix", noms: [], libelle: "Cas particuliers" },

  // 1. Documents
  "documents.pieces": { page: "documents.pieces", noms: ["pieces", "pieces_type"], libelle: "Pièces du dossier",
    aide: "Vous pouvez les déposer avant de saisir le nom du client. Le type proposé se corrige ; une pièce non reconnue reste à classer (« Autre »)." },
  "documents.ordonnance_lunettes": { page: "documents.pieces", noms: ["ordonnance_lunettes"], libelle: "Ordonnance lunettes" },
  "documents.ordonnance_lentilles": { page: "documents.pieces", noms: ["ordonnance_lentilles"], libelle: "Ordonnance lentilles",
    aide: "Rangée dans le sous-dossier lentilles." },

  // 2. Client et visite
  "client.nom": { page: "client.identite", noms: ["nom"], libelle: "Nom" },
  "client.prenom": { page: "client.identite", noms: ["prenom"], libelle: "Prénom" },
  "client.naissance": { page: "client.identite", noms: ["naissance"], libelle: "Date de naissance" },
  "client.telephone": { page: "client.identite", noms: ["telephone"], libelle: "Téléphone" },
  "client.email": { page: "client.identite", noms: ["email"], libelle: "E-mail", aide: "Facultatif." },
  "client.adresse": { page: "client.identite", noms: ["adresse"], libelle: "Adresse", aide: "Si utile." },
  "client.assure": { page: "client.visite", noms: ["assure"], libelle: "Assuré principal", aide: "Seulement s’il est différent du client." },
  "client.adherent": { page: "client.visite", noms: ["adherent"], libelle: "N° d’adhérent" },
  "client.numero_client": { page: "client.visite", noms: ["numero_client"], libelle: "N° client du logiciel" },
  "visite.choix": { page: "client.visite", noms: ["visite"], libelle: "Visite dans le logiciel",
    aide: "Sans consigne, Miya reprend le travail existant, sinon crée la visite nécessaire. Les visites antérieures sont préservées." },
  "visite.reference": { page: "client.visite", noms: ["visite_reference"], libelle: "Visite ou devis à reprendre", aide: "Date, numéro ou description." },

  // 3. Mutuelle et prise en charge
  "mutuelle.couverture": { page: "mutuelle.organisme", noms: ["couverture"], libelle: "Financement" },
  "mutuelle.rechercher_garanties": { page: "mutuelle.organisme", noms: ["rechercher_garanties"], libelle: "Miya doit-elle rechercher les garanties de la mutuelle ?" },
  "mutuelle.apres_garanties": { page: "mutuelle.organisme", noms: ["apres_garanties"], libelle: "Une fois les garanties obtenues, que doit faire Miya ?" },
  "mutuelle.organisme": { page: "mutuelle.organisme", noms: ["mutuelle"], libelle: "Mutuelle",
    aide: "Le nom lu sur la carte. Les mutuelles de votre magasin sont proposées en premier." },
  "mutuelle.plateforme": { page: "mutuelle.organisme", noms: ["plateforme"], libelle: "Plateforme de tiers payant",
    aide: "En cas de doute : « Je ne sais pas / À identifier ». Miya lit la plateforme sur la carte ; sinon elle va sur le site de la mutuelle si vous avez son accès dans « Sites & accès »." },
  "mutuelle.plateforme_autre": { page: "mutuelle.organisme", noms: ["plateforme_autre"], libelle: "Nom de la plateforme lu sur la carte",
    aide: "Miya va sur cette plateforme si vous avez son accès dans « Sites & accès »." },
  "mutuelle.reseau": { page: "mutuelle.organisme", noms: ["reseau"], libelle: "Réseau de soins", aide: "Distinct de la plateforme." },
  "mutuelle2.organisme": { page: "mutuelle.organisme", noms: ["mutuelle2"], libelle: "Deuxième mutuelle",
    aide: "Deux cartes ne font pas deux ventes." },
  "mutuelle2.plateforme": { page: "mutuelle.organisme", noms: ["plateforme2"], libelle: "Plateforme de la deuxième mutuelle" },
  "mutuelle2.adherent": { page: "mutuelle.organisme", noms: ["adherent2"], libelle: "N° d’adhérent (deuxième mutuelle)" },
  "demande.reference": { page: "mutuelle.existant", noms: ["pec_reference"], libelle: "Référence de la demande" },
  "demande.date": { page: "mutuelle.existant", noms: ["pec_date"], libelle: "Date de la demande" },
  "accord.montant": { page: "mutuelle.existant", noms: ["accord_montant"], libelle: "Montant accordé (€)" },
  "accord.date": { page: "mutuelle.existant", noms: ["accord_date"], libelle: "Date de l’accord" },
  "accord.validite": { page: "mutuelle.existant", noms: ["accord_validite"], libelle: "Accord valable jusqu’au" },
  "facture.numero": { page: "mutuelle.existant", noms: ["facture_numero"], libelle: "N° de facture" },
  "facture.date": { page: "mutuelle.existant", noms: ["facture_date"], libelle: "Date de la facture" },
  "facture.envoyee": { page: "mutuelle.existant", noms: ["facture_envoyee"], libelle: "Facture envoyée à la mutuelle ?" },
  "exception.rac": { page: "mutuelle.exceptions", noms: ["exception_rac"], libelle: "Plafond de reste à charge (%)" },
  "exception.budget": { page: "mutuelle.exceptions", noms: ["exception_budget"], libelle: "Budget du devis (€)" },
  "exception.valider_avant_envoi": { page: "mutuelle.exceptions", noms: ["valider_avant_envoi"], libelle: "Validation avant envoi",
    aide: "Pour cette vente, Miya prépare et vous demande de valider avant chaque envoi." },

  // 4. Équipement
  "equipement.type": { page: "equipement.type", noms: ["type"], libelle: "Équipement principal" },
  "equipement.type_optique": { page: "equipement.type", noms: ["type_optique"], libelle: "Type de dossier lunettes" },
  "equipement.avec_lentilles": { page: "equipement.type", noms: ["avec_lentilles"], libelle: "Ajouter un sous-dossier lentilles",
    aide: "Un dossier lié et indépendant pour les lentilles du même client." },
  "equipement.details": { page: "equipement.type", noms: ["equipements"], libelle: "Précisions" },
  "equipement.articles": { page: "equipement.type", noms: ["articles"], libelle: "Choix des articles",
    aide: "Vous pouvez préciser les articles même si vous commandez vous-même." },
  "correction.mesures": { page: "equipement.ordonnance", noms: ["od_sphere", "od_cylindre", "od_axe", "od_addition", "og_sphere", "og_cylindre", "og_axe", "og_addition"],
    libelle: "Correction", aide: "Facultatif : Miya la lit sur l’ordonnance jointe ou sur la visite du logiciel. La sphère est demandée dès qu’une mesure est saisie." },
  "ordonnance.date": { page: "equipement.ordonnance", noms: ["ordonnance_date"], libelle: "Date de l’ordonnance" },
  "ordonnance.prescripteur": { page: "equipement.ordonnance", noms: ["prescripteur"], libelle: "Prescripteur" },
  "monture.designation": { page: "equipement.articles", noms: ["monture"], libelle: "Monture", aide: "Marque, référence, couleur…" },
  "monture.prix": { page: "equipement.articles", noms: ["prix_monture"], libelle: "Prix de la monture (€)" },
  "verres.designation": { page: "equipement.articles", noms: ["verres"], libelle: "Verres" },
  "verres.verrier": { page: "equipement.articles", noms: ["verrier"], libelle: "Verrier" },
  "verres.transition": { page: "equipement.articles", noms: ["transition"], libelle: "Transition" },
  "verres.couleur": { page: "equipement.articles", noms: ["couleur"], libelle: "Couleur de transition" },
  "lentilles.od": { page: "equipement.articles", noms: ["lentilles_od"], libelle: "Lentille OD" },
  "lentilles.og": { page: "equipement.articles", noms: ["lentilles_og"], libelle: "Lentille OG" },
  "lentilles.boites": { page: "equipement.articles", noms: ["lentilles_boites"], libelle: "Nombre de boîtes" },

  // 5. Après l'accord
  "commande.responsable": { page: "apres_accord.commande", noms: ["responsable_verres"], libelle: "Qui commande ?" },
  "commande.paires": { page: "apres_accord.commande", noms: ["paire"], libelle: "Paires à commander par Miya" },
  "paire.mesures": { page: "apres_accord.commande", noms: ["paire_*_od_sphere", "paire_*_od_cylindre", "paire_*_od_axe", "paire_*_od_addition", "paire_*_og_sphere", "paire_*_og_cylindre", "paire_*_og_axe", "paire_*_og_addition"],
    libelle: "Correction de la paire" },
  "paire.transition": { page: "apres_accord.commande", noms: ["paire_*_transition"], libelle: "Transition" },
  "paire.couleur": { page: "apres_accord.commande", noms: ["paire_*_couleur"], libelle: "Couleur de transition" },
  "paire.antireflet": { page: "apres_accord.commande", noms: ["paire_*_antireflet"], libelle: "Antireflet" },
  "paire.instructions": { page: "apres_accord.commande", noms: ["paire_*_instructions"], libelle: "Instructions particulières" },
  "commande.correction_autorisee": { page: "apres_accord.commande", noms: ["correction_autorisee"], libelle: "Je confirme mon autorisation professionnelle pour ces corrections." },
  "commande.fournisseur": { page: "apres_accord.commande", noms: ["commande_fournisseur"], libelle: "Fournisseur" },
  "commande.reference": { page: "apres_accord.commande", noms: ["commande_reference"], libelle: "Référence de commande" },
  "commande.date": { page: "apres_accord.commande", noms: ["commande_date"], libelle: "Date de commande" },
  "commande.livraison": { page: "apres_accord.commande", noms: ["commande_livraison"], libelle: "Livraison prévue" },
  "commande.reprise": { page: "apres_accord.commande", noms: ["commande_reprise"], libelle: "Reprendre la commande à…", aide: "L’événement qui débloque la commande." },
  "commande.consignes": { page: "apres_accord.commande", noms: ["commande_consignes"], libelle: "Consignes de commande",
    aide: "Fournisseur, canal, montage, adresse de livraison autorisée…" },
  "classement.quand": { page: "apres_accord.suite", noms: ["classement"], libelle: "Quand classer dans « À facturer » ?", aide: "Le classement n’émet pas de facture." },
  "classement.valeur": { page: "apres_accord.suite", noms: ["classement_valeur"], libelle: "Précision du classement" },
  "devis.signe": { page: "apres_accord.suite", noms: ["devis_signe"], libelle: "Le devis signé est-il exigé pour facturer ?" },
  "devis.etat": { page: "apres_accord.suite", noms: ["devis_etat"], libelle: "État du devis" },
  "suite.facture": { page: "apres_accord.suite", noms: ["suite_facture"], libelle: "Émission de la facture" },
  "suite.envoi_mutuelle": { page: "apres_accord.suite", noms: ["suite_envoi_mutuelle"], libelle: "Transmission à la mutuelle" },
  "suite.teletransmission": { page: "apres_accord.suite", noms: ["suite_teletransmission"], libelle: "Télétransmission Sécu" },
  "suite.paiements": { page: "apres_accord.suite", noms: ["suite_paiements"], libelle: "Suivi des paiements" },

  // 6. Récapitulatif et lancement
  "lancement.debut": { page: "recapitulatif.lancement", noms: ["debut"], libelle: "Début souhaité" },
  "lancement.debut_valeur": { page: "recapitulatif.lancement", noms: ["debut_valeur"], libelle: "Date et heure, ou événement" },
  "lancement.priorite": { page: "recapitulatif.lancement", noms: ["priorite"], libelle: "Priorité", aide: "La priorité ne change aucune autorisation." },
  "lancement.notes": { page: "recapitulatif.lancement", noms: ["notes"], libelle: "Notes pour Miya",
    aide: "Facultatives, pour les particularités : les choix du formulaire fonctionnent sans note." },
  "lancement.mode": { page: "recapitulatif.lancement", noms: ["mode"], libelle: "Que doit faire Miya maintenant ?" },

  // Plusieurs dossiers : réglages communs au lot, puis une ligne par dossier
  "lot.choix": { page: "lot.communs", noms: ["choix"], libelle: "Où en sont ces dossiers ?" },
  "lot.commande_partie": { page: "lot.communs", noms: ["commande_partie"], libelle: "La commande est-elle déjà partie ?" },
  "lot.couverture": { page: "lot.communs", noms: ["couverture"], libelle: "Financement" },
  "lot.responsable": { page: "lot.communs", noms: ["responsable_verres"], libelle: "Qui commande les verres ?" },
  "lot.rechercher_garanties": { page: "lot.communs", noms: ["rechercher_garanties"], libelle: "Miya doit-elle rechercher les garanties de la mutuelle ?" },
  "lot.apres_garanties": { page: "lot.communs", noms: ["apres_garanties"], libelle: "Une fois les garanties obtenues, que doit faire Miya ?" },
  "lot.antireflet": { page: "lot.communs", noms: ["paire_ordonnance_antireflet"], libelle: "Antireflet des verres",
    aide: "Pour les verres que Miya commande, sur l’ordonnance de chaque ligne. Rien n’est choisi à votre place." },
  "lot.transition": { page: "lot.communs", noms: ["paire_ordonnance_transition"], libelle: "Verres à teinte variable (transition)" },
  "lot.couleur": { page: "lot.communs", noms: ["paire_ordonnance_couleur"], libelle: "Couleur de transition" },
  "lot.beneficiaire": { page: "lot.lignes", noms: ["titre"], libelle: "Bénéficiaire", aide: "NOM Prénom" },
  "lot.equipement": { page: "lot.lignes", noms: ["type"], libelle: "Équipement" },
  "lot.mutuelle": { page: "lot.lignes", noms: ["mutuelle"], libelle: "Mutuelle" },
  "lot.plateforme": { page: "lot.lignes", noms: ["plateforme"], libelle: "Plateforme" },
  "lot.plateforme_autre": { page: "lot.lignes", noms: ["plateforme_autre"], libelle: "Nom lu sur la carte" },
  "lot.telephone": { page: "lot.lignes", noms: ["telephone"], libelle: "Téléphone", aide: "Demandé par ce point de départ." },
  "lot.notes": { page: "lot.lignes", noms: ["notes"], libelle: "Notes pour Miya", aide: "Pour ce dossier seulement." },
  "lot.pieces": { page: "lot.lignes", noms: ["pieces", "pieces_type"], libelle: "Pièces de ce dossier" },
  "lot.mode": { page: "lot.lignes", noms: ["mode"], libelle: "Que doit faire Miya pour les dossiers prêts ?" },
} as const satisfies Record<string, DefChamp>;

export type IdChamp = keyof typeof CHAMPS_VENTE;
export const champVente = (id: IdChamp): DefChamp => CHAMPS_VENTE[id];
export const IDS_CHAMPS = Object.keys(CHAMPS_VENTE) as IdChamp[];

/** La rubrique d'une sous-page. */
export function rubriqueDePage(page: IdPage) {
  return RUBRIQUES_VENTE.find((r) => r.pages.some((p) => p.id === page))!;
}

/** Numéro affiché d'une sous-page : « 3 » pour une rubrique d'une seule page, « 3.2 » sinon. */
export function numeroDePage(page: IdPage): string {
  const r = rubriqueDePage(page);
  if (r.pages.length === 1) return String(r.numero);
  return `${r.numero}.${r.pages.findIndex((p) => p.id === page) + 1}`;
}

/** Choix de « Où en est le dossier ? » pour lesquels quelque chose existe déjà (demande, accord, commande, facture). */
const AVEC_EXISTANT = ["pec_envoyee", "accord_recu", "commande", "facturer", "facture"];

/**
 * Les sous-pages proposées pour cette vente, dans l'ordre : seulement les rubriques utiles au point de départ.
 * Une estimation n'a pas d'« Après l'accord » ; une facture déjà émise n'a plus de commande à régler.
 */
export function pagesVisibles(v: { choix: string }): IdPage[] {
  const pages: IdPage[] = [];
  for (const r of RUBRIQUES_VENTE) {
    if (r.ecran !== "un") continue;
    for (const p of r.pages) {
      if (p.id === "mutuelle.existant" && !AVEC_EXISTANT.includes(v.choix)) continue;
      if (r.id === "apres_accord" && v.choix === "devis") continue;
      if (p.id === "apres_accord.commande" && v.choix === "facture") continue;
      pages.push(p.id);
    }
  }
  return pages;
}

/** Ce qui existe déjà selon le point de départ : quelles parties de « Ce qui est déjà fait » montrer. */
export function existantDuChoix(choix: string, commandePartie = "") {
  return {
    demande: ["pec_envoyee", "accord_recu"].includes(choix),
    accord: ["accord_recu", "commande", "facturer"].includes(choix),
    facture: choix === "facture",
    commande: choix === "commande" && commandePartie === "oui",
  };
}

/**
 * Type proposé pour une pièce d'après le nom du fichier (toujours corrigeable par l'opticien). Une pièce que rien ne
 * permet de reconnaître est proposée comme ordonnance si aucune n'a encore été déposée, sinon « Autre ».
 */
export function typePieceDevine(nom: string, dejaOrdonnance: boolean): (typeof TYPES_PIECE_VENTE)[number] {
  const n = nom.toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/ordo|prescri/.test(n)) return /lentille/.test(n) ? "Ordonnance lentilles" : "Ordonnance lunettes";
  if (/c2s|css|cmu/.test(n)) return "Attestation C2S";
  if (/vitale/.test(n)) return "Attestation Vitale";
  if (/garantie/.test(n)) return "Tableau de garanties";
  if (/mutuel|tiers|carte/.test(n)) return "Carte mutuelle";
  if (/devis/.test(n)) return /sign/.test(n) ? "Devis signé" : "Devis";
  if (/accord|pec/.test(n)) return "Accord PEC";
  if (/livraison/.test(n)) return "Bon de livraison";
  if (/commande/.test(n)) return "Justificatif de commande";
  if (/decompte/.test(n)) return "Décompte";
  if (/facture/.test(n)) return "Facture";
  return dejaOrdonnance ? "Autre" : "Ordonnance lunettes";
}
