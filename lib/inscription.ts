// Inscription d'un magasin en trois onglets : « Mon magasin », « Mes outils », « Mes habitudes et autorisations ».
// Les pages sont calculées à partir du catalogue commun (« La norme » du créateur) et des réponses du seul
// magasin courant. Rien n'est répondu à la place de l'opticien : une proposition reste une proposition tant
// qu'il ne l'a pas validée, et une question passée ne donne aucune autorisation.
// Pas d'import serveur : partagé entre la page, son écran, son enregistrement, le robot et les tests.
import { slug } from "./connaissances";
import { consignesValiditeGrilles, validitePropre, type ValiditeGrille } from "./grille-validite";
import type { ChampNorme } from "./norme";
import { appliquerReglages, normaliser, VERROUILLES_INSCRIPTION, type Condition, type Forme, type Reglages } from "./formulaires";

export type Valeur = string | string[];
export type Reponses = Record<string, Valeur>;

export type EtatAcces = "compte" | "favori" | "aucun";
export type GenreInscription = "logiciel" | "plateforme" | "mutuelle" | "verrier";
export type FicheInscription = {
  /** Identifiant de la fiche dans la norme (« p:… », « m:… », « f:… ») ; vide pour un nom ajouté par l'opticien. */
  id: string; genre: GenreInscription; nom: string;
  /** Ce que la norme du créateur dit de cette fiche : règles générales utiles aux conditions, valeurs proposées. */
  norme: Record<string, string>;
  /** Accès du magasin courant pour ce site : jamais son contenu, seulement s'il existe. */
  acces: EtatAcces;
  /** Une façon de faire est écrite pour ce site ; sinon il reste « À montrer ». */
  methode: boolean;
  /** Cette façon de faire a déjà été essayée avec succès par l'équipe Miya (écrite ne veut pas dire essayée). */
  essayee?: boolean;
  /** Fiche ajoutée au catalogue sans aucune réponse de la créatrice : rien n'est encore écrit pour ce site. */
  vierge?: boolean;
};
export type CatalogueInscription = {
  logiciels: FicheInscription[]; plateformes: FicheInscription[]; mutuelles: FicheInscription[]; verriers: FicheInscription[];
  /** Champs de la norme que l'opticien voit (« Par défaut » et « L'opticien répond »). */
  champs: ChampNorme[];
  /** Noms des fournisseurs de montures et des autres outils de la norme (fiches « autre ») : des noms seulement, sans méthode. */
  montures?: string[]; outils?: string[];
  /**
   * Version publiée des réglages de la créatrice (« Former Miya » › « Formulaires »), appliquée en dernier aux
   * pages. Absente (table pas encore créée, lecture en échec, rien de publié) : le formulaire d'origine, inchangé.
   */
  formulaire?: Reglages;
};

export type TypeQuestion = "texte" | "zone" | "nombre" | "choix" | "multi" | "autonomie" | "date";
export type Question = {
  id: string; label: string; type: TypeQuestion; aide?: string; options?: string[];
  /** Champ libre « Autre » à préciser. */
  autre?: boolean;
  /** Choix qui excluent tous les autres (« Aucun »). */
  exclusifs?: string[];
  colonnes?: number; unite?: string; facultatif?: boolean; large?: boolean; court?: boolean;
  /** Choix unique présenté en liste déroulante (logiciel). */
  deroulant?: boolean;
  /** Accord du compteur d'une liste à cocher : « 3 sélectionnées » (plateformes, mutuelles). */
  feminin?: boolean;
  /** Libellé de la case « Autre » d'une liste à cocher (« Autre plateforme »). */
  libelleAutre?: string;
  /** Valeur proposée (réglage du créateur ou réponse générale du magasin) : jamais enregistrée sans validation. */
  propose?: Valeur; origine?: string;
  /** Réglages de la créatrice : forme d'un choix, consigne pour Miya, condition d'affichage d'une question ajoutée. */
  forme?: Forme; consigne?: string; condition?: Condition;
};
export type Bloc =
  | { type: "acces"; fiche: FicheInscription }
  | { type: "note"; texte: string }
  | { type: "grille"; verrier: string }
  | { type: "fiches" };
export type Page = {
  id: string; onglet: 1 | 2 | 3; titre: string; intro?: string; questions: Question[]; blocs?: Bloc[];
  /** Page d'une fiche (plateforme, mutuelle, verrier) : son nom. */
  fiche?: string;
};

/** court : le libellé de la pastille, en haut du formulaire. */
export const ONGLETS = [
  { n: 1, titre: "Mon magasin", court: "Mon magasin" },
  { n: 2, titre: "Mes outils", court: "Mes outils" },
  { n: 3, titre: "Mes habitudes et autorisations", court: "Autorisations" },
] as const;

/** Les trois réponses d'autonomie : libellé affiché à l'opticien, valeur enregistrée (celle de « Ce que Miya sait »). */
export const AUTONOMIE = [
  { valeur: "Miya le fait seule", court: "Miya seule" },
  { valeur: "Miya prépare, je valide", court: "Miya prépare, je valide" },
  { valeur: "Jamais Miya", court: "Je m’en occupe" },
] as const;

/** Les opérations que l'opticien confie, ou non, à Miya : une réponse par opération, jamais une réponse globale. */
export const OPERATIONS = [
  { id: "auto.visite", label: "Créer une visite dans le logiciel" },
  { id: "auto.devis", label: "Préparer un devis" },
  { id: "auto.vente", label: "Transformer le devis en vente" },
  { id: "auto.pec", label: "Envoyer une demande de prise en charge" },
  { id: "auto.modifier_pec", label: "Modifier une demande de prise en charge" },
  { id: "auto.annuler_pec", label: "Annuler une prise en charge" },
  { id: "auto.derogation", label: "Demander une dérogation" },
  { id: "auto.commande", label: "Commander les verres" },
  { id: "auto.commande_lentilles", label: "Commander les lentilles" },
  { id: "auto.relance_fournisseur", label: "Relancer le fournisseur" },
  { id: "auto.facture", label: "Facturer le dossier" },
  { id: "auto.teletransmission", label: "Télétransmettre" },
  { id: "auto.envoi_facture", label: "Envoyer la facture à la mutuelle" },
  { id: "auto.relance", label: "Relancer une mutuelle qui n’a pas payé" },
  { id: "auto.lettrage", label: "Enregistrer les paiements reçus" },
] as const;

export const SECTIONS_GRILLE = ["Panier A · Unifocaux", "Panier A · Progressifs", "Panier B · Unifocaux", "Panier B · Progressifs", "Suppléments"] as const;
export type SectionGrille = (typeof SECTIONS_GRILLE)[number];
export type LigneGrille = { libelle: string; reference?: string; indice?: string; traitements?: string; couleurs?: string; prix_ttc_par_verre: string };
/** Grille de prix d'un verrier : ses parties, et à côté sa période de validité (lib/grille-validite.ts). */
export type Grille = Partial<Record<SectionGrille, LigneGrille[]>> & { validite?: ValiditeGrille };

