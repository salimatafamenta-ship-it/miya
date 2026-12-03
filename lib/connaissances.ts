// Ce que Miya doit savoir du magasin. Les sujets « départ » sont demandés à l'inscription (questionnaire
// d'accueil) ; tous les autres sont demandés AU BON MOMENT : la première fois qu'une tâche touche un sujet
// (ex. première PEC Almerys), une fenêtre s'ouvre avec ses quelques questions. Rien n'est jamais redemandé.
// Réponses rangées dans magasins.parametres.connaissances[id] = { valeur, source, date }.

import type { Question } from "./questionnaire";

export type Sujet = { id: string; titre: string; pourquoi: string; questions: Question[] };

const choix = (id: string, label: string, options: string[], aide?: string): Question => ({ id, label, type: "choix", options, aide });
const texte = (id: string, label: string, aide?: string): Question => ({ id, label, type: "textarea", aide });
const multi = (id: string, label: string, options: string[], aide?: string): Question => ({ id, label, type: "multi", options, autre: true, aide });

const AUTONOMIE = ["Miya le fait seule", "Miya prépare, je valide", "Jamais Miya"];

/** Plateformes de tiers payant : mêmes questions pour chacune, posées la première fois qu'elle sert. */
export const PLATEFORMES = [
  "Almerys", "Viamedis", "Korelio", "Santéclair", "Kalixia", "Itelis", "Sévéane", "Carte Blanche", "Actil",
  "SP Santé", "Oxantis / Harmonie", "Istya", "Alan", "AXA", "AG2R La Mondiale", "Ociane / Matmut", "CGRM", "Génération", "Sogarep",
];
export const slugPlateforme = (nom: string) =>
  nom.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
export const plateformeDepuis = (texteLibre: string) =>
  PLATEFORMES.find((p) => texteLibre.toLowerCase().includes(p.toLowerCase().split(" ")[0]));

function sujetPlateforme(nom: string): Sujet {
  const s = slugPlateforme(nom);
  return {
    id: `plateforme:${s}`, titre: `Première fois avec ${nom}`,
    pourquoi: `Pour faire vos prises en charge ${nom} comme vous les faites.`,
    questions: [
      choix(`${s}.canal`, `Comment faites-vous une prise en charge ${nom} ?`, ["Sur son site (portail)", "Depuis mon logiciel (PEC électronique)", "Par email", "Je ne l'utilise pas"]),
      choix(`${s}.simulation`, "Faites-vous d'abord une simulation (devis) sur la plateforme ?", ["Oui, toujours", "Non", "Seulement si je n'ai pas les garanties"]),
      texte(`${s}.verriers_imposes`, "Verriers ou marques imposés par ce réseau ?", "ex. uniquement Novacel"),
      choix(`${s}.reglement`, "Comment êtes-vous payé de la part mutuelle ?", ["Automatiquement après télétransmission", "En envoyant la facture sur le portail", "En envoyant la facture par email", "Autre"]),
      texte(`${s}.particularites`, "Une particularité à connaître ?", "ex. une seule demande par jour, devis obligatoire, pièce justificative…"),
    ],
  };
}

