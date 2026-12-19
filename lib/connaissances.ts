// Ce que Miya doit savoir du magasin. Le strict nécessaire est demandé à l'inscription (questionnaire
// d'accueil) ; tout le reste est demandé AU BON MOMENT : la première fois qu'une tâche touche un sujet
// (ex. première PEC Almerys, première commande chez Essilor), une fenêtre s'ouvre avec ses questions.
// Rien n'est jamais redemandé. Réponses rangées dans magasins.parametres.connaissances[id].

import type { Question } from "./questionnaire";
import { MAILS_TYPES } from "./mails-types";

export type Sujet = { id: string; titre: string; icone: string; pourquoi: string; questions: Question[] };

const choix = (id: string, label: string, options: string[], aide?: string): Question => ({ id, label, type: "choix", options, aide });
const texte = (id: string, label: string, aide?: string): Question => ({ id, label, type: "textarea", aide });
const ligne = (id: string, label: string, aide?: string): Question => ({ id, label, type: "text", aide });
const nombre = (id: string, label: string, aide?: string): Question => ({ id, label, type: "number", aide });
const multi = (id: string, label: string, options: string[], aide?: string): Question => ({ id, label, type: "multi", options, autre: true, aide });
/** La question de fin de chaque sujet : ce qu'on n'a pas pensé à demander. */
const habitude = (sujet: string): Question => texte(`${sujet}.habitudes`, "Une habitude ou une règle maison à connaître sur ce sujet ?", "Facultatif");

const AUTONOMIE = ["Miya le fait seule", "Miya prépare, je valide", "Jamais Miya"];
const PROPOSITION = ["Toujours inclus", "Proposé au client", "Jamais"];

// --------------------------------------------------------------------------- Plateformes de tiers payant
export const PLATEFORMES = [
  "Almerys", "Viamedis", "Korelio", "Santéclair", "Kalixia", "Itelis", "Sévéane", "Carte Blanche", "Actil",
  "SP Santé", "Oxantis / Harmonie", "Istya", "Alan", "AXA", "AG2R La Mondiale", "Ociane / Matmut", "CGRM", "Génération", "Sogarep",
];
// --------------------------------------------------------------------------- Verriers
export const VERRIERS = [
  "Essilor", "Novacel", "Hoya", "Zeiss", "BBGR", "Optieyes / OMZ", "Ophtalmic", "Mega Optic", "Shamir", "Rodenstock",
  "Nikon", "Digital Vision", "Mont Royal", "Hephilens",
];

/** Ce que chaque plateforme demande pour payer (règles de base, l'opticien peut corriger). */
export const FACTURATION_PLATEFORMES: Record<string, string> = {
  almerys: "Par e-mail : facture + accord de prise en charge + ordonnance.",
  cgrm: "Sur le portail : bon de livraison, numéro de facture et date de facture.",
  generation: "Facture + ordonnance, avec le numéro et la date de facture.",
};
const PAR_DEFAUT_PORTAIL = "Sur le portail : numéro de facture et date de facture.";
export const facturationPlateforme = (id: string) => FACTURATION_PLATEFORMES[id] ?? PAR_DEFAUT_PORTAIL;

export const slug = (nom: string) =>
  nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const trouver = (liste: string[], libre: string) => liste.find((p) => libre.toLowerCase().includes(p.toLowerCase().split(/[ /]/)[0]));
export const plateformeDepuis = (libre: string) => trouver(PLATEFORMES, libre);
export const verrierDepuis = (libre: string) => trouver(VERRIERS, libre);

/** Réponses possibles des cartes plateformes (mêmes listes pour la créatrice et pour le magasin). */
export const OPTIONS_PLATEFORME = {
  canal: ["Sur son site (portail)", "Depuis mon logiciel (PEC électronique)", "Par email", "Je ne l'utilise pas"],
  simulation: ["Oui, toujours", "Non", "Seulement si je n'ai pas le tableau de garanties"],
  reglement: ["Automatiquement après télétransmission", "En déposant la facture sur le portail", "En envoyant la facture par email", "Autre"],
} as const;
/** Questions facultatives d'une carte plateforme (ne bloquent pas « connu »). */
export const QUESTIONS_FACULTATIVES = [".habitudes", ".email_pec"];