const CANAL_PEC = ["Sur son site (portail)", "Depuis mon logiciel (PEC électronique)", "Par email", "Je ne l'utilise pas"];
const CANAL_COMMANDE = ["Depuis mon logiciel (EDI)", "Sur leur site", "Par email", "Par téléphone / commercial"];
const REGLEMENT = ["Automatiquement après télétransmission", "En déposant la facture sur le portail", "En envoyant la facture par email"];
const SUIVI_PAIEMENT = ["Sur son portail", "Par email", "Par courrier", "Retours Noémie dans le logiciel"];
const NON_UTILISE = /je ne (l['’])?utilise pas|je ne commande pas/i;
export const RESEAUX = ["Sévéane", "Santéclair", "Kalixia", "Itelis", "Carte Blanche", "Optistya", "Aucun", "À vérifier"];
const PASSAGE = ["Par son site, en direct", "Par une plateforme", "Selon la carte du client"];
/** Questions d'une fiche montrées par vue (« trois à cinq questions par vue »). */
const PAR_VUE = 3;

export const liste = (v: Valeur | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x).trim()).filter(Boolean);
export const texte = (v: Valeur | undefined): string => (Array.isArray(v) ? v.join(", ") : v ?? "").trim();
const repondu = (v: Valeur | undefined) => liste(v).length > 0;
const prefixeFiche = (f: Pick<FicheInscription, "genre" | "nom">) => `${f.genre === "verrier" ? "verrier" : "plateforme"}-${slug(f.nom)}`;
export const idGrille = (verrier: string) => `grille:${verrier}`;

const q = (id: string, label: string, type: TypeQuestion, plus: Partial<Question> = {}): Question => ({ id, label, type, ...plus });
const auto = (id: string): Question => q(id, OPERATIONS.find((o) => o.id === id)?.label ?? id, "autonomie");

/** Une fiche du catalogue, ou la fiche vide d'un nom que l'opticien a ajouté lui-même (« Autre »). */
function ficheDe(catalogue: FicheInscription[], genre: GenreInscription, nom: string): FicheInscription {
  return catalogue.find((f) => slug(f.nom) === slug(nom)) ?? { id: "", genre, nom, norme: {}, acces: "aucun", methode: false };
}

/** Réponses de la liste des mutuelles qui ne désignent pas une mutuelle. */
export const SANS_MUTUELLE = ["Aucune en direct", "À compléter"];

/** Les fiches que le magasin a choisies, dans l'ordre de ses réponses. */
export function fichesChoisies(cat: CatalogueInscription, rep: Reponses) {
  return {
    plateformes: liste(rep.plateformes).map((n) => ficheDe(cat.plateformes, "plateforme", n)),
    mutuelles: liste(rep.mutuelles).filter((n) => !SANS_MUTUELLE.includes(n)).map((n) => ficheDe(cat.mutuelles, "mutuelle", n)),
    verriers: liste(rep.verriers).map((n) => ficheDe(cat.verriers, "verrier", n)),
  };
}

function optionsNorme(cat: CatalogueInscription, genre: GenreInscription, cle: string, secours: string[]): string[] {
  const c = cat.champs.find((x) => x.genre === genre && x.cle === cle);
  return c?.options?.length ? c.options : secours;
}

/** Questions qu'une fiche pose à l'opticien : celles de la norme (« Par défaut », « L'opticien répond »), avec leurs conditions. */
export function questionsFiche(cat: CatalogueInscription, fiche: FicheInscription, rep: Reponses): Question[] {
  const p = prefixeFiche(fiche);
  const r = (cle: string) => rep[`${p}.${cle}`];
  const norme = (cle: string) => (fiche.norme[cle] ?? "").trim();
  const nonUtilise = NON_UTILISE.test(texte(r("canal")));
  const questions: Question[] = [];

  if (fiche.genre === "mutuelle") {
    questions.push(q(`${p}.passage`, `Par où passe une demande pour ${fiche.nom} ?`, "choix", { options: PASSAGE }));
    const passage = texte(r("passage"));
    if (passage === PASSAGE[1])
      questions.push(q(`${p}.passage_plateforme`, "Par quelle plateforme ?", "choix", {
        options: cat.plateformes.map((x) => x.nom), autre: true,
        ...(norme("via") ? { propose: norme("via").split(" ; ")[0], origine: "Proposé par l’équipe Miya" } : {}),
      }));
    if (passage === PASSAGE[0]) {
      questions.push(q(`${p}.canal`, `Comment faites-vous la demande chez ${fiche.nom} ?`, "choix", { options: CANAL_PEC.slice(0, 3) }));
      questions.push(q(`${p}.reglement`, `Comment facturez-vous ${fiche.nom} ?`, "choix", { options: optionsNorme(cat, "plateforme", "reglement", REGLEMENT) }));
      questions.push(q(`${p}.suivi_paiement`, "Où voyez-vous son paiement ?", "multi", { options: optionsNorme(cat, "plateforme", "suivi_paiement", SUIVI_PAIEMENT) }));
    }
  }

  const champs = cat.champs
    .filter((c) => c.genre === fiche.genre && c.qui !== "tous" && (!c.fiches.length || (!!fiche.id && c.fiches.includes(fiche.id))))
    .sort((a, b) => a.ordre - b.ordre || a.nom.localeCompare(b.nom, "fr"));
  for (const c of champs) {
    if (c.cle === "prix" && fiche.genre === "verrier") continue; // la grille de vente se saisit dans l'onglet 3
    if (c.cle !== "canal" && nonUtilise) continue; // « Je ne l'utilise pas » : la suite est sans objet
    if (c.cle === "code_par_qui" && !/^oui/i.test(norme("code_securite"))) continue; // seulement si un code est demandé
    if (c.cle === "identifiant_type" && (fiche.acces === "compte" || norme("identifiant_type"))) continue; // seulement si utile et inconnu
    if (c.cle === "simulation" && /devis d.abord/i.test(norme("type_demande"))) continue; // la fiche impose la cotation
    const restreint = /^oui/i.test(norme("verriers_imposes"));
    if ((c.cle === "verriers_imposes_2" || c.cle === "verriers_autorises") && !restreint) continue;
    if (c.cle === "verriers_autorises_2" && (!restreint || !liste(r("verriers_autorises")).includes("Autre"))) continue;

    const options = (fiche.id && c.options_fiche?.[fiche.id]?.length ? c.options_fiche[fiche.id] : c.options) ?? [];
    const type: TypeQuestion = c.type === "oui_non" ? "choix" : c.type === "choix" ? (c.plusieurs ? "multi" : "choix") : c.type === "texte" ? "texte" : "zone";
    const question: Question = {
      id: `${p}.${c.cle}`, label: c.question || c.nom, type,
      ...(c.facultatif ? { facultatif: true } : {}),
      ...(type === "choix" || type === "multi" ? { options: c.type === "oui_non" ? ["Oui", "Non"] : c.cle === "verriers_autorises" ? [...options, "Autre"] : options } : {}),
    };
    // Proposition : le réglage du créateur pour cette fiche, sinon la réponse générale du magasin
    const generale = c.cle === "canal" ? texte(fiche.genre === "verrier" ? rep.commande_canal : rep.pec_canal) : "";
    const propose = c.qui === "defaut" && norme(c.cle) ? norme(c.cle) : generale;
    if (propose && (question.options ?? [propose]).includes(propose)) {
      question.propose = type === "multi" ? [propose] : propose;
      question.origine = c.qui === "defaut" && norme(c.cle) ? "Proposé par l’équipe Miya" : "Votre réponse générale";
    }
    questions.push(question);
  }
  // Des choix longs prennent toute la largeur : ils tiennent sur une ligne au lieu de s'empiler
  return questions.map((x) => ((x.options ?? []).join("").length > 60 ? { ...x, large: true } : x));
}

/** État d'une fiche choisie, tel que l'opticien le lit. */
export type EtatFiche = "Prête" | "À compléter" | "Accès à renseigner" | "À montrer";
export function etatFiche(cat: CatalogueInscription, fiche: FicheInscription, rep: Reponses): EtatFiche {
  const questions = questionsFiche(cat, fiche, rep);
  if (NON_UTILISE.test(texte(rep[`${prefixeFiche(fiche)}.canal`]))) return "Prête";
  if (questions.some((x) => !x.facultatif && !repondu(rep[x.id]))) return "À compléter";
  if (fiche.acces !== "compte") return "Accès à renseigner";
  // Un verrier se commande sans façon de faire écrite, sauf s'il vient d'être ajouté sans rien d'écrit (« Rhein Vision ») ou par « Autre »
  if (!fiche.methode && (fiche.genre !== "verrier" || fiche.vierge || !fiche.id)) return "À montrer";
  return "Prête";
}

/**
 * Les trois choses à ne pas confondre pour un organisme choisi : sa fiche existe dans le catalogue commun, le
 * magasin a enregistré son accès, et la façon de faire a été essayée. Aucune ne vaut pour les deux autres.
 */
export type EtatsOrganisme = { fiche: "disponible" | "absente"; acces: EtatAcces; methode: "essayee" | "ecrite" | "a_montrer" };
export function etatsOrganisme(fiche: FicheInscription): EtatsOrganisme {
  return { fiche: fiche.id ? "disponible" : "absente", acces: fiche.acces, methode: !fiche.methode ? "a_montrer" : fiche.essayee ? "essayee" : "ecrite" };
}

/**
 * Toutes les pages de l'inscription pour ce magasin : les pages communes, puis une fiche par outil choisi.
 * La version publiée des réglages de la créatrice s'applique en dernier (jamais validerReglages ici : les
 * questions conditionnelles absentes de ces pages y seraient vues comme supprimées). Sans réglage : les pages d'origine.
 */
export function pagesInscription(cat: CatalogueInscription, rep: Reponses): Page[] {
  const pages = pagesOrigine(cat, rep);
  return cat.formulaire ? (appliquerReglages(pages, cat.formulaire, rep, VERROUILLES_INSCRIPTION) as Page[]) : pages;
}

/**
 * « Pourquoi cette question ? » : ce qui fait apparaître (ou varier) une question ou une page d'origine.
 * À tenir à jour avec pagesOrigine ; une question absente d'ici est toujours posée.
 */
export const POURQUOI_INSCRIPTION: Readonly<Record<string, string>> = {
  logiciel_url: "Toujours posée. Si le logiciel choisi a une adresse connue dans « La norme », elle est proposée.",
  verrier_principal: "Seulement si l’opticien a coché au moins un verrier. Les choix proposés sont les verriers qu’il a cochés.",
  remise_max: "Seulement si l’opticien autorise des remises (« Quelles remises autorisez-vous ? » autre que « Aucune remise »).",
  rac_valeur: "Seulement si le reste à charge visé est « Un pourcentage du total » ou « Un montant fixe ». Son libellé d’origine devient « Pourcentage visé » (%) ou « Montant visé » (€) selon la réponse ; un libellé que vous écrivez remplace les deux.",
  "facture.jours_apres_accord": "Seulement si « Quand classer un dossier À facturer ? » a la réponse « Quelques jours après l’accord (du lundi au vendredi) ».",
  "2B4": "Toujours affiché. Le nom du logiciel choisi s’ajoute au titre d’origine ; un titre que vous écrivez le remplace.",
  "2C": "Toujours affiché. Il est suivi d’une fiche par plateforme, mutuelle ou verrier choisi : les questions de ces fiches se règlent dans « La norme ».",
  "3A": "Seulement tant qu’aucun verrier n’est coché. Ensuite, une page « Grille de prix » s’ouvre pour chaque verrier choisi.",
};

/** Les pages telles que Miya les a écrites, sans les réglages de la créatrice. */
function pagesOrigine(cat: CatalogueInscription, rep: Reponses): Page[] {
  const choisies = fichesChoisies(cat, rep);
  const pages: Page[] = [];
  const logiciel = texte(rep.logiciel);
  const adresseConnue = cat.logiciels.find((l) => slug(l.nom) === slug(logiciel))?.norme.adresse ?? "";

  // ---------------------------------------------------------------- 1. Mon magasin
  pages.push({
    id: "1A", onglet: 1, titre: "Votre magasin", intro: "Ces coordonnées apparaissent sur vos devis, vos factures et vos courriers.",
    questions: [
      q("nom", "Nom commercial du magasin", "texte"),
      q("telephone", "Téléphone du magasin", "texte"),
      q("adresse", "Adresse (numéro et rue)", "texte", { large: true }),
      q("code_postal", "Code postal", "texte", { court: true }),
      q("ville", "Ville", "texte"),
      q("email", "E-mail du magasin", "texte", { large: true }),
    ],
  });
  pages.push({
    id: "1B", onglet: 1, titre: "Votre société", intro: "Miya vous les redemandera avant la première opération qui en a besoin (devis, facture, télétransmission).",
    questions: [
      q("orga.societe", "Raison sociale (celle de vos factures)", "texte"),
      q("siret", "SIRET", "texte"),
      q("numero_adeli", "N° ADELI ou RPPS de l’opticien", "texte"),
      q("finess", "N° FINESS (si vous en avez un)", "texte", { facultatif: true }),
      q("signature", "Signature de vos e-mails", "zone", { facultatif: true, large: true, aide: "Facultatif. Exemple : « L’équipe du magasin »." }),
    ],
  });
  pages.push({
    id: "1C", onglet: 1, titre: "Votre référent et vos alertes", intro: "La personne que Miya prévient quand elle a besoin d’une réponse.",
    questions: [
      q("responsable", "Référent : prénom et nom", "texte"),
      q("referent_fonction", "Sa fonction", "texte"),
      q("telephone_contact", "Son téléphone", "texte"),
      q("referent_email", "Son e-mail", "texte"),
      q("canal_contact", "Comment Miya vous prévient-elle ?", "choix", {
        // WhatsApp n'est pas branché : ne pas le proposer (une ancienne réponse reste affichée et gardée telle quelle)
        large: true, options: ["Dans Miya seulement", "Dans Miya et par e-mail"],
        aide: "L’alerte reste toujours visible dans Miya, même quand le message ne part pas.",
      }),
    ],
  });
  pages.push({
    id: "1D", onglet: 1, titre: "Vos horaires et votre organisation",
    questions: [
      q("orga.horaires", "Vos horaires d’ouverture, jour par jour", "zone", { aide: "Exemple : lundi fermé ; mardi au samedi 10h-19h." }),
      q("jours_fermeture", "Jours de fermeture et congés prévus", "zone", { facultatif: true }),
      q("auto.poste_ouvert", "Miya peut-elle travailler pendant vos heures d’ouverture ?", "choix", { options: ["Oui", "Seulement hors heures d'ouverture"] }),
      q("orga.magasins", "Combien de magasins avez-vous ?", "nombre", { court: true }),
      q("rapport_heure", "À quelle heure voulez-vous le bilan du jour ?", "texte", { court: true, aide: "Exemple : 18h30." }),
      q("rapport_formats", "Sous quelle forme ?", "multi", { options: ["Dans le tableau de bord", "Par e-mail", "En PDF"] }),
    ],
  });

  // ---------------------------------------------------------------- 2. Mes outils
  pages.push({
    id: "2A", onglet: 2, titre: "Votre logiciel",
    questions: [
      q("logiciel", "Quel logiciel utilisez-vous ?", "choix", { options: cat.logiciels.map((l) => l.nom), autre: true, deroulant: true }),
      q("logiciel_url", "Adresse du logiciel", "texte", {
        facultatif: true,
        ...(adresseConnue ? { propose: adresseConnue, origine: `Adresse proposée pour ${logiciel}` } : {}),
      }),
    ],
  });
  // Plateformes et mutuelles sur la même page : la liste cochée fait foi, sans question préalable
  pages.push({
    id: "2A2", onglet: 2, titre: "Vos plateformes et vos mutuelles",
    questions: [
      q("plateformes", "Quelles plateformes utilisez-vous ?", "multi", {
        large: true, colonnes: 4, autre: true, libelleAutre: "Autre plateforme", feminin: true, options: cat.plateformes.map((x) => x.nom),
        aide: "Rien n’est coché d’avance. Vous ne verrez ensuite que les questions utiles aux outils sélectionnés.",
      }),
      q("mutuelles", "Et quelles mutuelles gérez-vous en direct ?", "multi", {
        large: true, colonnes: 4, autre: true, libelleAutre: "Autre mutuelle", feminin: true, options: [...cat.mutuelles.map((x) => x.nom), ...SANS_MUTUELLE], exclusifs: SANS_MUTUELLE,
        aide: "En direct : sur le site de la mutuelle, sans passer par une plateforme.",
      }),
    ],
  });
  pages.push({
    id: "2B1", onglet: 2, titre: "Vos demandes et vos commandes", intro: "Votre façon de faire en général. Vous indiquerez une exception dans la fiche d’un outil.",
    questions: [
      q("pec_canal", "Comment faites-vous vos demandes de prise en charge ?", "choix", { options: optionsNorme(cat, "plateforme", "canal", CANAL_PEC).filter((o) => !NON_UTILISE.test(o)) }),
      q("commande_canal", "Comment commandez-vous vos verres ?", "choix", { options: optionsNorme(cat, "verrier", "canal", CANAL_COMMANDE) }),
      q("commande.qui", "Qui passe vos commandes de verres d’habitude ?", "choix", {
        options: ["Moi ou mon équipe", "Miya, selon mes autorisations", "Selon le dossier"],
        aide: "Miya ne commande jamais sans l’autorisation « Commander les verres » (onglet 3).",
      }),
      q("tiers_payant", "Quel tiers payant pratiquez-vous ?", "choix", { large: true, options: ["Sécu + mutuelle", "Mutuelle uniquement", "Sécu uniquement", "Non"] }),
    ],
  });
  pages.push({
    id: "2B2R", onglet: 2, titre: "Vos réseaux de soins",
    questions: [
      q("reseaux", "De quels réseaux êtes-vous partenaire ?", "multi", {
        large: true, colonnes: 4, autre: true, libelleAutre: "Autre réseau", options: RESEAUX, exclusifs: ["Aucun", "À vérifier"],
        aide: "Un réseau est un partenariat du magasin. Ce n’est pas le site où part la demande.",
      }),
    ],
  });
  pages.push({
    id: "2B3", onglet: 2, titre: "Vos verriers",
    questions: [
      q("verriers", "Avec quels verriers travaillez-vous ?", "multi", { large: true, colonnes: 4, autre: true, libelleAutre: "Autre verrier", options: cat.verriers.map((x) => x.nom) }),
      ...(liste(rep.verriers).length ? [q("verrier_principal", "Lequel est votre verrier principal ?", "choix", { large: true, options: liste(rep.verriers) })] : []),
    ],
  });
  pages.push({
    id: "2B3F", onglet: 2, titre: "Vos montures et vos autres outils",
    questions: [
      // Même identifiant que « Ce que Miya sait » : une seule réponse partout (une ancienne réponse en texte se relit dans la liste)
      q("stock.fournisseurs", "Quels fournisseurs de montures utilisez-vous ?", "multi", {
        facultatif: true, large: true, colonnes: 4, autre: true, libelleAutre: "Autre fournisseur", options: cat.montures ?? [],
        aide: "Les noms suffisent. Leurs accès se renseignent dans « Sites et accès », jamais ici.",
      }),
      q("autres_outils", "Quels autres outils utilisez-vous ?", "multi", {
        facultatif: true, large: true, colonnes: 4, autre: true, libelleAutre: "Autre outil", options: cat.outils ?? [],
      }),
      q("vente.monture_saisie", "Saisie de la monture sur le devis", "choix", { large: true, options: ["Depuis le stock (code-barre)", "Saisie manuelle", "Les deux"] }),
    ],
  });
  pages.push({
    id: "2B4", onglet: 2, titre: `Votre logiciel au quotidien${logiciel ? ` · ${logiciel}` : ""}`,
    questions: [
      q("pieces.rangement", "Où rangez-vous les documents des clients ?", "choix", { options: ["Dans la fiche client du logiciel", "Dans un dossier de l'ordinateur", "Dans un cloud (Drive, Dropbox…)", "Plusieurs endroits"] }),
      q("stock.a_jour", "Le stock de montures est-il à jour dans le logiciel ?", "choix", { options: ["Oui", "Pas vraiment"] }),
      q("logiciel_edi", "Pouvez-vous commander les verres depuis le logiciel (EDI) ?", "choix", { options: ["Oui", "Non", "Je ne sais pas"] }),
      q("pec_logiciel", "Avez-vous des crédits de prise en charge dans le logiciel ?", "choix", { options: ["Oui, j'ai des crédits PEC dans mon logiciel", "Non, je passe par le site des plateformes", "Je ne sais pas"] }),
      q("teletransmission_mode", "Comment télétransmettez-vous ?", "choix", { options: ["En dégradé (pas d'e-CPS ni de carte Vitale lue)", "En SESAM-Vitale avec ma carte ou e-CPS (je tape le code)"] }),
      q("vente.offre_100", "L’offre 100 % Santé sur le devis", "choix", { options: ["Générée automatiquement par le logiciel", "Je la saisis moi-même"] }),
    ],
  });
  const toutes = [...choisies.plateformes, ...choisies.mutuelles, ...choisies.verriers];
  pages.push({
    id: "2C", onglet: 2, titre: "Voulez-vous compléter les fiches choisies ?",
    intro: toutes.length ? "Une fiche par outil choisi. Complétez-les maintenant ou plus tard : Miya vous dira ce qui manque avant l’opération concernée."
      : "Vous n’avez encore choisi aucune plateforme, mutuelle ni verrier. Revenez aux pages précédentes pour les cocher.",
    questions: [], blocs: [{ type: "fiches" }],
  });
  for (const fiche of toutes) {
    const questions = questionsFiche(cat, fiche, rep);
    const vues = Math.max(1, Math.ceil(questions.length / PAR_VUE));
    for (let i = 0; i < vues; i++) {
      const blocs: Bloc[] = i === 0 ? [{ type: "acces", fiche }] : [];
      if (i === 0 && fiche.genre === "plateforme" && /devis d.abord/i.test(fiche.norme.type_demande ?? ""))
        blocs.push({ type: "note", texte: `${fiche.nom} demande une cotation avant la demande : Miya la fait toujours, ce n’est pas un choix.` });
      if (i === vues - 1 && fiche.genre === "verrier") blocs.push({ type: "grille", verrier: fiche.nom });
      pages.push({
        id: `2C:${prefixeFiche(fiche)}:${i + 1}`, onglet: 2, fiche: fiche.nom,
        titre: `${fiche.nom}${vues > 1 ? ` · ${i + 1}/${vues}` : ""}`,
        intro: fiche.genre === "plateforme" ? "Plateforme de tiers payant" : fiche.genre === "mutuelle" ? "Mutuelle en direct" : "Verrier",
        questions: questions.slice(i * PAR_VUE, (i + 1) * PAR_VUE), blocs,
      });
    }
  }

  // ---------------------------------------------------------------- 3. Mes habitudes et autorisations
  if (!choisies.verriers.length)
    pages.push({
      id: "3A", onglet: 3, titre: "Vos grilles tarifaires", questions: [],
      blocs: [{ type: "note", texte: "Choisissez d’abord vos verriers dans « Mes outils » : une grille de prix de vente s’ouvrira pour chacun. Sans grille, Miya reprend seulement les prix déjà fixés sur vos devis." }],
    });
  for (const v of choisies.verriers)
    pages.push({
      id: `3A:${slug(v.nom)}`, onglet: 3, fiche: v.nom, titre: `Grille de prix · ${v.nom}`,
      intro: "Vos prix de vente TTC par verre. Tout est facultatif : une ligne vide ne compte pas.",
      questions: [], blocs: [{ type: "grille", verrier: v.nom }],
    });
  const remise = texte(rep.regle_remise);
  const rac = texte(rep.rac_souhaite);
  pages.push({
    id: "3B", onglet: 3, titre: "Monture et remises",
    questions: [
      q("monture_min", "Monture proposée : prix minimum", "nombre", { unite: "€", court: true }),
      q("monture_max", "Monture proposée : prix maximum", "nombre", { unite: "€", court: true }),
      q("regle_remise", "Quelles remises autorisez-vous ?", "choix", { options: ["Aucune remise", "Sur les verres en priorité", "Sur la monture en priorité"] }),
      ...(remise && remise !== "Aucune remise" ? [q("remise_max", "Remise maximale autorisée", "nombre", { unite: "%", court: true })] : []),
    ],
  });
  pages.push({
    id: "3B2", onglet: 3, titre: "Reste à charge", intro: "L’objectif est ce que vous visez ; le plafond est ce que Miya ne dépasse jamais.",
    questions: [
      q("rac_souhaite", "Quel reste à charge visez-vous pour le client ?", "choix", {
        large: true,
        options: ["0 € (aucun reste à charge)", "Un pourcentage du total", "Un montant fixe", "Je garde mes prix, sans ajustement", "Au cas par cas : Miya me demande"],
      }),
      ...(/pourcentage|montant/i.test(rac) ? [q("rac_valeur", /pourcentage/i.test(rac) ? "Pourcentage visé" : "Montant visé", "nombre", { unite: /pourcentage/i.test(rac) ? "%" : "€", court: true })] : []),
      q("prix.rac_max_pourcent", "Plafond de reste à charge (en % du total net)", "nombre", { unite: "%", court: true, aide: "Même plafond pour les lunettes et les lentilles. Toujours 0 € pour un client C2S." }),
    ],
  });
  pages.push({
    id: "3C", onglet: 3, titre: "Préparer le dossier", intro: "Que confiez-vous à Miya ? Une réponse par opération. Sans réponse, Miya vous demande avant de le faire.",
    questions: [
      auto("auto.visite"), auto("auto.devis"), auto("auto.vente"),
      q("apres_accord", "Après l’accord de la mutuelle, que fait Miya ?", "choix", {
        large: true, options: ["Elle continue selon mes autorisations", "Elle s’arrête et me prévient", "Je décide à chaque vente"],
      }),
    ],
  });
  pages.push({
    id: "3D", onglet: 3, titre: "Vos prises en charge", intro: "Un accord pour une opération ne vaut pas pour les autres.",
    questions: [auto("auto.pec"), auto("auto.modifier_pec"), auto("auto.annuler_pec"), auto("auto.derogation")],
  });
  pages.push({
    id: "3E", onglet: 3, titre: "Vos commandes",
    questions: [
      auto("auto.commande"), auto("auto.commande_lentilles"), auto("auto.relance_fournisseur"),
    ],
  });
  pages.push({
    id: "3E2", onglet: 3, titre: "Vos habitudes de commande",
    questions: [
      q("commande.montage", "Qui fait le montage ?", "choix", { options: ["Au magasin", "Par le verrier", "Selon la monture"] }),
      q("commande.detourage", "Télédétourage", "choix", { options: ["Oui", "Non", "Selon le verrier"] }),
      q("commande.delai", "Délai habituel de livraison des verres", "nombre", { unite: "jours", court: true }),
      q("commande.secours", "Vos fournisseurs de secours", "texte", { facultatif: true, aide: "Ceux que Miya peut vous proposer quand le fournisseur habituel ne peut pas livrer. Elle ne commande jamais ailleurs sans vous." }),
    ],
  });
  pages.push({
    id: "3F", onglet: 3, titre: "Vos lentilles",
    questions: [
      q("lentilles.quantite", "Combien de boîtes de lentilles prévoyez-vous en général ?", "texte", { aide: "Exemple : 6 mois, 1 an." }),
      q("lentilles_stock", "Faut-il regarder votre stock avant de commander des lentilles ?", "choix", { options: ["Oui", "Non"] }),
      q("commande.lentilles", "Vos fournisseurs de lentilles", "multi", {
        large: true, colonnes: 4, autre: true,
        options: ["Johnson & Johnson", "Alcon", "CooperVision", "Bausch + Lomb", "Ophtalmic", "Menicon", "Precilens", "LCS"],
      }),
    ],
  });
  // Page coupée en deux pour tenir sur un écran (« 3F » garde les lentilles : une ancienne position y revient)
  pages.push({
    id: "3F2", onglet: 3, titre: "Vos dossiers C2S", intro: "Complémentaire santé solidaire : l’équipement pris en charge sans reste à charge.",
    questions: [
      q("c2s_references", "En C2S, quelles montures et quels verres utilisez-vous ?", "zone", { facultatif: true }),
      q("c2s_commande", "En C2S, quand Miya commande-t-elle ?", "choix", { options: ["Avant la facturation", "Après le paiement de la Sécu"], aide: "Sans objet si vous commandez vous-même." }),
    ],
  });
  pages.push({
    id: "3G", onglet: 3, titre: "Votre facturation",
    questions: [
      q("facturer_quand", "Quand classer un dossier « À facturer » ?", "choix", {
        large: true, options: ["Dès l’accord", "Quelques jours après l’accord (du lundi au vendredi)", "À réception complète de l’équipement", "Sur ma consigne"],
      }),
      ...(/quelques jours/i.test(texte(rep.facturer_quand)) ? [q("facture.jours_apres_accord", "Combien de jours après l’accord ?", "nombre", { unite: "jours", court: true })] : []),
      q("devis_signe", "Faut-il le devis signé pour facturer ?", "choix", { options: ["Selon ce qu’exige la mutuelle", "Toujours", "Non, sauf si la mutuelle l’exige"] }),
      q("facture.signature_devis", "Signature du devis normalisé", "choix", {
        large: true, options: ["Lien envoyé au client (signature sur son téléphone)", "Sur tablette ou écran dans Miya, en magasin", "Envoyé à l'opticien qui fait signer", "Papier, puis scan"],
      }),
    ],
  });
  pages.push({
    id: "3G2", onglet: 3, titre: "Facturer et télétransmettre", intro: "Qui émet la facture, qui télétransmet et comment la facture part.",
    questions: [
      auto("auto.facture"), auto("auto.teletransmission"), auto("auto.envoi_facture"),
      q("facture.exemplaire", "Facture envoyée à la mutuelle", "choix", {
        options: ["Pas besoin (télétransmission)", "Sur le portail", "Par email", "Par courrier"], aide: "Votre habitude. La fiche d’une plateforme peut prévoir autre chose.",
      }),
    ],
  });
  pages.push({
    id: "3H", onglet: 3, titre: "Paiements et suivi",
    questions: [
      q("paiement_frequence", "Tous les combien de jours vérifier les paiements ?", "nombre", { unite: "jours", court: true, aide: "Exemple : 7." }),
      q("paiement.relance_jours", "Au bout de combien de jours relancer une mutuelle ?", "nombre", { unite: "jours", court: true }),
      q("paiement.decomptes", "Où voyez-vous vos paiements ?", "multi", { large: true, colonnes: 4, options: SUIVI_PAIEMENT.map((x) => (x === "Sur son portail" ? "Sur les portails" : x)) }),
      auto("auto.relance"), auto("auto.lettrage"),
    ],
  });
  return pages;
}

/** Questions sans réponse d'une page (les facultatives et les propositions non validées ne comptent pas comme réponses). */
export function manquantes(page: Page, rep: Reponses): Question[] {
  return page.questions.filter((x) => !x.facultatif && !repondu(rep[x.id]));
}

export type EtatPage = "complete" | "a_completer" | "libre";
/** Une page sans question obligatoire (fiches, grilles) n'est jamais « à compléter ». */
export function etatPage(page: Page, rep: Reponses): EtatPage {
  if (!page.questions.some((x) => !x.facultatif)) return "libre";
  return manquantes(page, rep).length ? "a_completer" : "complete";
}

// ---------------------------------------------------------------------------- Enregistrement

const ID_FICHE = /^(plateforme|verrier)-[a-z0-9-]{1,80}\.[a-z0-9_]{1,60}$/;
/** Question ajoutée par la créatrice : son identifiant à point la range dans « Ce que Miya sait ». */
const ID_PERSO = /^perso\.[a-z0-9_]{1,60}$/;
const propre = (s: unknown) => String(s ?? "").replace(/\s+$/g, "").replace(/^\s+/g, "").slice(0, 4000);

/** Identifiants fixes de l'inscription (ceux des pages communes), quel que soit le catalogue. */
export const IDS_FIXES: ReadonlySet<string> = new Set(
  pagesInscription({ logiciels: [], plateformes: [], mutuelles: [], verriers: [], champs: [] }, {
    verriers: ["x"], regle_remise: "Sur les verres en priorité", rac_souhaite: "Un pourcentage du total",
    facturer_quand: "Quelques jours après l’accord (du lundi au vendredi)",
  }).flatMap((p) => p.questions.map((x) => x.id)).filter((id) => !ID_FICHE.test(id)),
);

function grillePropre(v: unknown): Grille | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const g: Grille = {};
  for (const section of SECTIONS_GRILLE) {
    const lignes = (v as Record<string, unknown>)[section];
    if (!Array.isArray(lignes)) continue;
    const gardees = lignes.slice(0, 300).map((l) => {
      const o = (l ?? {}) as Record<string, unknown>;
      const ligne: LigneGrille = { libelle: propre(o.libelle).slice(0, 200), prix_ttc_par_verre: propre(o.prix_ttc_par_verre).slice(0, 20) };
      for (const k of ["reference", "indice", "traitements", "couleurs"] as const) if (propre(o[k])) ligne[k] = propre(o[k]).slice(0, 200);
      return ligne;
    }).filter((l) => l.libelle || l.prix_ttc_par_verre);
    if (gardees.length) g[section] = gardees;
  }
  if (!Object.keys(g).length) return null;
  // La période de validité reste avec la grille (une période seule, sans ligne, n'est pas une grille)
  const validite = validitePropre((v as Record<string, unknown>).validite);
  return validite ? { ...g, validite } : g;
}

