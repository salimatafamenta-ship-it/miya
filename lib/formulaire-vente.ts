// « Nouvelle vente » dans l'éditeur de formulaires (Former Miya › Formulaires) : la base que la créatrice règle,
// ce que l'écran de l'opticien en applique, et ce que deviennent les questions qu'elle ajoute (enregistrées dans le
// dossier, affichées dans sa fiche, écrites dans les instructions de la mission).
// L'écran « Nouvelle vente » est écrit à la main : seuls les réglages qu'il applique vraiment sont permis (LIMITES_VENTE).
// Les pages (blocs) sont les sous-pages des six rubriques ; « Où en est le dossier ? » reste réglé dans « Points de
// départ ». Sans réglage publié, rien ne change : venteReglee rend null et aucune question n'est lue.
// Fonctions pures, partagées par l'éditeur, l'écran, le serveur et les tests.
import {
  CHOIX_ARTICLES, CHOIX_VISITE, CLASSEMENTS, COULEURS_TRANSITION, COUVERTURES, DEBUTS, DEVIS_SIGNE, EQUIPEMENTS_DETAIL, EQUIPEMENTS_VENTE,
  ETATS_DEVIS, PRIORITES, QUI_FAIT, RESPONSABLES_VERRES, TYPES_OPTIQUES, dateFr, lireDate,
} from "./vente";
import { CHAMPS_VENTE, RUBRIQUES_VENTE, pagesVisibles, type IdChamp, type IdPage } from "./vente-formulaire";
import {
  VERROUILLES_VENTE, groupesRegles, sansReglage, validerReglages, vueEditeur,
  type BaseFormulaire, type BlocBase, type ChampBase, type Groupe, type Limites, type Reglages, type TypeChampAjoute,
} from "./formulaires";

// ---------------------------------------------------------------------------- Base de l'éditeur

type Detail = { type: string; partie: string; options?: readonly string[]; facultatif?: boolean; deroulant?: boolean };
const libelles = (l: readonly { label: string }[]) => l.map((x) => x.label);
const OUI_NON = ["Oui", "Non"] as const;

/**
 * Les champs réglables, page par page, dans l'ordre de l'écran. `partie` : le groupe de champs où le champ est
 * affiché (un même conteneur à l'écran) ; l'ordre ne change qu'à l'intérieur d'une partie. Les champs dont le
 * libellé dépend toujours de la situation (précision du classement, date ou événement du début), les paires de
 * verres et « Plusieurs dossiers » ne sont pas réglables : ils suivent le champ qui les précède.
 * Types « fichier », « mesures » et « case » : montrés tels quels dans l'aperçu de l'éditeur.
 */