export function sujetPlateforme(nom: string): Sujet {
  const s = `plateforme-${slug(nom)}`;
  return {
    id: `plateforme:${slug(nom)}`, titre: `Première fois avec ${nom}`, icone: "ShieldPlus",
    pourquoi: `Pour faire vos prises en charge ${nom} exactement comme vous.`,
    questions: [
      choix(`${s}.canal`, `Comment faites-vous une prise en charge ${nom} ?`, [...OPTIONS_PLATEFORME.canal]),
      ligne(`${s}.email_pec`, "Adresse e-mail pour les prises en charge (si par e-mail)", "Facultatif"),
      choix(`${s}.simulation`, "Faites-vous d'abord une simulation (devis) sur la plateforme ?", [...OPTIONS_PLATEFORME.simulation]),
      texte(`${s}.verriers_imposes`, "Verriers ou marques imposés par ce réseau ?", "ex. uniquement Novacel"),
      choix(`${s}.reglement`, "Comment êtes-vous payé de la part mutuelle ?", [...OPTIONS_PLATEFORME.reglement]),
      texte(`${s}.pieces`, "Pièces à joindre sur cette plateforme ?", "ex. ordonnance, devis signé, carte mutuelle"),
      texte(`${s}.facturation`, "Pour être payé : que faut-il envoyer après la facture, et comment ?", "ex. portail : n° et date de facture ; e-mail : facture + accord + ordonnance"),
      habitude(s),
    ],
  };
}

function sujetVerrier(nom: string): Sujet {
  const s = `verrier-${slug(nom)}`;
  return {
    id: `verrier:${slug(nom)}`, titre: `Première commande chez ${nom}`, icone: "Microscope",
    pourquoi: `Pour commander chez ${nom} comme vous le faites.`,
    questions: [
      choix(`${s}.canal`, `Comment commandez-vous chez ${nom} ?`, ["Depuis mon logiciel (EDI)", "Sur leur site", "Par email", "Par téléphone / commercial", "Je ne commande pas chez eux"]),
      ligne(`${s}.compte`, "N° de compte client chez ce verrier", "Facultatif"),
      texte(`${s}.prix`, "Grille de prix négociée ou remise habituelle ?", "Facultatif — sert à contrôler leurs factures"),
      choix(`${s}.controle_facture`, "Contrôler leurs factures avec vos commandes ?", ["Oui", "Non"]),
      habitude(s),
    ],
  };
}