/**
 * Ne garde que les réponses que l'inscription a le droit d'enregistrer, nettoyées. persos : les questions
 * ajoutées par la créatrice (« perso.… ») qui existent dans la version publiée ; aucune autre n'est admise.
 */
export function reponsesAdmises(brut: unknown, persos: ReadonlySet<string> = new Set()): Record<string, Valeur | Grille | null> {
  const r: Record<string, Valeur | Grille | null> = {};
  if (!brut || typeof brut !== "object" || Array.isArray(brut)) return r;
  for (const [id, v] of Object.entries(brut as Record<string, unknown>)) {
    if (id.startsWith("grille:") && id.length > 7 && id.length < 120) { r[id] = grillePropre(v); continue; }
    if (!IDS_FIXES.has(id) && !ID_FICHE.test(id) && !(ID_PERSO.test(id) && persos.has(id))) continue;
    r[id] = Array.isArray(v) ? [...new Set(v.slice(0, 80).map(propre).filter(Boolean))] : propre(v);
  }
  return r;
}

type Parametres = Record<string, unknown>;
/** Libellé et consigne d'une question ajoutée, gardés à côté de sa réponse. */
export type InfoPerso = { libelle: string; consigne?: string };
export const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Ajoute les réponses d'une page aux réglages du magasin, sans jamais remplacer le reste : seules les
 * réponses présentées et touchées changent. Une réponse à point (« auto.pec », « plateforme-almerys.canal »)
 * rejoint « Ce que Miya sait » ; les autres restent des réglages simples. Une réponse vidée est retirée.
 */