const DETAILS: Partial<Record<IdChamp, Detail>> = {
  "documents.pieces": { type: "fichier", partie: "pieces" },
  "documents.ordonnance_lunettes": { type: "fichier", partie: "ordonnances", facultatif: true },
  "documents.ordonnance_lentilles": { type: "fichier", partie: "ordonnances", facultatif: true },

  "client.nom": { type: "texte", partie: "identite" },
  "client.prenom": { type: "texte", partie: "identite", facultatif: true },
  "client.naissance": { type: "date", partie: "identite", facultatif: true },
  "client.telephone": { type: "texte", partie: "identite", facultatif: true },
  "client.email": { type: "texte", partie: "identite", facultatif: true },
  "client.adresse": { type: "texte", partie: "identite", facultatif: true },
  "client.assure": { type: "texte", partie: "visite", facultatif: true },
  "client.adherent": { type: "texte", partie: "visite", facultatif: true },
  "client.numero_client": { type: "texte", partie: "visite", facultatif: true },
  "visite.choix": { type: "choix", partie: "visite", options: libelles(CHOIX_VISITE), deroulant: true },
  "visite.reference": { type: "texte", partie: "visite", facultatif: true },

  "mutuelle.couverture": { type: "choix", partie: "financement", options: COUVERTURES, deroulant: true },
  "mutuelle.rechercher_garanties": { type: "choix", partie: "financement", options: OUI_NON, deroulant: true },
  "mutuelle.apres_garanties": { type: "choix", partie: "financement", options: ["Facturer directement", "Attendre la validation de l’opticien"], deroulant: true },
  "mutuelle.organisme": { type: "texte", partie: "organisme", facultatif: true },
  "mutuelle.plateforme": { type: "choix", partie: "organisme", options: ["Je ne sais pas / À identifier", "Les plateformes du catalogue", "Autre (nom lu sur la carte)"], deroulant: true },
  "mutuelle.plateforme_autre": { type: "texte", partie: "organisme" },
  "mutuelle.reseau": { type: "choix", partie: "organisme", options: ["Aucun ou je ne sais pas", "Les réseaux de soins du catalogue"], deroulant: true, facultatif: true },
  "mutuelle2.organisme": { type: "texte", partie: "mutuelle2", facultatif: true },
  "mutuelle2.plateforme": { type: "choix", partie: "mutuelle2", options: ["Je ne sais pas / À identifier", "Les plateformes du catalogue"], deroulant: true, facultatif: true },
  "mutuelle2.adherent": { type: "texte", partie: "mutuelle2", facultatif: true },
  "demande.reference": { type: "texte", partie: "demande", facultatif: true },
  "demande.date": { type: "date", partie: "demande", facultatif: true },
  "accord.montant": { type: "nombre", partie: "accord", facultatif: true },
  "accord.date": { type: "date", partie: "accord", facultatif: true },
  "accord.validite": { type: "date", partie: "accord", facultatif: true },
  "facture.numero": { type: "texte", partie: "facture", facultatif: true },
  "facture.date": { type: "date", partie: "facture", facultatif: true },
  "facture.envoyee": { type: "choix", partie: "facture", options: ["Je ne sais pas", "Oui", "Non"], deroulant: true, facultatif: true },
  "exception.rac": { type: "nombre", partie: "exceptions", facultatif: true },
  "exception.budget": { type: "nombre", partie: "exceptions", facultatif: true },
  "exception.valider_avant_envoi": { type: "case", partie: "validation", facultatif: true },

  "equipement.type": { type: "choix", partie: "principal", options: EQUIPEMENTS_VENTE },
  "equipement.type_optique": { type: "choix", partie: "lunettes", options: TYPES_OPTIQUES, deroulant: true },
  "equipement.articles": { type: "choix", partie: "lunettes", options: ["Non précisé", ...libelles(CHOIX_ARTICLES)], deroulant: true, facultatif: true },
  "equipement.avec_lentilles": { type: "case", partie: "precisions", facultatif: true },
  "equipement.details": { type: "multi", partie: "precisions", options: EQUIPEMENTS_DETAIL, facultatif: true },
  "correction.mesures": { type: "mesures", partie: "correction", facultatif: true },
  "ordonnance.date": { type: "date", partie: "ordonnance", facultatif: true },
  "ordonnance.prescripteur": { type: "texte", partie: "ordonnance", facultatif: true },
  "monture.designation": { type: "texte", partie: "monture", facultatif: true },
  "monture.prix": { type: "nombre", partie: "monture", facultatif: true },
  "verres.designation": { type: "texte", partie: "verres", facultatif: true },
  "verres.verrier": { type: "texte", partie: "verres", facultatif: true },
  "verres.transition": { type: "choix", partie: "verres", options: ["Non", "Oui"], deroulant: true },
  "verres.couleur": { type: "choix", partie: "verres", options: COULEURS_TRANSITION, deroulant: true },
  "lentilles.od": { type: "texte", partie: "lentilles", facultatif: true },
  "lentilles.og": { type: "texte", partie: "lentilles", facultatif: true },
  "lentilles.boites": { type: "texte", partie: "lentilles", facultatif: true },

  "commande.responsable": { type: "choix", partie: "responsable", options: RESPONSABLES_VERRES, deroulant: true },
  "commande.fournisseur": { type: "texte", partie: "commande", facultatif: true },
  "commande.reference": { type: "texte", partie: "commande", facultatif: true },
  "commande.date": { type: "date", partie: "commande", facultatif: true },
  "commande.livraison": { type: "date", partie: "commande", facultatif: true },
  "commande.reprise": { type: "texte", partie: "reprise", facultatif: true },
  "commande.consignes": { type: "zone", partie: "consignes", facultatif: true },
  "classement.quand": { type: "choix", partie: "classement", options: ["Non précisé", ...libelles(CLASSEMENTS)], deroulant: true, facultatif: true },
  "devis.signe": { type: "choix", partie: "classement", options: ["Selon la règle du magasin", ...libelles(DEVIS_SIGNE)], deroulant: true, facultatif: true },
  "devis.etat": { type: "choix", partie: "classement", options: ["Non précisé", ...libelles(ETATS_DEVIS)], deroulant: true, facultatif: true },
  "suite.facture": { type: "choix", partie: "suites", options: ["Selon les autorisations du magasin", ...libelles(QUI_FAIT)], deroulant: true, facultatif: true },
  "suite.envoi_mutuelle": { type: "choix", partie: "suites", options: ["Selon les autorisations du magasin", ...libelles(QUI_FAIT)], deroulant: true, facultatif: true },
  "suite.teletransmission": { type: "choix", partie: "suites", options: ["Selon les autorisations du magasin", ...libelles(QUI_FAIT)], deroulant: true, facultatif: true },
  "suite.paiements": { type: "choix", partie: "suites", options: ["Selon les autorisations du magasin", ...libelles(QUI_FAIT)], deroulant: true, facultatif: true },

  "lancement.debut": { type: "choix", partie: "debut", options: libelles(DEBUTS), deroulant: true },
  "lancement.priorite": { type: "choix", partie: "debut", options: libelles(PRIORITES), deroulant: true, facultatif: true },
  "lancement.notes": { type: "zone", partie: "notes", facultatif: true },
  "lancement.mode": { type: "choix", partie: "mode", options: ["Enregistrer en brouillon", "Préparer sans envoyer", "Confier à Miya", "Confier à Miya et créer le dossier suivant"] },
};