export const SUJETS: Sujet[] = [
  // ------------------------------------------------------------------------- Organisation du magasin
  {
    id: "magasin:organisation", titre: "Votre magasin et votre équipe", icone: "Store",
    pourquoi: "Pour connaître l'équipe, les horaires et le volume du magasin.",
    questions: [
      ligne("orga.societe", "Dénomination exacte de la société (celle des factures)"),
      choix("orga.structure", "Organisation de l'entreprise", ["Indépendant", "Franchise / enseigne", "Groupement / coopérative", "Plusieurs magasins en propre"]),
      nombre("orga.magasins", "Nombre de magasins"),
      nombre("orga.effectif", "Nombre de personnes dans la structure"),
      texte("orga.societes_liees", "Autres sociétés liées (holding, centrale d'achat, autre magasin) et ce qu'elles paient", "Facultatif"),
      ligne("orga.reseau", "Réseau ou enseigne", "Facultatif"),
      ligne("orga.cpam", "Caisse primaire de rattachement des lots de télétransmission"),
      texte("orga.horaires", "Horaires, jour par jour", "ex. lundi fermé ; mardi-samedi 10h-19h"),
      texte("orga.volume", "Volume par mois : dossiers lunettes, lentilles, C2S, ventes sans tiers payant", "Une estimation suffit"),
      texte("orga.equipe", "L'équipe : prénom et rôle de chacun", "ex. Salimata (opticienne, gérante), Ahmed (vendeur)"),
      texte("orga.consignes", "Qui peut donner des consignes à Miya ?"),
      choix("orga.ton", "Ton des échanges avec Miya", ["Tutoiement, simple", "Vouvoiement", "Peu importe"]),
      choix("orga.vocal", "Vous préférez échanger", ["À l'écrit", "Par messages vocaux", "Les deux"]),
      habitude("orga"),
    ],
  },
  // ------------------------------------------------------------------------- Logiciel
  {
    id: "logiciel:usage", titre: "Votre logiciel au quotidien", icone: "Monitor",
    pourquoi: "Pour utiliser votre logiciel comme votre équipe.",
    questions: [
      ligne("logiciel.version", "Version ou offre du logiciel (si connue)"),
      nombre("logiciel.depuis", "Depuis combien d'années l'utilisez-vous ?"),
      nombre("logiciel.postes", "Nombre de postes qui l'utilisent"),
      choix("logiciel.multisession", "Deux personnes peuvent-elles être connectées en même temps avec des utilisateurs différents ?", ["Oui", "Non", "Je ne sais pas"]),
      texte("logiciel.mdp_fonction", "Actions qui demandent un mot de passe de fonction", "ex. avoir, remise au-delà de 20 %"),
      multi("logiciel.modules", "Modules actifs", ["PEC électronique", "Télétransmission", "SCOR", "Commandes EDI verriers", "Stock", "SMS", "Statistiques"]),
      choix("logiciel.lecteur_vitale", "Lecteur de carte Vitale", ["Oui, sur ce poste", "Oui, sur un autre poste", "Non"]),
      choix("logiciel.cps", "Carte du professionnel de santé", ["Carte CPS physique", "e-CPS (application)", "Aucune pour l'instant"]),
      ligne("logiciel.support", "Contact du support de l'éditeur (téléphone / email)"),
      multi("logiciel.hors_logiciel", "Ce que vous faites EN DEHORS du logiciel", ["Demandes de prise en charge", "Commandes de verres", "Suivi des paiements", "Relances", "Stock", "Encaissement"]),
      texte("logiciel.etapes_facultatives", "Ce qui n'est PAS obligatoire chez vous pour passer à l'étape suivante", "ex. le devis signé avant la commande"),
      choix("logiciel.codes_maison", "Codes articles maison dans le logiciel ?", ["Oui", "Non"]),
      choix("logiciel.verres_stock", "Pour les verres, le plus souvent", ["Commandés au verrier pour chaque client", "Pris dans mon stock (verres de stock)", "Les deux"]),
      texte("logiciel.raccourcis", "Étapes que vous sautez souvent, ou exceptions que Miya doit accepter"),
      habitude("logiciel"),
    ],
  },
  // ------------------------------------------------------------------------- Pièces et dossiers
  {
    id: "tache:pieces", titre: "Vos pièces et vos dossiers", icone: "FolderOpen",
    pourquoi: "Pour recevoir, nommer et ranger les documents comme vous.",
    questions: [
      multi("pieces.demandees", "Pièces demandées au client", ["Ordonnance", "Carte mutuelle", "Carte Vitale / attestation", "Pièce d'identité", "Tableau de garanties"]),
      choix("pieces.numerisation", "Comment numérisez-vous ?", ["Scanner", "Photo au téléphone", "Le client envoie par email", "Plusieurs façons"]),
      choix("pieces.transmission", "Comment Miya reçoit-elle un nouveau dossier ?", ["Nouvelle vente dans Miya", "Dossier de dépôt sur l'ordinateur", "Par email", "Plusieurs façons"]),
      choix("pieces.rangement", "Où rangez-vous les pièces ?", ["Dans la fiche client du logiciel", "Dans un dossier de l'ordinateur", "Dans un cloud (Drive, Dropbox…)", "Plusieurs endroits"]),
      ligne("pieces.chemin", "Chemin exact du dossier (si ordinateur ou cloud)", "ex. Bureau > Clients > 2026"),
      ligne("pieces.nommage", "Comment nommez-vous les fichiers ?", "Un exemple sans nom de client : « NOM prénom ordo 2026 »"),
      choix("pieces.format", "Format des documents", ["PDF", "Image (JPG)", "Peu importe"]),
      habitude("pieces"),
    ],
  },
  // ------------------------------------------------------------------------- Ordonnance
  {
    id: "tache:ordonnance", titre: "Contrôles de l'ordonnance", icone: "Eye",
    pourquoi: "Pour vérifier les ordonnances avant tout dossier, comme vous.",
    questions: [
      multi("ordo.verifs", "Ce que vous vérifiez sur l'ordonnance", ["Date", "Signature / cachet du prescripteur", "RPPS / FINESS", "Mention « ne pas adapter »", "Âge du patient", "Nom et prénom identiques à la carte"]),
      choix("ordo.delais", "Délais de renouvellement (24 mois, 12 mois si changement de vue, lentilles chaque année)", ["Miya les contrôle et me prévient", "Je les contrôle moi-même"]),
      choix("ordo.ra", "Renouvellement avec adaptation (RA)", ["Je le pratique", "Rarement", "Jamais"]),
      choix("ordo.cylindre", "Notation des cylindres dans votre logiciel", ["En négatif", "En positif", "Comme sur l'ordonnance"]),
      choix("ordo.ancienne_jointe", "En renouvellement, joignez-vous l'ancienne ordonnance ?", ["Oui, toujours", "Non"]),
      texte("ordo.rejets", "Motifs de rejet de dossier que vous avez déjà eus aux contrôles des mutuelles", "Miya les vérifiera avant d'envoyer"),
      texte("ordo.prescripteurs", "Prescripteurs fréquents (facultatif)", "Centre, ville, FINESS — accélère la saisie"),
      habitude("ordo"),
    ],
  },
  // ------------------------------------------------------------------------- Devis : verres et montures
  {
    id: "tache:devis", titre: "Vos devis : verres et montures", icone: "Glasses",
    pourquoi: "Pour proposer les bons verres et les bonnes montures, comme vous.",
    questions: [
      texte("vente.verres_unifocal", "Verres par défaut : unifocal adulte", "Verrier, gamme, indice"),
      texte("vente.verres_progressif", "Verres par défaut : progressif"),
      texte("vente.verres_progressif_premier", "Verres par défaut : progressif premier porteur"),
      texte("vente.verres_mi_distance", "Verres par défaut : mi-distance / bureau"),
      texte("vente.verres_degressif", "Verres par défaut : dégressif"),
      texte("vente.verres_enfant", "Verres par défaut : unifocal enfant"),
      texte("vente.verres_solaire", "Verres par défaut : solaire correcteur"),
      ligne("vente.indice_2", "Indice : sphère jusqu'à ±2"),
      ligne("vente.indice_2_4", "Indice : de ±2 à ±4"),
      ligne("vente.indice_4_6", "Indice : de ±4 à ±6"),
      ligne("vente.indice_6", "Indice : au-delà de ±6"),
      choix("vente.option_antireflet", "Antireflet", PROPOSITION),
      choix("vente.option_lumiere_bleue", "Filtre lumière bleue", PROPOSITION),
      choix("vente.option_photochromique", "Photochromique", PROPOSITION),
      choix("vente.option_polarisant", "Polarisant", PROPOSITION),
      choix("vente.option_teinte", "Teinte", PROPOSITION),
      texte("vente.verres_100", "Verres 100 % Santé utilisés (verrier, libellé, prix)"),
      texte("vente.monture_adulte_100", "Monture par défaut : adulte 100 % Santé"),
      texte("vente.monture_enfant_100", "Monture par défaut : enfant 100 % Santé"),
      texte("vente.monture_c2s", "Monture par défaut : C2S"),
      choix("vente.monture_saisie", "Saisie de la monture sur le devis", ["Depuis le stock (code-barre)", "Saisie manuelle", "Les deux"]),
      choix("vente.offre_100", "L'offre 100 % Santé sur le devis", ["Générée automatiquement par le logiciel", "Je la saisis moi-même"]),
      choix("vente.signature_devis", "Qui signe le devis normalisé ?", ["Le client, en magasin", "Le client, à distance (lien)", "Miya prépare, je fais signer"]),
      habitude("vente"),
    ],
  },
  // ------------------------------------------------------------------------- Prix, remboursements, simulation
  {
    id: "tache:prix", titre: "Vos prix et les remboursements", icone: "Euro",
    pourquoi: "Pour fixer les prix et annoncer le bon reste à charge.",
    questions: [
      choix("prix.politique", "Comment fixez-vous vos prix de vente ?", ["Coefficient sur le prix d'achat", "Prix conseillés du verrier", "Grilles des réseaux / mutuelles", "Au cas par cas"]),
      texte("prix.grille_verres", "Grille tarifaire de vos verres (prix de base)", "Une ligne par verre : verrier, gamme, indice, traitement, prix. Miya la complète avec ce qu'elle apprend en vous regardant."),
      nombre("prix.rac_max_pourcent", "Reste à charge maximum laissé au client (% du dossier)", "Ex. 5 : dossier de 420 € → 21 € maximum. Toujours 0 € pour un client C2S."),
      ligne("prix.monture_b_fourchette", "Panier B : prix final de la monture (minimum – maximum)", "Ex. 100 € – 135 € : jamais sous le remboursement mutuelle de la monture"),
      choix("prix.remise", "Pour arriver au prix voulu", ["Remise sur les verres", "Remise sur la monture", "Remise globale", "Au cas par cas"]),
      choix("prix.plafond", "Face au plafond de la mutuelle", ["J'ajuste le prix au plafond", "Je laisse le reste à charge au client", "Je propose une autre gamme"]),
      choix("prix.equipement_supplementaire", "Quand le client prend un équipement en plus de celui pris en charge", ["Devis séparé", "Même devis", "Offre commerciale"]),
      choix("prix.rac", "Si l'accord laisse un reste à charge", ["Miya me prévient avant tout", "Miya l'annonce au client", "J'ajuste moi-même"]),
      texte("prix.offres", "Offres commerciales et leurs conditions", "Deuxième paire, offre famille, solaire…"),
      choix("prix.simulation_quand", "Vous simulez le remboursement mutuelle", ["Toujours avant le devis", "Seulement si le client demande", "Jamais"]),
      choix("prix.tableau_garanties", "Avez-vous le tableau de garanties de la mutuelle avant le devis ?", ["Souvent", "Rarement", "Jamais"]),
      choix("prix.annonce", "Ce que vous annoncez au client", ["Le reste à charge exact", "Une estimation", "Rien avant l'accord"]),
      nombre("prix.acompte", "Acompte demandé à la commande (%)"),
      habitude("prix"),
    ],
  },
  // ------------------------------------------------------------------------- Prises en charge
  {
    id: "tache:pec", titre: "Vos prises en charge", icone: "FilePen",
    pourquoi: "Pour demander, suivre et annoncer les prises en charge comme vous.",
    questions: [
      choix("pec.moment", "Quand faites-vous la demande de prise en charge ?", ["Dès le devis, avant que le client parte", "Après, quand j'ai le temps", "Seulement si le client accepte le devis"]),
      choix("pec.adri", "À la création du dossier, vérifiez-vous les droits Sécu (ADRi : régime, caisse) ?", ["Oui, toujours", "Non", "Seulement en cas de doute"]),
      choix("pec.certifications", "Les cases « Je certifie… » des portails", ["Miya peut les cocher", "Je veux les valider moi-même"]),
      choix("pec.consentement", "Le consentement du client pour la demande", ["Je le fais toujours signer avant", "Miya doit me demander s'il est signé"]),
      multi("pec.reseaux", "De quels réseaux de soins êtes-vous partenaire ?", ["Aucun", "Kalivia", "Santéclair", "Itelis", "Carte Blanche", "Sévéane", "Optistya"], "Partenaire : Miya respecte la grille de prix et les verres du réseau"),
      texte("pec.mutuelle_plateforme", "Mutuelles et leur plateforme de tiers payant", "Une ligne par mutuelle, ex. « Helium → Viamedis ». Miya s'en sert quand la carte n'indique pas la plateforme, et complète cette liste avec vos réponses."),
      choix("docs.relance", "Document manquant (ordonnance, carte…) : Miya relance à J+2 et J+5, puis classe « Sans suite » à J+15. Qui relance-t-elle ?", ["Moi seulement (je contacte le client)", "Moi et le client (quand l'envoi de messages sera branché)"]),
      ...MAILS_TYPES.map((m) => texte(m.id, `E-mail type : ${m.titre}`, `${m.quand}. Pré-rempli avec le modèle de Miya : modifiez-le à votre goût.`)),
      choix("pec.refus", "En cas de refus", ["Miya corrige et redemande si c'est évident", "Miya me prévient, je décide"]),
      choix("pec.prevenir_client", "Quand l'accord arrive, prévenir le client ?", ["Oui, par SMS", "Oui, par email", "Non, je m'en occupe"]),
      choix("pec.suivi", "Suivi des accords en cours", ["Dans Miya", "Dans un tableau (Excel, Google Sheets)", "Dans le logiciel", "Pas de suivi"]),
      ligne("pec.suivi_lien", "Lien ou nom du tableau de suivi existant", "Facultatif"),
      habitude("pec"),
    ],
  },
  // ------------------------------------------------------------------------- Commandes
  {
    id: "tache:commande", titre: "Vos commandes de verres et lentilles", icone: "Package",
    pourquoi: "Pour commander au bon moment, chez le bon fournisseur.",
    questions: [
      choix("commande.quand", "Quand commandez-vous les verres ?", ["Dès l'accord de prise en charge", "Dès la signature du devis", "Après acompte"]),
      texte("commande.imposes", "Verriers imposés par une mutuelle ou un réseau", "ex. Novacel pour Santéclair"),
      choix("commande.detourage", "Télédétourage", ["Oui", "Non", "Selon le verrier"]),
      choix("commande.montage", "Le montage est fait", ["Au magasin", "Par le verrier", "Selon la monture"]),
      multi("commande.lentilles", "Fournisseurs de lentilles", ["Johnson & Johnson", "Alcon", "CooperVision", "Bausch + Lomb", "Ophtalmic", "Menicon", "Precilens", "LCS"]),
      choix("commande.doublon", "Avant de commander, vérifier qu'une commande n'existe pas déjà ?", ["Oui, toujours", "Non"]),
      nombre("commande.delai", "Délai moyen de livraison des verres (jours)"),
      habitude("commande"),
    ],
  },
  // ------------------------------------------------------------------------- Facturation
  {
    id: "tache:facturation", titre: "Votre facturation", icone: "Receipt",
    pourquoi: "Pour facturer et télétransmettre comme vous le faites.",
    questions: [
      choix("facture.moment", "Quand facturez-vous ?", ["À la livraison", "En fin de mois", "Dès la commande"]),
      multi("facture.vente_facturee", "Quand Miya passe-t-elle la visite en « Vente facturée » ?", ["X jours après l'accord de prise en charge", "Quand les verres sont arrivés (site du fournisseur)", "Quand je lui donne la liste des dossiers", "À la livraison au client"], "Par défaut : 7 jours après l'accord"),
      nombre("facture.jours_apres_accord", "Nombre de jours après l'accord avant de facturer", "Par défaut 7"),
      choix("facture.signature_devis", "Signature du devis normalisé", ["Lien envoyé au client (signature sur son téléphone)", "Sur tablette ou écran dans Miya, en magasin", "Envoyé à l'opticien qui fait signer", "Papier, puis scan"]),
      texte("facture.delai_fabrication", "Délai avant de facturer, selon les verres", "ex. progressifs : 10 jours"),
      choix("facture.part_mutuelle", "La part mutuelle dans le logiciel", ["Je saisis le montant de l'accord", "Elle est calculée par le logiciel"]),
      choix("facture.fse_qui", "Qui signe les feuilles de soins ?", ["Moi (opticien diplômé)", "Un autre opticien du magasin", "Peu importe"]),
      choix("facture.teletransmission", "Télétransmission", ["Dès la facture", "Une fois par jour", "Une fois par semaine"]),
      choix("facture.exemplaire", "Facture envoyée à la mutuelle", ["Pas besoin (télétransmission)", "Sur le portail", "Par email", "Par courrier"]),
      choix("facture.tampon", "Sur vos factures", ["Tampon et signature", "Signature seule", "Rien de particulier"]),
      choix("facture.hors_tp", "Client sans tiers payant", ["Facture remise au client", "Facture envoyée par email"]),
      choix("facture.avoirs", "Les avoirs", ["Miya peut les faire", "Je les fais moi-même"]),
      habitude("facture"),
    ],
  },
  // ------------------------------------------------------------------------- Paiements
  {
    id: "tache:paiements", titre: "Paiements, lettrage et relances", icone: "CreditCard",
    pourquoi: "Pour suivre ce que les mutuelles et la Sécu vous doivent.",
    questions: [
      multi("paiement.decomptes", "Vous recevez les décomptes", ["Par email", "Sur les portails", "Par courrier", "Retours Noémie dans le logiciel"]),
      choix("paiement.lettrage", "Le lettrage des parts mutuelle et Sécu", ["Miya peut lettrer les paiements exacts", "Je le fais moi-même", "Automatique (retours Noémie)"]),
      texte("paiement.tableau", "Votre suivi des paiements mutuelles contient…", "ex. date, mutuelle, montant attendu, reçu"),
      nombre("paiement.relance_jours", "Au bout de combien de jours relancer une mutuelle ?"),
      choix("paiement.relance_mode", "Relance par", ["Email", "Portail", "Téléphone", "Courrier"]),
      choix("paiement.impayes_anciens", "Impayés anciens", ["Miya les relance", "Je les gère moi-même", "On les abandonne après un délai"]),
      choix("paiement.ecart", "Écart entre le montant attendu et reçu", ["Miya me signale", "Miya relance la mutuelle"]),
      habitude("paiement"),
    ],
  },
  // ------------------------------------------------------------------------- Banque et comptable
  {
    id: "tache:compta", titre: "Banque et comptable", icone: "Landmark",
    pourquoi: "Pour préparer ce que votre comptable attend.",
    questions: [
      ligne("compta.banque", "Banque"),
      choix("compta.releves", "Relevés bancaires pour Miya", ["Export PDF / CSV que je dépose", "Accès en lecture", "Pas de relevés"]),
      ligne("compta.tpe", "Terminal de paiement / prestataire carte"),
      ligne("compta.cabinet", "Cabinet d'expert-comptable (nom, email)"),
      texte("compta.envoi_mensuel", "Ce que le comptable attend chaque mois"),
      ligne("compta.logiciel", "Logiciel ou portail du comptable", "ex. Pennylane, Dext, Tiime"),
      nombre("compta.jour_envoi", "Jour du mois d'envoi au comptable"),
      habitude("compta"),
    ],
  },
  // ------------------------------------------------------------------------- Stock
  {
    id: "tache:stock", titre: "Vos montures et votre stock", icone: "Archive",
    pourquoi: "Pour entrer les montures reçues et suivre le stock.",
    questions: [
      choix("stock.a_jour", "Le stock de montures est-il à jour dans le logiciel ?", ["Oui", "Pas vraiment"]),
      choix("stock.entree", "Entrée des montures reçues", ["Par code-barre", "Saisie manuelle", "Import du fichier fournisseur"]),
      multi("stock.fichiers", "Ce que vos fournisseurs de montures envoient", ["Bon de livraison papier", "PDF par email", "Fichier Excel / CSV"]),
      texte("stock.fournisseurs", "Vos fournisseurs de montures principaux"),
      texte("stock.reassort", "Seuils de réassort (par marque, type, genre)", "Facultatif"),
      choix("stock.inventaire", "Inventaire", ["Une fois par an", "Plusieurs fois par an", "Jamais"]),
      choix("stock.facing", "Contrôle des présentoirs à l'ouverture", ["Oui", "Non"]),
      habitude("stock"),
    ],
  },
  // ------------------------------------------------------------------------- Lentilles
  {
    id: "tache:lentilles", titre: "Vos lentilles", icone: "Circle",
    pourquoi: "Pour les devis et commandes de lentilles.",
    questions: [
      texte("lentilles.journalieres", "Lentilles par défaut : journalières"),
      texte("lentilles.mensuelles", "Lentilles par défaut : mensuelles"),
      texte("lentilles.toriques", "Lentilles par défaut : toriques"),
      texte("lentilles.multifocales", "Lentilles par défaut : multifocales"),
      ligne("lentilles.quantite", "Quantité vendue en général", "ex. 6 mois, 1 an"),
      texte("lentilles.entretien", "Produits d'entretien vendus avec (produit, prix)"),
      habitude("lentilles"),
    ],
  },
  // ------------------------------------------------------------------------- Relation client
  {
    id: "tache:relation_client", titre: "Messages à vos clients", icone: "MessageCircle",
    pourquoi: "Pour prévenir vos clients au bon moment, avec vos mots.",
    questions: [
      multi("client.messages", "Messages que Miya peut envoyer", ["Lunettes prêtes", "Suivi une semaine après", "Droits mutuelle de nouveau disponibles (1 an et 1 jour / 2 ans)", "Renouvellement des lentilles", "Rappel examen de vue", "Anniversaire"]),
      choix("client.canal_messages", "Par", ["SMS", "Email", "SMS et email"]),
      ligne("client.outil_sms", "Outil d'envoi des SMS (si vous en avez un)"),
      choix("client.consentement", "Les clients ont-ils accepté de recevoir des messages ?", ["Oui, c'est noté dans le logiciel", "Pas toujours", "Je ne sais pas"]),
      choix("client.reseaux_sociaux", "Aide de Miya pour les réseaux sociaux ?", ["Oui", "Non", "Plus tard"]),
      choix("client.fidelite", "Programme de fidélité", ["Oui", "Non"]),
      texte("client.fidelite_attentes", "Ce que Miya peut faire pour fidéliser vos clients", "Facultatif"),
      ligne("client.sans_telephone", "Client sans téléphone : que mettre sur les portails ?", "ex. le téléphone du magasin"),
      multi("client.minimum", "Le strict minimum pour créer une fiche client", ["Nom", "Prénom", "Date de naissance", "Téléphone", "Adresse", "N° de Sécurité sociale", "Mutuelle"]),
      habitude("client"),
    ],
  },
  // ------------------------------------------------------------------------- Personnel
  {
    id: "tache:personnel", titre: "Personnel et administratif", icone: "FolderArchive",
    pourquoi: "Pour les tâches administratives que vous voulez confier.",
    questions: [
      choix("personnel.absences", "Suivi des absences et congés", ["Miya peut le tenir", "Je le fais ailleurs"]),
      texte("personnel.autres", "Autres tâches administratives à confier à Miya"),
      habitude("personnel"),
    ],
  },
  // ------------------------------------------------------------------------- Autonomie
  {
    id: "tache:autonomie", titre: "Ce que Miya fait seule", icone: "CircleCheck",
    pourquoi: "Pour savoir quand Miya vous demande votre accord.",
    questions: [
      choix("auto.emails", "Lire et classer les emails", AUTONOMIE),
      choix("auto.visite", "Créer une visite dans le logiciel", AUTONOMIE),
      choix("auto.devis", "Préparer un devis", AUTONOMIE),
      choix("auto.vente", "Transformer le devis en vente", AUTONOMIE),
      choix("auto.pec", "Envoyer une demande de prise en charge", AUTONOMIE),
      choix("auto.modifier_pec", "Modifier une demande de prise en charge", AUTONOMIE),
      choix("auto.annuler_pec", "Annuler une prise en charge", AUTONOMIE),
      choix("auto.derogation", "Demander une dérogation", AUTONOMIE),
      choix("auto.valider_pec", "Valider une prise en charge accordée", AUTONOMIE),
      choix("auto.commande", "Commander les verres", AUTONOMIE),
      choix("auto.commande_lentilles", "Commander les lentilles", AUTONOMIE),
      choix("auto.relance_fournisseur", "Relancer le fournisseur", AUTONOMIE),
      choix("auto.facture", "Facturer un dossier complet", AUTONOMIE),
      choix("auto.teletransmission", "Télétransmettre", AUTONOMIE),
      choix("auto.envoi_facture", "Envoyer la facture à la mutuelle", AUTONOMIE),
      choix("auto.email_mutuelle", "Envoyer un email à une mutuelle", AUTONOMIE),
      choix("auto.relance", "Relancer un impayé", AUTONOMIE),
      choix("auto.lettrage", "Lettrer un paiement exact", AUTONOMIE),
      choix("auto.avoir", "Faire un avoir", AUTONOMIE),
      choix("auto.stock", "Entrer du stock", AUTONOMIE),
      choix("auto.poste_ouvert", "Travailler sur le poste pendant les heures d'ouverture", ["Oui", "Seulement hors heures d'ouverture"]),
      choix("auto.points", "Points de situation", ["Chaque jour", "Chaque semaine", "Seulement en cas de problème"]),
      habitude("auto"),
    ],
  },
  // ------------------------------------------------------------------------- Technique
  {
    id: "tache:technique", titre: "Postes et sécurité", icone: "MonitorCog",
    pourquoi: "Pour que Miya travaille sans gêner votre équipe.",
    questions: [
      nombre("tech.postes", "Nombre de postes informatiques"),
      nombre("tech.utilisateurs", "Nombre de personnes qui utiliseront Miya"),
      multi("tech.appareils", "Appareils utilisés", ["PC Windows", "Mac", "Tablette", "Téléphone"]),
      ligne("tech.imprimante", "Modèle de l'imprimante et du scanner"),
      texte("tech.restrictions", "Règles de sécurité ou de confidentialité à respecter"),
      ligne("tech.it", "Qui s'occupe de vos outils informatiques ?"),
      habitude("tech"),
    ],
  },
  // ------------------------------------------------------------------------- Priorités
  {
    id: "tache:priorites", titre: "Vos priorités", icone: "Star",
    pourquoi: "Pour que Miya commence par ce qui vous fait gagner le plus de temps.",
    questions: [
      texte("priorite.top3", "Les 3 tâches qui vous prennent le plus de temps"),
      texte("priorite.erreurs", "Des erreurs qui vous ont coûté de l'argent récemment ?"),
      texte("priorite.premiere_semaine", "Ce que Miya doit réussir la première semaine"),
      habitude("priorite"),
    ],
  },
  ...PLATEFORMES.map(sujetPlateforme),
  ...VERRIERS.map(sujetVerrier),
];