export function fusionner(parametres: Parametres | null | undefined, modifs: Record<string, Valeur | Grille | null>, date: string, infos: Record<string, InfoPerso> = {}): Parametres {
  const p: Parametres = { ...(parametres ?? {}) };
  const c = { ...objet(p.connaissances) };
  const g = { ...objet(p.grilles) };
  for (const [id, v] of Object.entries(modifs)) {
    if (id.startsWith("grille:")) {
      if (v && typeof v === "object" && !Array.isArray(v)) g[id.slice(7)] = v; else delete g[id.slice(7)];
      continue;
    }
    const valeur = v as Valeur | null;
    const vide = !valeur || !liste(valeur).length;
    // Une question ajoutée garde son libellé et sa consigne à côté de la réponse : lisible même si le formulaire change
    const info = ID_PERSO.test(id) ? infos[id] : undefined;
    if (id.includes(".")) { if (vide) delete c[id]; else c[id] = { valeur, source: "opticien", date, ...(info ? { libelle: info.libelle, ...(info.consigne ? { consigne: info.consigne } : {}) } : {}) }; }
    else if (vide) delete p[id]; else p[id] = valeur;
  }
  // La même réponse sert partout : réseaux et fourchette de monture, tels que « Ce que Miya sait » les lit déjà
  if ("reseaux" in modifs) { if (liste(p.reseaux as Valeur).length) c["pec.reseaux"] = { valeur: p.reseaux, source: "opticien", date }; else delete c["pec.reseaux"]; }
  // La liste des mutuelles fait foi dès qu'elle est enregistrée : l'ancienne réponse « en direct : oui ou non » ne la contredit plus
  if ("mutuelles" in modifs) delete p.mutuelles_direct;
  if (("monture_min" in modifs || "monture_max" in modifs) && p.monture_min && p.monture_max)
    c["prix.monture_b_fourchette"] = { valeur: `${p.monture_min} € – ${p.monture_max} €`, source: "opticien", date };
  p.connaissances = c;
  if (Object.keys(g).length) p.grilles = g; else delete p.grilles;
  return p;
}