/** « Pourquoi cette question ? » : ce qui fait apparaître un champ ou une page, en clair (« Seulement… » : sous condition). */
export const POURQUOI_VENTE: Readonly<Record<string, string>> = {
  "documents.ordonnance_lunettes": "Seulement pour des lunettes avec un sous-dossier lentilles.",
  "documents.ordonnance_lentilles": "Seulement pour des lunettes avec un sous-dossier lentilles.",
  "visite.reference": "Seulement si la visite est « Reprendre une visite existante » ou « Reprendre un devis existant ».",
  "mutuelle.rechercher_garanties": "Seulement si le financement est « Mutuelle sans tiers payant ».",
  "mutuelle.apres_garanties": "Seulement si Miya doit rechercher les garanties.",
  "mutuelle.organisme": "Seulement si le financement n’est pas « Sans mutuelle ».",
  "mutuelle.plateforme": "Seulement si le financement n’est pas « Sans mutuelle ».",
  "mutuelle.plateforme_autre": "Seulement si la plateforme choisie est « Autre ».",
  "mutuelle.reseau": "Seulement si le catalogue de Miya contient des réseaux de soins.",
  "mutuelle2.organisme": "Seulement après « Ajouter une deuxième mutuelle ».",
  "mutuelle2.plateforme": "Seulement après « Ajouter une deuxième mutuelle ».",
  "mutuelle2.adherent": "Seulement après « Ajouter une deuxième mutuelle ».",
  "demande.reference": "Seulement si une demande de prise en charge est déjà envoyée.",
  "demande.date": "Seulement si une demande de prise en charge est déjà envoyée.",
  "accord.montant": "Seulement si l’accord est déjà reçu.",
  "accord.date": "Seulement si l’accord est déjà reçu.",
  "accord.validite": "Seulement si l’accord est déjà reçu.",
  "facture.numero": "Seulement si la facture est déjà émise.",
  "facture.date": "Seulement si la facture est déjà émise.",
  "facture.envoyee": "Seulement si la facture est déjà émise.",
  "equipement.type_optique": "Seulement pour des lunettes.",
  "equipement.articles": "Seulement pour des lunettes.",
  "equipement.avec_lentilles": "Seulement pour des lunettes.",
  "equipement.details": "Seulement pour des lunettes.",
  "monture.designation": "Seulement pour des lunettes ou un autre équipement (pas pour des lentilles).",
  "monture.prix": "Seulement pour des lunettes ou un autre équipement (pas pour des lentilles).",
  "verres.designation": "Seulement pour des lunettes.",
  "verres.verrier": "Seulement pour des lunettes.",
  "verres.transition": "Seulement pour des lunettes.",
  "verres.couleur": "Seulement si la transition est « Oui ».",
  "lentilles.od": "Seulement pour des lentilles, ou des lunettes avec un sous-dossier lentilles.",
  "lentilles.og": "Seulement pour des lentilles, ou des lunettes avec un sous-dossier lentilles.",
  "lentilles.boites": "Seulement pour des lentilles, ou des lunettes avec un sous-dossier lentilles.",
  "commande.responsable": "Seulement pour des lunettes.",
  "commande.fournisseur": "Seulement si les verres sont déjà commandés.",
  "commande.reference": "Seulement si les verres sont déjà commandés.",
  "commande.date": "Seulement si les verres sont déjà commandés.",
  "commande.livraison": "Seulement si les verres sont déjà commandés.",
  "commande.reprise": "Seulement si la commande est en attente.",
  "commande.consignes": "Seulement si Miya commande les verres.",
  "page:mutuelle.existant": "Seulement si quelque chose existe déjà : demande envoyée, accord reçu, commande ou facture.",
  "page:apres_accord.commande": "Seulement s’il reste une commande à préciser (pas pour un devis ou une estimation, ni pour une facture déjà émise).",
  "page:apres_accord.suite": "Seulement si un accord est possible (pas pour un devis ou une estimation).",
};