export const SUJET_PAR_ID = new Map(SUJETS.map((s) => [s.id, s]));
export const TOUTES_CONNAISSANCES = SUJETS.flatMap((s) => s.questions);

/** Sujets touchés par un assistant ou une mission : la première fois, leur fenêtre de questions s'ouvre. */
export function sujetsDe(ctx: { agentId?: string; typeMission?: string; plateforme?: string | null; verrier?: string | null }): string[] {
  const s = new Set<string>();
  const parAgent: Record<string, string[]> = {
    ordonnance: ["tache:ordonnance", "tache:pieces"], devis: ["tache:devis", "tache:prix", "tache:client"],
    facturation: ["tache:facturation"], prise_en_charge: ["tache:pec", "tache:prix"], commande_verres: ["tache:commande"],
    paiements: ["tache:paiements"], relance: ["tache:paiements"], adaptation: ["tache:ordonnance", "tache:devis"],
    stock: ["tache:stock"], courrier: ["tache:relation_client"],
  };
  const parMission: Record<string, string[]> = {
    envoyer_pec: ["tache:pec"], dossier_pec_complet: ["tache:pec", "tache:devis", "tache:prix"], annuler_pec: ["tache:pec"],
    commander_verres: ["tache:commande"], facturer_logiciel: ["tache:facturation"], adaptation_ordonnance: ["tache:ordonnance", "tache:devis"],
    executer_savoir_faire: ["logiciel:usage"],
  };
  for (const x of parAgent[ctx.agentId ?? ""] ?? []) s.add(x);
  for (const x of parMission[ctx.typeMission ?? ""] ?? []) s.add(x);
  const p = ctx.plateforme ? plateformeDepuis(ctx.plateforme) : undefined;
  if (p) s.add(`plateforme:${slug(p)}`);
  const v = ctx.verrier ? verrierDepuis(ctx.verrier) : undefined;
  if (v) s.add(`verrier:${slug(v)}`);
  if (s.size) { s.add("tache:autonomie"); s.add("magasin:organisation"); }
  return [...s];
}