/** Les réponses du magasin telles que l'inscription les relit : réglages simples, « Ce que Miya sait » et grilles. */
export function reponsesDepuis(parametres: Parametres | null | undefined, identite: Record<string, string | null | undefined> = {}): { reponses: Reponses; grilles: Record<string, Grille> } {
  const p = parametres ?? {};
  const reponses: Reponses = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === "string" && v.trim()) reponses[k] = v;
    else if (Array.isArray(v) && v.every((x) => typeof x === "string")) reponses[k] = v as string[];
  }
  for (const [k, v] of Object.entries(objet(p.connaissances))) {
    const valeur = (v as { valeur?: unknown } | null)?.valeur;
    if (typeof valeur === "string" && valeur.trim()) reponses[k] = valeur;
    else if (Array.isArray(valeur) && valeur.length) reponses[k] = valeur.map(String);
  }
  // L'ancienne question « Utilisez-vous aussi des mutuelles en direct ? » n'est plus posée : sa réponse se relit dans la liste
  const ancien = texte(reponses.mutuelles_direct);
  if (ancien === "Non") reponses.mutuelles = ["Aucune en direct"];
  else if (ancien === "À compléter" && !liste(reponses.mutuelles).length) reponses.mutuelles = ["À compléter"];
  delete reponses.mutuelles_direct;
  // Fournisseurs de montures : une ancienne réponse en texte libre se relit comme une liste de noms (rien n'est enregistré ici)
  const fournisseurs = reponses["stock.fournisseurs"];
  if (typeof fournisseurs === "string") reponses["stock.fournisseurs"] = fournisseurs.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);
  // L'identité enregistrée dans « Identité du magasin » fait foi
  for (const k of ["nom", "siret", "numero_adeli", "finess", "telephone", "email"]) if (identite[k]?.trim()) reponses[k] = identite[k]!.trim();
  // L'adresse d'« Identité du magasin » (celle des devis) fait foi, sauf si elle commence par la rue relue dans les réglages
  // (le formulaire l'a écrite lui-même) : une ancienne rue des réglages ne la remplace jamais. Sur une seule ligne : un champ texte n'en a qu'une.
  // Une colonne qui ne contient que « code postal ville » (écrite sans rue par une version précédente) n'est pas une rue.
  const colonne = identite.adresse?.trim(), rue = texte(reponses.adresse);
  if (colonne && colonne !== suiteAdresse(reponses) && !(rue && colonne.startsWith(rue))) reponses.adresse = colonne.replace(/\s*\n\s*/g, ", ");
  return { reponses, grilles: objet(p.grilles) as Record<string, Grille> };
}