/** Ce que l'écran « Nouvelle vente » applique vraiment : textes, ordre dans une partie, masquage, questions ajoutées. */
export const LIMITES_VENTE: Limites = { origineTextesSeuls: true, blocsFixes: true, groupesRenommables: true, ajoutsSimples: true };

const RUBRIQUES = RUBRIQUES_VENTE.filter((r) => r.ecran === "un" && r.numero > 0);
/** Les six rubriques (les onglets de l'éditeur), numérotées comme à l'écran. */
export const GROUPES_VENTE: Groupe[] = RUBRIQUES.map((r) => ({ n: r.numero, titre: r.titre }));

function champsDePage(page: IdPage): ChampBase[] {
  return (Object.entries(DETAILS) as [IdChamp, Detail][]).filter(([id]) => CHAMPS_VENTE[id].page === page).map(([id, d]) => {
    const def: { libelle: string; aide?: string } = CHAMPS_VENTE[id];
    return {
      id, label: def.libelle, type: d.type, partie: d.partie,
      ...(def.aide ? { aide: def.aide } : {}), ...(d.options ? { options: [...d.options] } : {}),
      ...(d.facultatif ? { facultatif: true } : {}), ...(d.deroulant ? { deroulant: true } : {}),
    };
  });
}

/**
 * Identifiant d'une page dans l'éditeur : « page:client.identite ». Préfixé, il ne se confond jamais avec un champ
 * (« equipement.articles » est à la fois une sous-page et un champ de l'écran).
 */
export const idBloc = (page: IdPage) => `page:${page}`;
export const pageDuBloc = (bloc: string): IdPage | null => {
  const page = bloc.startsWith("page:") ? bloc.slice(5) : "";
  return RUBRIQUES.some((r) => r.pages.some((p) => p.id === page)) ? (page as IdPage) : null;
};