export const SUJETS: Sujet[] = [
  {
    id: "tache:pec", titre: "Vos prises en charge",
    pourquoi: "Pour demander, suivre et annoncer les prises en charge comme vous le faites.",
    questions: [
      choix("pec.moment", "Quand faites-vous la demande de prise en charge ?", ["Dès le devis, avant que le client parte", "Après, quand j'ai le temps", "Seulement si le client accepte le devis"]),
      choix("pec.adri", "À la création du dossier, vérifiez-vous les droits Sécu (ADRi) ?", ["Oui, toujours", "Non", "Seulement en cas de doute"]),
      choix("pec.certifications", "Les cases « Je certifie… » des portails", ["Miya peut les cocher", "Je veux les valider moi-même"]),
      choix("pec.consentement", "Le consentement du client (signature) pour la demande", ["Je le fais toujours signer avant", "Miya doit me demander s'il est signé"]),
      choix("pec.refus", "En cas de refus", ["Miya corrige et redemande si c'est évident", "Miya me prévient, je décide"]),
      choix("pec.prevenir_client", "Quand l'accord arrive, prévenir le client ?", ["Oui, par SMS", "Oui, par email", "Non, je m'en occupe"]),
    ],
  },
  {
    id: "tache:ordonnance", titre: "Contrôles de l'ordonnance",
    pourquoi: "Pour vérifier les ordonnances avant tout dossier, comme vous.",
    questions: [
      multi("ordo.verifs", "Ce que vous vérifiez sur l'ordonnance", ["Date", "Signature / cachet du prescripteur", "RPPS / FINESS", "Mention « ne pas adapter »", "Âge du patient"]),
      choix("ordo.cylindre", "Notation des cylindres dans votre logiciel", ["En négatif", "En positif", "Comme sur l'ordonnance"]),
      choix("ordo.ancienne_jointe", "En renouvellement, joignez-vous l'ancienne ordonnance ?", ["Oui, toujours", "Non"]),
      texte("ordo.rejets", "Motifs de rejet de dossier que vous avez déjà eus avec les mutuelles", "Miya les vérifiera avant d'envoyer"),
      texte("ordo.prescripteurs", "Prescripteurs fréquents (facultatif)", "Centre, ville, FINESS — accélère la saisie"),
    ],
  },
  {
    id: "tache:devis", titre: "Vos devis et vos verres",
    pourquoi: "Pour proposer les bons verres et les bons prix, comme vous.",
    questions: [
      texte("vente.verres_unifocal", "Verres proposés par défaut en unifocal adulte", "Verrier, gamme, indice"),
      texte("vente.verres_progressif", "Verres proposés par défaut en progressif"),
      texte("vente.verres_enfant", "Verres proposés par défaut pour un enfant"),
      texte("vente.indices", "Indice selon la correction", "ex. jusqu'à ±2 : 1.5 ; ±2 à ±4 : 1.6 ; au-delà : 1.67"),
      multi("vente.options", "Options proposées d'office", ["Antireflet", "Filtre lumière bleue", "Photochromique", "Polarisant", "Teinte"]),
      texte("vente.verres_100", "Verres 100 % Santé utilisés (verrier, libellé, prix)"),
      texte("vente.montures_defaut", "Montures par défaut : adulte 100 % Santé, enfant 100 % Santé, C2S"),
      texte("vente.offres", "Offres commerciales et leurs conditions", "Deuxième paire, offre famille, solaire…"),
      choix("vente.signature_devis", "Qui signe le devis normalisé ?", ["Le client, en magasin", "Le client, à distance (lien)", "Miya prépare, je fais signer"]),
    ],
  },
  {
    id: "tache:commande", titre: "Vos commandes de verres",
    pourquoi: "Pour commander au bon moment, chez le bon verrier.",
    questions: [
      choix("commande.quand", "Quand commandez-vous les verres ?", ["Dès l'accord de prise en charge", "Dès la signature du devis", "Après acompte"]),
      choix("commande.detourage", "Télédétourage", ["Oui", "Non", "Selon le verrier"]),
      choix("commande.montage", "Le montage est fait", ["Au magasin", "Par le verrier", "Selon la monture"]),
      choix("commande.doublon", "Avant de commander, vérifier qu'une commande n'existe pas déjà ?", ["Oui, toujours", "Non"]),
      texte("commande.delai", "Délai moyen de livraison des verres (jours)"),
    ],
  },
  {
    id: "tache:facturation", titre: "Votre facturation",
    pourquoi: "Pour facturer et télétransmettre comme vous le faites.",
    questions: [
      choix("facture.moment", "Quand facturez-vous ?", ["À la livraison", "En fin de mois", "Dès la commande"]),
      choix("facture.part_mutuelle", "La part mutuelle dans le logiciel", ["Je saisis le montant de l'accord", "Elle est calculée par le logiciel"]),
      choix("facture.envoi_mutuelle", "Envoi de la facture à la mutuelle", ["Pas besoin (télétransmission)", "Sur le portail", "Par email"]),
      choix("facture.hors_tp", "Client sans tiers payant", ["Facture remise au client", "Facture envoyée par email"]),
      choix("facture.avoirs", "Les avoirs", ["Miya peut les faire", "Je les fais moi-même"]),
    ],
  },
  {
    id: "tache:paiements", titre: "Paiements et relances",
    pourquoi: "Pour suivre ce que les mutuelles et la Sécu vous doivent.",
    questions: [
      choix("paiement.decomptes", "Vous recevez les décomptes", ["Par email", "Sur les portails", "Par courrier", "Retours Noémie dans le logiciel"]),
      choix("paiement.lettrage", "Le lettrage des paiements", ["Miya peut lettrer les paiements exacts", "Je le fais moi-même"]),
      texte("paiement.relance", "Au bout de combien de jours relancer une mutuelle, et comment ?"),
      choix("paiement.ecart", "Écart entre le montant attendu et reçu", ["Miya me signale", "Miya relance la mutuelle"]),
    ],
  },
  {
    id: "tache:client", titre: "Vos fiches clients",
    pourquoi: "Pour créer les fiches clients comme vous.",
    questions: [
      multi("client.minimum", "Le strict minimum pour créer une fiche", ["Nom", "Prénom", "Date de naissance", "Téléphone", "Adresse", "N° de Sécurité sociale", "Mutuelle"]),
      texte("client.sans_telephone", "Client sans téléphone : que mettre sur les portails ?", "ex. le téléphone du magasin"),
    ],
  },
  {
    id: "tache:lentilles", titre: "Vos lentilles",
    pourquoi: "Pour les devis et commandes de lentilles.",
    questions: [
      texte("lentilles.defaut", "Lentilles proposées par défaut (journalières, mensuelles, toriques, multifocales)"),
      texte("lentilles.quantite", "Quantité vendue en général", "ex. 6 mois, 1 an"),
      texte("lentilles.entretien", "Produits d'entretien vendus avec (produit, prix)"),
    ],
  },
  {
    id: "tache:stock", titre: "Votre stock de montures",
    pourquoi: "Pour entrer les montures reçues et suivre le stock.",
    questions: [
      choix("stock.a_jour", "Le stock de montures est-il à jour dans le logiciel ?", ["Oui", "Pas vraiment"]),
      choix("stock.fichiers", "Ce que vos fournisseurs envoient", ["Bon de livraison papier", "PDF par email", "Fichier Excel / CSV", "Ça dépend"]),
      texte("stock.reassort", "Règles de réassort (facultatif)"),
    ],
  },
  {
    id: "tache:relation_client", titre: "Messages aux clients",
    pourquoi: "Pour prévenir vos clients au bon moment.",
    questions: [
      multi("client.messages", "Messages que Miya peut envoyer", ["Lunettes prêtes", "Suivi une semaine après", "Droits mutuelle de nouveau disponibles", "Renouvellement des lentilles", "Rappel examen de vue"]),
      choix("client.canal_messages", "Par", ["SMS", "Email", "SMS et email"]),
    ],
  },
  {
    id: "tache:autonomie", titre: "Ce que Miya fait seule",
    pourquoi: "Pour savoir quand Miya vous demande votre accord.",
    questions: [
      choix("auto.pec", "Envoyer une demande de prise en charge", AUTONOMIE),
      choix("auto.commande", "Commander les verres", AUTONOMIE),
      choix("auto.facture", "Facturer un dossier complet", AUTONOMIE),
      choix("auto.teletransmission", "Télétransmettre", AUTONOMIE),
      choix("auto.email_mutuelle", "Envoyer un email à une mutuelle", AUTONOMIE),
      choix("auto.relance", "Relancer un impayé", AUTONOMIE),
      choix("auto.poste_ouvert", "Travailler sur le poste pendant les heures d'ouverture", ["Oui", "Seulement hors heures d'ouverture"]),
    ],
  },
  {
    id: "tache:priorites", titre: "Vos priorités",
    pourquoi: "Pour que Miya commence par ce qui vous fait gagner le plus de temps.",
    questions: [
      texte("priorite.top3", "Les 3 tâches qui vous prennent le plus de temps"),
      texte("priorite.erreurs", "Des erreurs qui vous ont coûté de l'argent récemment ?"),
      texte("priorite.habitudes", "Des habitudes ou règles maison à connaître ?"),
    ],
  },
  ...PLATEFORMES.map(sujetPlateforme),
];