/** « Code postal ville », comme l'écrit la colonne de l'adresse. */
const suiteAdresse = (rep: Reponses) => [texte(rep.code_postal), texte(rep.ville)].filter(Boolean).join(" ");

/** Adresse complète pour la colonne du magasin (celle des devis et des factures). */
export function adresseComplete(rep: Reponses): string {
  const rue = texte(rep.adresse), suite = suiteAdresse(rep);
  return suite && !rue.includes(suite) ? [rue, suite].filter(Boolean).join("\n") : rue;
}

// ---------------------------------------------------------------------------- Ce que Miya en fait

const INSCRIT = (p: Parametres | null | undefined) => Number(objet(p?.inscription).version) >= 2;
/** Magasin inscrit avec ce formulaire dès sa première connexion (les anciens comptes gardent leur fonctionnement). */
const NOUVEAU = (p: Parametres | null | undefined) => INSCRIT(p) && objet(p?.inscription).nouveau === true;
const autorisation = (p: Parametres | null | undefined, id: string) => String((objet(objet(p?.connaissances)[id]).valeur as string | undefined) ?? "");

/**
 * Niveau général du magasin, déduit des seules réponses données : « totale » uniquement si l'opticien a confié
 * à Miya chacune des opérations. Une question passée ou « Je m'en occupe » ne vaut jamais autonomie totale.
 * null : ancien compte, ou magasin qui n'a pas rempli cette inscription : son réglage actuel est conservé.
 */