/** Le formulaire « Nouvelle vente » tel que l'éditeur le montre : une page par sous-page, sans « Où en est le dossier ? ». */
export function baseVente(): BaseFormulaire {
  const blocs: BlocBase[] = RUBRIQUES.flatMap((r) => r.pages.map((p) => ({
    id: idBloc(p.id), onglet: r.numero, titre: p.titre, ...(r.pages.length === 1 ? { titreFixe: true } : {}), questions: champsDePage(p.id),
  })));
  return { blocs, groupes: GROUPES_VENTE, verrouilles: VERROUILLES_VENTE, pourquoi: POURQUOI_VENTE, limites: LIMITES_VENTE };
}

// ---------------------------------------------------------------------------- Ce que l'écran applique

export type QuestionVente = {
  id: string; page: IdPage; groupe: number; label: string; type: TypeChampAjoute; options?: string[]; aide?: string;
  facultatif?: boolean; largeur?: "large" | "courte"; condition?: { champ: string; valeur: string };
  /** « Ce que Miya doit en faire » : jamais envoyé au navigateur de l'opticien (pourOpticien). */
  consigne?: string;
};
export type VenteReglee = {
  /** Titres de rubriques renommés, par numéro. */
  rubriques: Record<string, string>;
  /** Titre et introduction réglés des sous-pages. */
  pages: Record<string, { titre?: string; intro?: string }>;
  /** Champs d'origine : libellé, aide ("" : aide retirée), masqué. */
  champs: Record<string, { libelle?: string; aide?: string; masque?: boolean }>;
  /** Place de chaque champ d'origine dans sa page, seulement pour les pages réordonnées. */
  rangs: Record<string, number>;
  /** Questions ajoutées affichées, page par page, dans l'ordre réglé. */
  questions: QuestionVente[];
};

/**
 * Les réglages publiés, rendus applicables par l'écran et le serveur. null : aucun réglage, Nouvelle vente est
 * exactement celle d'origine. Les réglages sont relus contre la base (validerReglages) : rien d'incohérent ne passe.
 */
export function venteReglee(reglages: Reglages | null | undefined): VenteReglee | null {
  try {
    if (!reglages || sansReglage(reglages)) return null;
    const base = baseVente();
    const r = validerReglages(base, reglages).reglages;
    if (sansReglage(r)) return null;
    const sortie: VenteReglee = { rubriques: {}, pages: {}, champs: {}, rangs: {}, questions: [] };
    for (const g of groupesRegles(base, r)) if (r.groupes?.[String(g.n)]) sortie.rubriques[String(g.n)] = g.titre;
    for (const [id, rb] of Object.entries(r.blocs)) {
      const page = pageDuBloc(id);
      const p: { titre?: string; intro?: string } = {};
      if (rb.titre) p.titre = rb.titre;
      if (rb.intro) p.intro = rb.intro;
      if (page && Object.keys(p).length) sortie.pages[page] = p;
    }
    for (const [id, rc] of Object.entries(r.champs)) {
      const c: { libelle?: string; aide?: string; masque?: boolean } = {};
      if (rc.label) c.libelle = rc.label;
      if (rc.aide !== undefined) c.aide = rc.aide;
      if (rc.masque) c.masque = true;
      if (Object.keys(c).length) sortie.champs[id] = c;
    }
    for (const b of vueEditeur(base, r)) {
      if (r.ordreChamps[b.bloc.id]) b.champs.forEach((c, i) => { if (!c.ajoute) sortie.rangs[c.champ.id] = i; });
      const page = pageDuBloc(b.bloc.id);
      for (const c of b.champs) {
        if (!c.ajoute || c.masque || !page) continue;
        const q: QuestionVente = { id: c.champ.id, page, groupe: b.groupe, label: c.champ.label, type: c.champ.type as TypeChampAjoute };
        if (c.champ.options) q.options = [...c.champ.options];
        if (c.champ.aide) q.aide = c.champ.aide;
        if (c.champ.facultatif) q.facultatif = true;
        if (c.champ.large) q.largeur = "large"; else if (c.champ.court) q.largeur = "courte";
        if (c.ajoute.condition) q.condition = { ...c.ajoute.condition };
        if (c.ajoute.consigne) q.consigne = c.ajoute.consigne;
        sortie.questions.push(q);
      }
    }
    return sortie;
  } catch {
    return null;
  }
}