export const SUJET_PAR_ID = new Map(SUJETS.map((s) => [s.id, s]));
export const TOUTES_CONNAISSANCES = SUJETS.flatMap((s) => s.questions);

/** Sujets touchés par un assistant ou une mission (pour ouvrir la fenêtre de questions la première fois). */
export function sujetsDe(ctx: { agentId?: string; typeMission?: string; plateforme?: string | null }): string[] {
  const s = new Set<string>();
  const parAgent: Record<string, string[]> = {
    ordonnance: ["tache:ordonnance"], devis: ["tache:devis", "tache:client"], facturation: ["tache:facturation"],
    prise_en_charge: ["tache:pec"], commande_verres: ["tache:commande"], paiements: ["tache:paiements"],
    relance: ["tache:paiements"], adaptation: ["tache:ordonnance", "tache:devis"], stock: ["tache:stock"],
  };
  const parMission: Record<string, string[]> = {
    envoyer_pec: ["tache:pec"], dossier_pec_complet: ["tache:pec", "tache:devis", "tache:client"], annuler_pec: ["tache:pec"],
    commander_verres: ["tache:commande"], facturer_logiciel: ["tache:facturation"], adaptation_ordonnance: ["tache:ordonnance", "tache:devis"],
  };
  for (const x of parAgent[ctx.agentId ?? ""] ?? []) s.add(x);
  for (const x of parMission[ctx.typeMission ?? ""] ?? []) s.add(x);
  const p = ctx.plateforme ? plateformeDepuis(ctx.plateforme) : undefined;
  if (p) s.add(`plateforme:${slugPlateforme(p)}`);
  if (s.size) s.add("tache:autonomie");
  return [...s];
}