export function autonomieMagasin(parametres: Parametres | null | undefined): "totale" | "validation" | null {
  if (!NOUVEAU(parametres)) return null;
  return OPERATIONS.every((o) => autorisation(parametres, o.id) === AUTONOMIE[0].valeur) ? "totale" : "validation";
}

/**
 * Les autorisations du magasin, écrites pour le robot. Les réponses données sont toujours dites telles quelles ;
 * la règle « sans réponse, aucune autorisation » ne vaut que pour un magasin inscrit avec ce formulaire : un
 * ancien compte qui le rouvre garde son fonctionnement tant qu'il n'a pas répondu.
 */
export function consignesAutorisations(parametres: Parametres | null | undefined): string {
  if (!INSCRIT(parametres)) return "";
  const lignes: string[] = [], sans: string[] = [];
  // Grilles de prix avec une période de validité : hors période, pas sans la confirmation de l'opticien
  const grilles = consignesValiditeGrilles(parametres?.grilles);
  for (const o of OPERATIONS) {
    const v = autorisation(parametres, o.id);
    if (v === AUTONOMIE[0].valeur) lignes.push(`- ${o.label} : Miya le fait seule.`);
    else if (v === AUTONOMIE[1].valeur) lignes.push(`- ${o.label} : prépare tout jusqu'au dernier écran, n'envoie et ne valide rien, puis demande la validation de l'opticien.`);
    else if (v === AUTONOMIE[2].valeur) lignes.push(`- ${o.label} : l'opticien s'en occupe lui-même. Ne le fais jamais ; préviens-le quand le dossier est prêt pour cette étape.`);
    else sans.push(o.label.toLowerCase());
  }
  if (!lignes.length && !NOUVEAU(parametres) && !grilles.length) return "";
  if (sans.length && NOUVEAU(parametres))
    lignes.push(`- Sans réponse du magasin (${sans.join(" ; ")}) : aucune autorisation. Ne le fais que si l'opticien l'a demandé pour ce dossier ; sinon demande-lui avant.`);
  const suite = texte(parametres?.apres_accord as Valeur);
  if (suite) lignes.push(`- Après l'accord de la mutuelle : ${suite.toLowerCase()}.`);
  lignes.push(...grilles);
  return `Autorisations du magasin, opération par opération (à respecter strictement) :\n${lignes.join("\n")}`;
}

/** Rubrique de « reglages_magasin » où vont les réponses à des questions ajoutées dont le bloc n'est pas affiché. */
export const AUTRES_REPONSES = "Autres réponses du magasin";
const CONSIGNE = " · ce que Miya doit en faire";
const POSEE = " · question posée à l’opticien";

/**
 * Les réponses de l'inscription en clair, question par question, pour le robot et les assistants (rangées par
 * titre de page puis libellé de question). Les grilles de prix restent à part, dans « grilles ».
 *
 * Règle, pour ne jamais perdre une réponse quand la créatrice règle le formulaire :
 * 1. Les questions d'origine sont rangées comme dans le formulaire d'origine (titre de page et libellé de Miya),
 *    quels que soient les réglages publiés : une question renommée, déplacée ou masquée, ou un bloc masqué,
 *    garde sa réponse à la même place, et deux libellés renommés à l'identique ne s'écrasent jamais. Sans
 *    réglage publié, le résultat est exactement celui d'avant les formulaires réglables.
 * 2. Un libellé modifié et une consigne (« Ce que Miya doit en faire ») s'ajoutent à côté de la réponse.
 * 3. Une question ajoutée (« perso.… ») qui a une réponse est transmise même masquée, dans son bloc (titre du bloc
 *    ajouté, ou titre d'origine du bloc de Miya), avec sa consigne ; sauf si sa condition d'affichage n'est plus
 *    remplie (comme une question conditionnelle de Miya). Un libellé déjà pris dans la rubrique est complété
 *    par « (question ajoutée) ».
 * 4. Une réponse à une question ajoutée puis supprimée, ou dont le bloc n'est pas affiché, reste transmise dans
 *    « Autres réponses du magasin », avec le libellé et la consigne gardés à côté de la réponse (memoire).
 */
export function reglagesEnClair(cat: CatalogueInscription, rep: Reponses, memoire: Record<string, InfoPerso> = {}): Record<string, Record<string, string>> {
  const r: Record<string, Record<string, string>> = {};
  const origine = pagesOrigine(cat, rep);
  const titrePage = (page: Page) => (page.fiche ? `${page.fiche} (${page.intro ?? "fiche"})` : page.titre);
  const reglages = cat.formulaire ? normaliser(cat.formulaire).reglages : null;
  for (const page of origine) {
    for (const x of page.questions) {
      if (!repondu(rep[x.id])) continue;
      const v = x.type === "autonomie" ? (AUTONOMIE.find((a) => a.valeur === texte(rep[x.id]))?.court ?? texte(rep[x.id])) : texte(rep[x.id]);
      const cle = x.label + (x.unite ? ` (${x.unite})` : "");
      const rubrique = (r[titrePage(page)] ??= {});
      rubrique[cle] = v;
      const rc = reglages?.champs[x.id];
      if (rc?.label && rc.label !== x.label) rubrique[cle + POSEE] = rc.label;
      // Jamais de consigne libre à côté d'une autorisation : elle reste celle que l'opticien a choisie
      if (rc?.consigne && x.type !== "autonomie") rubrique[cle + CONSIGNE] = rc.consigne;
    }
  }

  const places = new Set<string>();
  const poser = (titre: string, id: string, libelle: string, consigne: string | undefined) => {
    const rubrique = (r[titre] ??= {});
    const cle = libelle in rubrique ? `${libelle} (question ajoutée)` : libelle;
    rubrique[cle] = texte(rep[id]);
    if (consigne) rubrique[cle + CONSIGNE] = consigne;
    places.add(id);
  };
  if (reglages) {
    const titres = new Map(origine.map((p) => [p.id, titrePage(p)]));
    for (const b of reglages.blocsAjoutes) titres.set(b.id, b.titre || "Bloc sans titre");
    const ajoutes = new Map(reglages.champsAjoutes.map((c) => [c.id, c]));
    // Condition d'affichage remplie d'après les réponses (le masquage d'une question visée n'efface rien)
    const remplie = (id: string, vus = new Set<string>()): boolean => {
      const c = ajoutes.get(id);
      if (!c?.condition) return true;
      if (vus.has(id)) return false;
      vus.add(id);
      if (!remplie(c.condition.champ, vus)) return false;
      const donnees = liste(rep[c.condition.champ]);
      return c.condition.valeur ? donnees.includes(c.condition.valeur) : donnees.length > 0;
    };
    for (const c of reglages.champsAjoutes) {
      if (!repondu(rep[c.id])) continue;
      if (!remplie(c.id)) { places.add(c.id); continue; }
      poser(titres.get(c.bloc) ?? AUTRES_REPONSES, c.id, c.label || memoire[c.id]?.libelle || c.id, c.consigne ?? memoire[c.id]?.consigne);
    }
  }
  for (const id of Object.keys(rep).sort()) {
    if (!ID_PERSO.test(id) || places.has(id) || !repondu(rep[id])) continue;
    poser(AUTRES_REPONSES, id, memoire[id]?.libelle || id, memoire[id]?.consigne);
  }
  return r;
}

/** Libellés et consignes gardés à côté des réponses aux questions ajoutées (« Ce que Miya sait » du magasin). */
export function memoirePerso(parametres: Parametres | null | undefined): Record<string, InfoPerso> {
  const m: Record<string, InfoPerso> = {};
  for (const [id, v] of Object.entries(objet(objet(parametres).connaissances))) {
    const o = objet(v);
    if (ID_PERSO.test(id) && typeof o.libelle === "string" && o.libelle.trim())
      m[id] = { libelle: o.libelle, ...(typeof o.consigne === "string" && o.consigne.trim() ? { consigne: o.consigne } : {}) };
  }
  return m;
}