/** Titre d'une rubrique (numéro) tel que l'opticien le voit. */
export function titreRubrique(reglee: VenteReglee | null, numero: number): string {
  return reglee?.rubriques[String(numero)] || (GROUPES_VENTE.find((g) => g.n === numero)?.titre ?? "");
}

// ---------------------------------------------------------------------------- Réponses aux questions ajoutées

/** Nom d'envoi d'une question ajoutée : à part des noms de Nouvelle vente (aucun ne commence par « ajout: »). */
export const nomQuestion = (id: string) => `ajout:${id}`;
export const BORNES_REPONSE = { texte: 500, zone: 2000, valeurs: 60 } as const;
const NOMBRE = /^-?\d{1,12}(?:[.,]\d{1,4})?$/;
const propre = (v: string, max: number) => v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);

/** La fiche du dossier où chaque rubrique est lue (onglets de app/espace/dossiers/[id]). Récapitulatif : vue d'ensemble. */
export const ONGLET_DE_RUBRIQUE: Readonly<Record<number, string>> = {
  1: "documents", 2: "vue-ensemble", 3: "prise-en-charge", 4: "equipements", 5: "facturation", 6: "vue-ensemble",
};

/**
 * Une question ajoutée s'affiche si sa page est proposée pour cette vente et si sa condition est remplie (la
 * question visée s'affiche elle-même). Même règle à l'écran et au serveur.
 */
export function questionVisible(q: QuestionVente, questions: readonly QuestionVente[], valeurs: Readonly<Record<string, readonly string[]>>, pages: readonly string[], vus = new Set<string>()): boolean {
  if (!pages.includes(q.page)) return false;
  if (!q.condition) return true;
  if (vus.has(q.id)) return false;
  vus.add(q.id);
  const cible = questions.find((x) => x.id === q.condition!.champ);
  if (!cible || !questionVisible(cible, questions, valeurs, pages, vus)) return false;
  const v = valeurs[cible.id] ?? [];
  return q.condition.valeur ? v.includes(q.condition.valeur) : v.length > 0;
}

export type ReponseVente = {
  id: string; libelle: string; valeur: string | string[];
  /** Rubrique de la question au moment de la vente, et onglet de la fiche du dossier où la réponse est affichée. */
  rubrique: string; onglet: string;
  consigne?: string;
};

/** Valeurs saisies d'une question (texte nettoyé et borné), sans contrôle. */
function valeursSaisies(form: FormData, q: QuestionVente): string[] {
  const max = q.type === "zone" ? BORNES_REPONSE.zone : BORNES_REPONSE.texte;
  const l = form.getAll(nomQuestion(q.id)).filter((x): x is string => typeof x === "string").map((x) => propre(x, max)).filter(Boolean);
  return q.type === "multi" ? [...new Set(l)].slice(0, BORNES_REPONSE.valeurs) : l.slice(0, 1);
}

/** Une valeur lisible pour Miya et la fiche : une date en JJ/MM/AAAA, plusieurs choix séparés par des virgules. */
export function texteReponse(v: string | string[]): string {
  return (Array.isArray(v) ? v : [v]).map((x) => dateFr(x)).join(", ");
}

/**
 * Lit les réponses aux questions ajoutées d'une vente. Seules les questions affichées comptent : une question
 * requise sans réponse bloque l'envoi avec un message clair ; une valeur hors des choix ou illisible aussi.
 * pages : les sous-pages proposées pour cette vente (pagesVisibles).
 */