/** Questions ajoutées de la version publiée : celles que l'enregistrement admet, avec leur libellé et leur consigne. */
export function questionsAjoutees(cat: CatalogueInscription): Record<string, InfoPerso> {
  const m: Record<string, InfoPerso> = {};
  if (!cat.formulaire) return m;
  for (const c of normaliser(cat.formulaire).reglages.champsAjoutes)
    m[c.id] = { libelle: c.label || "Question sans titre", ...(c.consigne ? { consigne: c.consigne } : {}) };
  return m;
}

// ---------------------------------------------------------------------------- Enregistrer une page

export type EnvoiInscription = {
  /** Seulement les réponses présentées et touchées sur la page quittée. */
  reponses: Record<string, unknown>;
  /** Page où l'opticien arrive (pour « Reprendre où j'en étais »). */
  position: string;
  /** Page quittée, et si elle l'a été par « Compléter plus tard ». */
  vue?: string; plusTard?: boolean;
  sortie?: "terminer" | "quitter" | "acces" | null;
};

const COLONNES_IDENTITE = ["nom", "siret", "numero_adeli", "finess", "telephone", "email"] as const;
/** Ce que l'enregistrement lit du magasin : ses réglages et son identité. Jamais son niveau d'autonomie. */
export type MagasinInscription = { parametres?: Parametres | null; onboarding_termine?: boolean | null; adresse?: string | null }
  & Partial<Record<(typeof COLONNES_IDENTITE)[number], string | null>>;

/**
 * Ce qu'un envoi du formulaire change dans la ligne du magasin : les réponses touchées s'ajoutent aux réglages,
 * rien d'autre n'est remplacé ni effacé, et une question passée reste sans réponse. Un compte déjà inscrit avant
 * ce formulaire garde tout : ses anciennes réponses, son identité et son niveau d'autonomie (jamais réécrit ici).
 */
export function appliquerEnvoi(magasin: MagasinInscription, envoi: EnvoiInscription, catalogue: CatalogueInscription, maintenant: string) {
  const ajoutees = questionsAjoutees(catalogue);
  const modifs = reponsesAdmises(envoi?.reponses, new Set(Object.keys(ajoutees)));
  const p = fusionner(magasin.parametres, modifs, maintenant, ajoutees);
  const avant = objet(p.inscription);
  const sortie = envoi?.sortie === "terminer" || envoi?.sortie === "quitter" || envoi?.sortie === "acces" ? envoi.sortie : null;
  // L'identité déjà enregistrée fait foi : un ancien compte dont l'adresse n'est que dans « Identité du magasin » la garde
  // Une rue tapée dans le formulaire passe avant la colonne ; une rue vidée reste vide
  // Une colonne qui ne contient que l'ancien « code postal ville » des réglages n'est pas une rue, même après un changement de code postal
  const colonne = magasin.adresse?.trim() ?? "", avantP = objet(magasin.parametres);
  const sansRue = !!colonne && colonne === suiteAdresse({ code_postal: avantP.code_postal as Valeur, ville: avantP.ville as Valeur });
  const identite: Record<string, string | null | undefined> = { adresse: "adresse" in modifs || sansRue ? "" : magasin.adresse };
  for (const k of COLONNES_IDENTITE) identite[k] = k in modifs ? texte(modifs[k] as Valeur) : magasin[k];
  const { reponses } = reponsesDepuis(p, identite);

  // Pages laissées pour plus tard : gardées tant qu'il leur manque une réponse
  const plusTard = new Set<string>(Array.isArray(avant.plus_tard) ? avant.plus_tard.filter((x): x is string => typeof x === "string") : []);
  if (envoi?.plusTard && typeof envoi.vue === "string") plusTard.add(envoi.vue.slice(0, 160));
  const incompletes = new Set(pagesInscription(catalogue, reponses).filter((x) => etatPage(x, reponses) === "a_completer").map((x) => x.id));
  const { vues: _anciennesVues, ...resteAvant } = avant;
  p.inscription = {
    ...resteAvant, version: 2,
    // Un magasin qui s'inscrit avec ce formulaire : sans réponse, aucune autorisation. Un ancien compte garde son fonctionnement.
    nouveau: avant.version ? avant.nouveau === true : !magasin.onboarding_termine,
    position: String(envoi?.position ?? "").slice(0, 160), plus_tard: [...plusTard].filter((id) => incompletes.has(id)).slice(0, 200),
    commence_le: avant.commence_le ?? maintenant, maj_le: maintenant, ...(sortie === "terminer" ? { termine_le: maintenant } : {}),
  };

  // Ce que le robot et les assistants lisent : les réponses en clair et les autorisations, opération par opération
  p.reglages_magasin = reglagesEnClair(catalogue, reponses, memoirePerso(p));
  const autorisations = consignesAutorisations(p);
  if (autorisations) p.autorisations_miya = autorisations; else delete p.autorisations_miya;

  const maj: Record<string, unknown> = { parametres: p };
  for (const k of COLONNES_IDENTITE) if (k in modifs) maj[k] = texte(modifs[k] as Valeur);
  // Colonne de l'adresse (devis, factures) : réécrite seulement avec une rue connue (une ville seule n'est pas une rue), et jamais
  // par-dessus une adresse corrigée dans « Identité du magasin » que le formulaire n'a pas écrite (rue non retapée).
  // Une colonne sans rue (ancien « code postal ville ») suit le code postal et la ville tant qu'aucune rue n'est connue.
  const rueAvant = texte(avantP.adresse as Valeur), nouvelle = adresseComplete(reponses);
  if (["adresse", "code_postal", "ville"].some((k) => k in modifs) && nouvelle
    && (texte(reponses.adresse) ? "adresse" in modifs || !colonne || sansRue || (!!rueAvant && colonne.startsWith(rueAvant)) : sansRue))
    maj.adresse = nouvelle;
  const niveau = autonomieMagasin(p);
  if (niveau) maj.autonomie = niveau;
  if (sortie) maj.onboarding_termine = true;
  return { maj, sortie };
}

/** La première question sans réponse du formulaire : sa page et son identifiant (« Compléter les réponses manquantes »). */
export function premiereManquante(pages: Page[], rep: Reponses): { page: string; question: string } | null {
  for (const p of pages) { const m = manquantes(p, rep)[0]; if (m) return { page: p.id, question: m.id }; }
  return null;
}

/** Nombre de questions sans réponse, toutes pages confondues. */
export const nombreManquantes = (pages: Page[], rep: Reponses) => pages.reduce((n, p) => n + manquantes(p, rep).length, 0);

/** Libellé d'une réponse de fiche que « Ce que Miya sait » ne connaît pas encore (suivi du paiement, verriers autorisés…). */
const LIBELLES_FICHE: Record<string, string> = {
  identifiant_type: "Ce qui sert d'identifiant sur ce site", code_par_qui: "Qui donne le code de sécurité à Miya",
  suivi_paiement: "Où le magasin voit le paiement", verriers_autorises: "Verriers parmi lesquels le magasin peut choisir",
  verriers_autorises_2: "Autre verrier autorisé", verriers_imposes_2: "Restriction de verrier", passage: "Par où passe la demande",
  passage_plateforme: "Plateforme par laquelle passe la demande", detourage: "Le verrier livre-t-il les verres détourés", canal: "Façon de faire la demande ou la commande",
  compte: "N° de compte client", controle_facture: "Contrôler ses factures", reglement: "Façon de facturer", simulation: "Simulation avant la demande",
};
export function libelleReponseFiche(id: string): string | undefined {
  const m = /^(plateforme|verrier)-[a-z0-9-]+\.([a-z0-9_]+)$/.exec(id);
  return m ? LIBELLES_FICHE[m[2]] : undefined;
}

/** Lignes réellement remplies d'une partie de grille (une ligne vide ne compte pas). */
export const lignesRemplies = (g: Grille | undefined, s: SectionGrille) => (g?.[s] ?? []).filter((l) => l.libelle?.trim() || l.prix_ttc_par_verre?.trim()).length;
export function tailleGrille(g: Grille | undefined): number {
  return SECTIONS_GRILLE.reduce((n, s) => n + lignesRemplies(g, s), 0);
}