export function lireReponsesAjoutees(form: FormData, reglee: VenteReglee | null, pages: readonly string[]): { reponses: ReponseVente[] } | { erreur: string } {
  const questions = reglee?.questions ?? [];
  if (!questions.length) return { reponses: [] };
  const valeurs: Record<string, string[]> = Object.fromEntries(questions.map((q) => [q.id, valeursSaisies(form, q)]));
  const reponses: ReponseVente[] = [];
  for (const q of questions) {
    if (!questionVisible(q, questions, valeurs, pages)) continue;
    const rubrique = titreRubrique(reglee, q.groupe);
    let v = valeurs[q.id];
    if (v.length && q.type === "nombre") {
      const n = v[0].replace(/\s/g, "");
      if (!NOMBRE.test(n)) return { erreur: `Vérifiez « ${q.label} » (rubrique « ${rubrique} ») : un nombre est attendu.` };
      v = [n];
    }
    if (v.length && q.type === "date") {
      const d = lireDate(v[0]);
      if (!d) return { erreur: `Vérifiez « ${q.label} » (rubrique « ${rubrique} ») : une date est attendue.` };
      v = [d];
    }
    if (v.length && (q.type === "choix" || q.type === "multi") && v.some((x) => !(q.options ?? []).includes(x)))
      return { erreur: `Vérifiez « ${q.label} » (rubrique « ${rubrique} ») : choisissez une réponse proposée. Si la liste a changé, rechargez la page.` };
    if (!v.length) {
      if (!q.facultatif) return { erreur: `Répondez à « ${q.label} » (rubrique « ${rubrique} »). Si vous ne voyez pas cette question, rechargez la page : le formulaire a été mis à jour.` };
      continue;
    }
    reponses.push({
      id: q.id, libelle: q.label, valeur: q.type === "multi" ? v : v[0], rubrique, onglet: ONGLET_DE_RUBRIQUE[q.groupe] ?? "vue-ensemble",
      ...(q.consigne ? { consigne: q.consigne } : {}),
    });
  }
  return { reponses };
}

/** Les sous-pages proposées pour un choix de « Où en est le dossier ? » (même règle que l'écran). */
export const pagesDeLaVente = (choix: string): string[] => pagesVisibles({ choix });

/** Ce que lit le robot (missions.instructions) : « Informations ajoutées pour cette vente », avec chaque consigne. */
export function lignesQuestionsAjoutees(reponses: readonly ReponseVente[]): string | null {
  if (!reponses.length) return null;
  return ["Informations ajoutées pour cette vente :",
    ...reponses.map((r) => `- ${r.libelle} : ${texteReponse(r.valeur)}${r.consigne ? `. Ce que Miya doit en faire : ${r.consigne}` : ""}`)].join("\n");
}

// ---------------------------------------------------------------------------- Plusieurs dossiers

/**
 * Plusieurs dossiers : une question des rubriques Documents, Client, Mutuelle et Équipement dépend du client et se
 * pose sur chaque ligne ; une question d'« Après l'accord » ou du Récapitulatif se pose une fois pour tout le lot
 * (comme les réglages communs du lot), sauf si elle n'apparaît que selon la réponse d'une ligne. Seules les questions
 * des pages proposées pour le départ du lot comptent.
 */
export function questionsDuLot(reglee: VenteReglee | null, choix: string): { parLigne: QuestionVente[]; communes: QuestionVente[] } {
  const pages = pagesDeLaVente(choix);
  const questions = (reglee?.questions ?? []).filter((q) => pages.includes(q.page));
  // Une question qui ne s'affiche que selon la réponse d'une ligne se pose elle aussi sur chaque ligne
  const dependDuClient = (q: QuestionVente, vues = new Set<string>()): boolean => {
    if (q.groupe <= 4) return true;
    if (!q.condition || vues.has(q.id)) return false;
    vues.add(q.id);
    const parent = questions.find((x) => x.id === q.condition!.champ);
    return !!parent && dependDuClient(parent, vues);
  };
  return { parLigne: questions.filter((q) => dependDuClient(q)), communes: questions.filter((q) => !dependDuClient(q)) };
}

/** Les questions requises, affichées et sans réponse : leurs libellés (pour dire ce qui manque avant l'envoi). */
export function questionsSansReponse(questions: readonly QuestionVente[], toutes: readonly QuestionVente[], valeurs: Readonly<Record<string, readonly string[]>>, pages: readonly string[]): string[] {
  return questions.filter((q) => !q.facultatif && questionVisible(q, toutes, valeurs, pages) && !(valeurs[q.id] ?? []).some((x) => x.trim())).map((q) => q.label);
}

// ---------------------------------------------------------------------------- Fiche du dossier

export type LigneAjoutee = { label: string; valeur: string };
/**
 * Les réponses enregistrées d'un dossier (champs.vente.questionsAjoutees), telles qu'enregistrées : une question
 * masquée ou supprimée depuis garde sa réponse. Les entrées abîmées sont ignorées ; un document abîmé ne donne rien.
 */
function reponsesEnregistrees(champs: unknown): { libelle: string; valeur: string; onglet: string; consigne?: string }[] {
  const sortie: { libelle: string; valeur: string; onglet: string; consigne?: string }[] = [];
  try {
    const vente = (champs as { vente?: { questionsAjoutees?: unknown } } | null)?.vente;
    const l = Array.isArray(vente?.questionsAjoutees) ? vente.questionsAjoutees.slice(0, 200) : [];
    for (const x of l) {
      const o = (x ?? {}) as Record<string, unknown>;
      const valeur = Array.isArray(o.valeur) ? o.valeur.filter((v): v is string => typeof v === "string") : typeof o.valeur === "string" ? o.valeur : "";
      if (typeof o.libelle !== "string" || !o.libelle.trim() || !texteReponse(valeur)) continue;
      const onglet = typeof o.onglet === "string" && Object.values(ONGLET_DE_RUBRIQUE).includes(o.onglet) ? o.onglet : "vue-ensemble";
      const consigne = typeof o.consigne === "string" ? o.consigne.trim().slice(0, 2000) : "";
      sortie.push({ libelle: o.libelle.slice(0, 300), valeur: texteReponse(valeur).slice(0, 2000), onglet, ...(consigne ? { consigne } : {}) });
    }
  } catch { /* rien plutôt qu'une fiche ou une mission en erreur */ }
  return sortie;
}

/** Les réponses aux questions ajoutées d'un dossier, onglet par onglet de la fiche. La consigne n'y figure jamais. */
export function questionsAjouteesDuDossier(champs: unknown): Record<string, LigneAjoutee[]> {
  const sortie: Record<string, LigneAjoutee[]> = {};
  for (const r of reponsesEnregistrees(champs)) (sortie[r.onglet] ??= []).push({ label: r.libelle, valeur: r.valeur });
  return sortie;
}

/**
 * Les mêmes lignes « Informations ajoutées pour cette vente » qu'au lancement de la vente, relues dans le dossier :
 * pour une mission lancée plus tard depuis le dossier (contexteDossier). null : aucune réponse enregistrée.
 */
export function lignesQuestionsDuDossier(champs: unknown): string | null {
  return lignesQuestionsAjoutees(reponsesEnregistrees(champs).map((r, i) => ({
    id: String(i), libelle: r.libelle, valeur: r.valeur, rubrique: "", onglet: r.onglet, ...(r.consigne ? { consigne: r.consigne } : {}),
  })));
}

// ---------------------------------------------------------------------------- Habillage d'un champ d'origine

/**
 * Libellé, aide et affichage d'un champ de l'écran (ChampVente). Sans réglage : exactement l'habillage d'origine
 * (libellé de la situation, sinon celui du registre ; aide de la situation, sinon celle du registre). Avec réglage :
 * le libellé de la créatrice remplace celui du registre (une situation particulière garde le sien) ; son aide
 * remplace celle du registre, et précède une aide propre à la situation (un avertissement n'est jamais perdu).
 */
export function habillageChamp<A>(reglee: VenteReglee | null, id: string, def: { libelle: string; aide?: string }, situation: { libelle?: string; aide?: A | null }): { titre: string; aides: (string | A)[]; masque: boolean } {
  const r = reglee?.champs[id];
  const titre = situation.libelle ?? r?.libelle ?? def.libelle;
  const aides: (string | A | null | undefined)[] = situation.aide === undefined ? [r?.aide !== undefined ? r.aide : def.aide]
    : situation.aide === null ? [r?.aide] : [r?.aide, situation.aide];
  return { titre, aides: aides.filter((a): a is string | A => a !== null && a !== undefined && a !== ""), masque: !!r?.masque };
}
