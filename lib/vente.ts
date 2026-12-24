import { z } from "zod";

export const EQUIPEMENTS_VENTE = ["Lunettes", "Lentilles", "Autre"] as const;
export const TYPES_OPTIQUES = ["Nouvelle ordonnance", "Dérogation", "Renouvellement avec adaptation (RA)"] as const;
// Le code repère les couvertures et les responsables par leur position : un nouveau choix s'ajoute toujours EN FIN de liste.
export const COUVERTURES = ["CMU / Complémentaire santé solidaire (CSS)", "Mutuelle avec tiers payant", "Mutuelle sans tiers payant", "Sans mutuelle"] as const;
export const RESPONSABLES_VERRES = ["Miya commande les verres", "L’opticien commande les verres", "Verres déjà commandés", "Commande en attente", "Aucune commande nécessaire"] as const;
export const COULEURS_TRANSITION = ["Gris", "Brun", "Vert", "Autre"] as const;
export const ANTIREFLETS = ["Classique", "Filtre lumière bleue", "Sans antireflet"] as const;
export const MAX_PAIRES = 10;
const ref = z.string().regex(/^[a-zA-Z0-9-]{1,60}$/);
const correction = z.object({
  sphere: z.string().max(20).regex(/^[+-]?\d{1,2}(?:[.,]\d{1,2})?$/),
  cylindre: z.string().max(20).regex(/^(?:[+-]?\d{1,2}(?:[.,]\d{1,2})?)?$/),
  axe: z.string().max(3).refine((s) => !s || (/^\d{1,3}$/.test(s) && Number(s) <= 180)),
  addition: z.string().max(20).regex(/^(?:\+?\d{1,2}(?:[.,]\d{1,2})?)?$/),
});
const traitement = {
  id: ref,
  transition: z.enum(["Oui", "Non"]),
  couleur: z.enum(COULEURS_TRANSITION).nullable(),
  antireflet: z.enum(ANTIREFLETS),
  instructions: z.string().max(1000),
};
const paire = z.discriminatedUnion("source", [
  z.object({ source: z.literal("ordonnance"), ...traitement }),
  z.object({ source: z.literal("autre"), od: correction, og: correction, ...traitement }),
]);

export function lireVente(form: FormData) {
  const champ = (k: string) => String(form.get(k) ?? "").trim();
  const equipement = z.enum(EQUIPEMENTS_VENTE).safeParse(champ("type"));
  const typeOptique = z.enum(TYPES_OPTIQUES).safeParse(champ("type_optique") || TYPES_OPTIQUES[0]);
  const couverture = z.enum(COUVERTURES).safeParse(champ("couverture") || COUVERTURES[1]);
  const commande = z.enum(RESPONSABLES_VERRES).safeParse(champ("responsable_verres") || RESPONSABLES_VERRES[3]);
  if (!equipement.success || !couverture.success || (equipement.data === "Lunettes" && (!typeOptique.success || !commande.success))) {
    return { erreur: "Vérifiez l’équipement, le type de dossier et la commande." } as const;
  }
  const lunettes = equipement.data === "Lunettes";
  const responsable = lunettes && commande.success ? commande.data : null;
  if (couverture.data === COUVERTURES[2] && !["oui", "non"].includes(champ("rechercher_garanties"))) {
    return { erreur: "Indiquez si Miya doit rechercher les garanties." } as const;
  }
  const recherche = couverture.data === COUVERTURES[2] && champ("rechercher_garanties") === "oui";
  const facturation = recherche ? z.enum(["directe", "validation"]).safeParse(champ("apres_garanties")) : null;
  if (facturation && !facturation.success) return { erreur: "Indiquez si Miya doit facturer ou attendre votre validation." } as const;
  let paires: z.infer<typeof paire>[] = [];
  if (responsable === RESPONSABLES_VERRES[0]) {
    const ids = z.array(ref).min(1).max(MAX_PAIRES).safeParse(form.getAll("paire"));
    if (!ids.success || new Set(ids.data).size !== ids.data.length) return { erreur: "Ajoutez au moins une paire de verres valide." } as const;
    const oeil = (id: string, cote: string) => Object.fromEntries(["sphere", "cylindre", "axe", "addition"].map(
      (mesure) => [mesure, champ(`paire_${id}_${cote}_${mesure}`)]));
    const valide = z.array(paire).safeParse(ids.data.map((id) => ({
      id, source: id === "ordonnance" ? "ordonnance" : "autre", transition: champ(`paire_${id}_transition`),
      couleur: champ(`paire_${id}_transition`) === "Oui" ? champ(`paire_${id}_couleur`) || null : null,
      antireflet: champ(`paire_${id}_antireflet`), instructions: champ(`paire_${id}_instructions`), od: oeil(id, "od"), og: oeil(id, "og"),
    })));
    if (!valide.success) return { erreur: "Vérifiez les corrections OD et OG et les traitements de chaque paire." } as const;
    paires = valide.data;
    if (paires.some((p) => p.source === "autre") && champ("correction_autorisee") !== "on") {
      return { erreur: "Confirmez votre autorisation pour les corrections différentes." } as const;
    }
  }
  return { vente: {
    equipement: equipement.data, typeOptique: lunettes && typeOptique.success ? typeOptique.data : null,
    avecLentilles: lunettes && champ("avec_lentilles") === "on", couverture: couverture.data,
    garanties: recherche && facturation?.success ? { apres: facturation.data, statut: "a_rechercher" as const } : null,
    commande: responsable ? { responsable, paires, correctionAutorisee: paires.some((p) => p.source === "autre") } : null,
  } } as const;
}
export type ChoixVente = NonNullable<ReturnType<typeof lireVente>["vente"]>;

/**
 * Ce que déclenche « lancer » à la création d'une vente. Le responsable de la commande des verres ne retient
 * jamais la demande : que l'opticien commande, que Miya commande ou que les verres soient déjà commandés,
 * la prise en charge part quand même vers le robot, avec ce choix écrit dans la mission.
 */
export function suiteDeVente(v: ChoixVente, o: { lancer: boolean; parcours: boolean; echecsDocuments: number }) {
  if (!o.lancer) return { suite: "aucune" } as const;
  const motifs = [
    o.parcours && "point de départ personnalisé",
    (v.garanties || v.couverture === COUVERTURES[2]) && "vente sans tiers payant",
    o.echecsDocuments > 0 && "pièce non enregistrée",
    v.typeOptique === TYPES_OPTIQUES[1] && "dérogation",
  ].filter((m): m is string => !!m);
  return motifs.length ? { suite: "preparation", motifs } as const : { suite: "mission" } as const;
}

/** La consigne de commande des verres, dite en clair au robot (elle accompagne les choix enregistrés de la vente). */
export function consigneCommande(v: ChoixVente): string | null {
  switch (v.commande?.responsable) {
    case RESPONSABLES_VERRES[0]:
      return "Commande des verres : confiée à Miya, pour les paires enregistrées. Elle ne se passe qu’à l’étape de commande, jamais avant l’accord de prise en charge.";
    case RESPONSABLES_VERRES[1]:
      return "Commande des verres : l’opticien commande lui-même. Ne passe AUCUNE commande de verres. La demande de prise en charge reste à faire.";
    case RESPONSABLES_VERRES[2]:
      return "Commande des verres : les verres sont déjà commandés. Ne passe AUCUNE commande de verres. La demande de prise en charge reste à faire.";
    case RESPONSABLES_VERRES[3]:
      return "Commande des verres : en attente. Ne passe aucune commande de verres sans nouvelle consigne de l’opticien.";
    case RESPONSABLES_VERRES[4]:
      return "Commande des verres : aucune commande nécessaire pour cette vente. Ne passe AUCUNE commande de verres.";
    default:
      return null;
  }
}

/**
 * La ligne « correction » écrite dans la mission. Seul un renouvellement adapté exige une nouvelle correction saisie :
 * pour une demande ordinaire, Miya la lit sur l'ordonnance jointe ou sur la visite du logiciel, sans rien demander d'avance.
 */
export function ligneCorrection(o: { od: string; og: string; ra: boolean; piecesJointes: boolean }): string {
  if (o.od || o.og) return `${o.ra ? "Nouvelle correction" : "Correction"} : OD ${o.od || "non fournie"} ; OG ${o.og || "non fournie"}`;
  if (o.ra) return "Nouvelle correction : NON FOURNIE — demande-la à l'opticien (demander_prise_en_main) avant de créer quoi que ce soit.";
  return o.piecesJointes
    ? "Correction : à lire sur l'ordonnance jointe à la mission. Sans ordonnance lisible, reprends celle de la visite existante dans le logiciel ; s'il n'y en a aucune, demande-la à l'opticien (demander_prise_en_main)."
    : "Correction : aucune pièce jointe. Reprends l'ordonnance de la visite existante dans le logiciel ; s'il n'y en a aucune, demande-la à l'opticien (demander_prise_en_main) avant de créer la visite.";
}

export const CONDITIONS_VENTE = {
  lunettes: "Équipement lunettes", lentilles: "Équipement ou sous-dossier lentilles", ra: "Renouvellement avec adaptation",
  derogation: "Dérogation", css: "CMU / CSS", tiers_payant: "Mutuelle avec tiers payant", sans_tiers_payant: "Mutuelle sans tiers payant",
  garanties: "Recherche des garanties demandée", commande_miya: "Commande des verres par Miya",
} as const;
type Condition = keyof typeof CONDITIONS_VENTE;
export function conditionVente(c: Condition, v: ChoixVente): boolean {
  return {
    lunettes: v.equipement === "Lunettes", lentilles: v.equipement === "Lentilles" || v.avecLentilles,
    ra: v.typeOptique === TYPES_OPTIQUES[2], derogation: v.typeOptique === TYPES_OPTIQUES[1],
    css: v.couverture === COUVERTURES[0], tiers_payant: v.couverture === COUVERTURES[1], sans_tiers_payant: v.couverture === COUVERTURES[2],
    garanties: !!v.garanties, commande_miya: v.commande?.responsable === RESPONSABLES_VERRES[0],
  }[c];
}

/** Les choix d'une vente tels qu'ils sont gardés dans le dossier et la mission (objet venu de la base, donc à vérifier). */
export function estChoixVente(v: unknown): v is ChoixVente {
  return !!v && typeof v === "object" && (EQUIPEMENTS_VENTE as readonly string[]).includes(String((v as { equipement?: unknown }).equipement))
    && (COUVERTURES as readonly string[]).includes(String((v as { couverture?: unknown }).couverture));
}

// ---------------------------------------------------------------------------------------------------------
// Les six rubriques de « Nouvelle vente » : listes de choix (identifiant enregistré + libellé affiché) et
// lecture du formulaire. Le contrat complet des champs est écrit dans docs/nouvelle-vente-processus.md.

/** Les quatre boutons qui remplacent la case « Miya lance la suite tout de suite ». */
export const MODES_VENTE = [
  { id: "brouillon", label: "Enregistrer en brouillon" },
  { id: "preparer", label: "Préparer sans envoyer" },
  { id: "confier", label: "Confier à Miya" },
  { id: "confier_suivant", label: "Confier à Miya et créer le dossier suivant" },
] as const;
export type ModeVente = (typeof MODES_VENTE)[number]["id"];
/** Valeur écrite dans `donnees.vente.mode` quand la mission ne doit rien transmettre. */
export const MODE_SANS_ENVOI = "preparer_sans_envoyer";

/**
 * Le bouton choisi. Sans champ `mode` (ancien formulaire), la case `lancer` garde son sens : cochée, on confie ;
 * décochée, on enregistre sans rien lancer. Une valeur inconnue rend null : rien n'est lancé par erreur.
 */
export function modeDeVente(form: FormData): ModeVente | null {
  const mode = String(form.get("mode") ?? "").trim();
  if (!mode) return form.get("lancer") === "on" ? "confier" : "brouillon";
  return MODES_VENTE.find((m) => m.id === mode)?.id ?? null;
}

export const CHOIX_VISITE = [
  { id: "auto", label: "Miya décide automatiquement" },
  { id: "nouvelle", label: "Créer une nouvelle visite" },
  { id: "existante", label: "Reprendre une visite existante" },
  { id: "devis", label: "Reprendre un devis existant" },
] as const;
/** Précisions d'équipement, en plus de l'équipement principal (plusieurs choix possibles). */
export const EQUIPEMENTS_DETAIL = ["Deuxième paire", "Solaire correcteur", "Monture seule", "Verres seuls"] as const;
export const CHOIX_ARTICLES = [
  { id: "miya", label: "Miya choisit selon les garanties et mes règles" },
  { id: "precise", label: "Je précise certains articles" },
  { id: "tout", label: "Je renseigne tout" },
  { id: "devis", label: "Reprendre le devis du logiciel" },
] as const;
/** « Quand classer dans À facturer ? » Le classement n'émet jamais de facture. */
export const CLASSEMENTS = [
  { id: "accord", label: "Dès l’accord" },
  { id: "jours", label: "Dans X jours, du lundi au vendredi" },
  { id: "reception", label: "À réception complète" },
  { id: "date", label: "À une date" },
  { id: "autorisation", label: "Sur mon autorisation" },
  { id: "autre", label: "Autre condition" },
] as const;
export const DEVIS_SIGNE = [
  { id: "exige", label: "Oui, le devis signé est exigé" },
  { id: "non_exige", label: "Non, sauf si la mutuelle l’exige" },
  { id: "mutuelle", label: "Selon ce qu’exige la mutuelle" },
] as const;
export const ETATS_DEVIS = [
  { id: "a_faire_signer", label: "À faire signer" },
  { id: "signe", label: "Signé" },
  { id: "a_verifier", label: "À vérifier" },
] as const;
/** « Qui effectue la suite ? » : une réponse par opération, reliée aux autorisations du magasin. */
export const SUITES_APRES_ACCORD = [
  { id: "facture", champ: "suite_facture", label: "Émission de la facture", operations: ["auto.facture"] },
  { id: "envoiMutuelle", champ: "suite_envoi_mutuelle", label: "Transmission à la mutuelle", operations: ["auto.envoi_facture"] },
  { id: "teletransmission", champ: "suite_teletransmission", label: "Télétransmission Sécu", operations: ["auto.teletransmission"] },
  { id: "paiements", champ: "suite_paiements", label: "Suivi des paiements", operations: ["auto.relance", "auto.lettrage"] },
] as const;
/** Qui fait une opération pour cette vente. Sans réponse, c'est le réglage du magasin qui vaut. */
export const QUI_FAIT = [
  { id: "seule", label: "Miya le fait seule" },
  { id: "valider", label: "Miya prépare, je valide" },
  { id: "jamais", label: "Je m’en occupe" },
] as const;
export type QuiFait = (typeof QUI_FAIT)[number]["id"];
export const PRIORITES = [
  { id: "normale", label: "Normale" },
  { id: "urgente", label: "Urgente" },
  { id: "tres_urgente", label: "Très urgente" },
] as const;
export const DEBUTS = [
  { id: "maintenant", label: "Immédiatement" },
  { id: "date", label: "À une date et une heure" },
  { id: "evenement", label: "À un événement particulier" },
  { id: "pieces", label: "Dès réception des pièces nécessaires" },
] as const;
/** Valeur enregistrée quand la plateforme n'est pas connue (libellé affiché : « Je ne sais pas / À identifier »). */
export const PLATEFORME_INCONNUE = "Je ne sais pas";
export const PLATEFORME_AUTRE = "Autre";
/** Types de pièce proposés dans la rubrique Documents (le type reste corrigeable ; une pièce non reconnue est « Autre »). */
export const TYPES_PIECE_VENTE = [
  "Ordonnance lunettes", "Ordonnance lentilles", "Ordonnance d’origine", "Carte mutuelle", "Carte mutuelle 2", "Attestation C2S",
  "Attestation Vitale", "Tableau de garanties", "Devis", "Devis signé", "Accord PEC", "Justificatif de commande", "Bon de livraison",
  "Facture", "Décompte", "Autre",
] as const;

/**
 * Comment une pièce est rangée : toute ordonnance (lunettes, lentilles, d'origine) est rangée sous le type
 * « Ordonnance », le seul que le rangement traite comme temporaire ; sa précision passe devant le nom du fichier.
 */
export function pieceRangee(type: string): { type: string; prefixe: string } {
  const t = type.trim();
  const m = /^ordonnance\b\s*(.*)$/i.exec(t);
  if (m) return { type: "Ordonnance", prefixe: m[1].trim() };
  return { type: t || "Autre", prefixe: "" };
}

const idsDe = <T extends readonly { id: string }[]>(liste: T) => liste.map((x) => x.id) as [T[number]["id"], ...T[number]["id"][]];
const MONTANT = /^\d{1,5}(?:[.,]\d{1,2})?$/;

/** Une date saisie (« 2026-12-20 » ou « 20/12/2026 ») rendue en AAAA-MM-JJ ; "" si vide, null si illisible. */
export function lireDate(saisie: string): string | null {
  const s = saisie.trim();
  if (!s) return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s), fr = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (!iso && !fr) return null;
  const [a, m, j] = (iso ? [iso[1], iso[2], iso[3]] : [fr![3], fr![2], fr![1]]).map(Number);
  const d = new Date(Date.UTC(a, m - 1, j));
  if (a < 1900 || a > 2100 || d.getUTCMonth() !== m - 1 || d.getUTCDate() !== j) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(j).padStart(2, "0")}`;
}
/** AAAA-MM-JJ affiché JJ/MM/AAAA (toute autre valeur est rendue telle quelle). */
export const dateFr = (iso: string) => /^(\d{4})-(\d{2})-(\d{2})$/.test(iso) ? iso.split("-").reverse().join("/") : iso;

/** Retire les valeurs vides d'un objet (récursif) : la mission ne reçoit que ce que l'opticien a réellement rempli. */
export function sansVides<T>(v: T): T | undefined {
  if (v === null || v === undefined || v === "" || v === false) return undefined;
  if (Array.isArray(v)) { const l = v.map(sansVides).filter((x) => x !== undefined); return (l.length ? l : undefined) as T | undefined; }
  if (typeof v === "object") {
    const o = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, sansVides(x)]).filter(([, x]) => x !== undefined));
    return (Object.keys(o).length ? o : undefined) as T | undefined;
  }
  return v;
}

/**
 * Les champs des six rubriques qui ne font pas partie des choix d'origine (lireVente). Tout est facultatif :
 * l'ancien formulaire, qui n'envoie que téléphone, mutuelle, plateforme, corrections et notes, reste accepté.
 * Un texte trop long est coupé ; un choix ou une date illisible rend une erreur qui nomme le champ.
 */
export function lireFiche(form: FormData) {
  const champ = (k: string, max = 200) => String(form.get(k) ?? "").trim().slice(0, max);
  const erreurs: string[] = [];
  const choix = <T extends string>(k: string, valeurs: readonly T[], nom: string): T | "" => {
    const v = champ(k);
    if (!v) return "";
    if ((valeurs as readonly string[]).includes(v)) return v as T;
    erreurs.push(nom);
    return "";
  };
  const date = (k: string, nom: string) => { const d = lireDate(champ(k)); if (d === null) erreurs.push(nom); return d ?? ""; };
  const montant = (k: string, nom: string) => {
    const v = champ(k).replace(/\s|€/g, "");
    if (!v) return "";
    if (!MONTANT.test(v)) { erreurs.push(nom); return ""; }
    return v.replace(",", ".");
  };
  const oeil = (cote: "od" | "og") => {
    const mesures = Object.fromEntries(["sphere", "cylindre", "axe", "addition"].map((m) => [m, champ(`${cote}_${m}`, 20)]));
    if (!Object.values(mesures).some(Boolean)) return { texte: champ(cote), detail: null };
    const lue = correction.safeParse(mesures);
    if (!lue.success) { erreurs.push(`la correction ${cote.toUpperCase()}`); return { texte: champ(cote), detail: null }; }
    const d = lue.data;
    const texte = [`sphère ${d.sphere}`, d.cylindre && `cylindre ${d.cylindre}`, d.axe && `axe ${d.axe}°`, d.addition && `addition ${d.addition}`].filter(Boolean).join(", ");
    return { texte: champ(cote) || texte, detail: d };
  };
  const od = oeil("od"), og = oeil("og");
  const rac = champ("exception_rac").replace(/\s|%/g, "");
  if (rac && !(/^\d{1,3}$/.test(rac) && Number(rac) <= 100)) erreurs.push("le plafond de reste à charge");
  const plateforme = champ("plateforme", 120) === "À identifier" ? PLATEFORME_INCONNUE : champ("plateforme", 120);
  const equipements = [...new Set(form.getAll("equipements").map(String))];
  if (equipements.some((e) => !(EQUIPEMENTS_DETAIL as readonly string[]).includes(e))) erreurs.push("les précisions d’équipement");
  const transition = champ("transition");
  const quiFait = idsDe(QUI_FAIT);
  const fiche = {
    client: {
      nom: champ("nom", 80), prenom: champ("prenom", 80), naissance: date("naissance", "la date de naissance"),
      telephone: champ("telephone", 40), email: champ("email", 120), adresse: champ("adresse", 300),
      assure: champ("assure", 120), adherent: champ("adherent", 60), numeroClient: champ("numero_client", 60),
    },
    visite: { choix: choix("visite", idsDe(CHOIX_VISITE), "le choix de la visite"), reference: champ("visite_reference", 120) },
    organisme: {
      mutuelle: champ("mutuelle"), plateforme,
      plateformeAutre: plateforme === PLATEFORME_AUTRE ? champ("plateforme_autre", 120) : "", reseau: champ("reseau", 120),
    },
    mutuelle2: { nom: champ("mutuelle2"), plateforme: champ("plateforme2", 120), adherent: champ("adherent2", 60) },
    demande: { reference: champ("pec_reference", 80), date: date("pec_date", "la date de la demande") },
    accord: { montant: montant("accord_montant", "le montant de l’accord"), date: date("accord_date", "la date de l’accord"), validite: date("accord_validite", "la fin de validité de l’accord") },
    facture: { numero: champ("facture_numero", 80), date: date("facture_date", "la date de la facture"), envoyee: choix("facture_envoyee", ["oui", "non"] as const, "l’envoi de la facture") },
    equipements, articles: choix("articles", idsDe(CHOIX_ARTICLES), "le choix des articles"),
    correction: { od: od.texte, og: og.texte, detail: od.detail || og.detail ? { od: od.detail, og: og.detail } : null,
      date: date("ordonnance_date", "la date de l’ordonnance"), prescripteur: champ("prescripteur", 120) },
    monture: { designation: champ("monture"), prix: montant("prix_monture", "le prix de la monture") },
    verres: { designation: champ("verres"), verrier: champ("verrier", 120) },
    transition: transition === "Oui" ? "Oui" : transition === "Non" ? "Non" : "", couleur: transition === "Oui" ? champ("couleur", 40) : "",
    lentilles: { od: champ("lentilles_od"), og: champ("lentilles_og"), boites: champ("lentilles_boites", 60) },
    apresAccord: {
      commande: { fournisseur: champ("commande_fournisseur", 120), reference: champ("commande_reference", 80), date: date("commande_date", "la date de la commande"),
        livraison: date("commande_livraison", "la date de livraison prévue"), reprise: champ("commande_reprise", 300), consignes: champ("commande_consignes", 500) },
      classement: { quand: choix("classement", idsDe(CLASSEMENTS), "le classement « À facturer »"), valeur: champ("classement_valeur", 120) },
      devis: { exige: choix("devis_signe", idsDe(DEVIS_SIGNE), "le devis signé"), etat: choix("devis_etat", idsDe(ETATS_DEVIS), "l’état du devis") },
      suites: Object.fromEntries(SUITES_APRES_ACCORD.map((s) => [s.id, choix(s.champ, quiFait, `« ${s.label} »`)])) as Record<(typeof SUITES_APRES_ACCORD)[number]["id"], QuiFait | "">,
    },
    exceptions: { racPlafond: rac, budget: montant("exception_budget", "le budget du devis"), validerAvantEnvoi: form.get("valider_avant_envoi") === "on" },
    debut: { quand: choix("debut", idsDe(DEBUTS), "le début souhaité"), valeur: champ("debut_valeur", 120) },
    priorite: choix("priorite", idsDe(PRIORITES), "la priorité"),
    notes: champ("notes", 2000),
  };
  const classement = fiche.apresAccord.classement;
  if (classement.quand === "jours" && !/^\d{1,2}$/.test(classement.valeur)) erreurs.push("le nombre de jours avant le classement « À facturer »");
  if (classement.quand === "date") { const d = lireDate(classement.valeur); if (!d) erreurs.push("la date du classement « À facturer »"); else classement.valeur = d; }
  if (fiche.debut.quand && fiche.debut.quand !== "maintenant" && fiche.debut.quand !== "pieces" && !fiche.debut.valeur) erreurs.push("le début souhaité (date ou événement)");
  if (erreurs.length) return { erreur: `Vérifiez ${erreurs.join(", ")}.` } as const;
  return { fiche } as const;
}
export type FicheVente = NonNullable<ReturnType<typeof lireFiche>["fiche"]>;

/** Nom affiché du dossier : le champ d'origine « NOM Prénom », sinon nom et prénom des nouvelles rubriques. */
export function titreDeVente(titre: string, fiche: Pick<FicheVente, "client">): string {
  return titre.trim() || [fiche.client.nom.toLocaleUpperCase("fr"), fiche.client.prenom].filter(Boolean).join(" ").trim();
}

/**
 * « Préparer sans envoyer » : écrit EN TÊTE des instructions de la mission. Le robot en service ne connaît pas
 * `donnees.vente.mode` : c'est ce texte qui l'empêche de transmettre, commander ou facturer.
 */
export const CONSIGNE_SANS_ENVOI =
  "PRÉPARER SANS ENVOYER — consigne prioritaire de l'opticien, valable pour toute cette mission et plus forte que la procédure ci-dessous : " +
  "ne transmets RIEN à l'extérieur (aucune demande de prise en charge, aucun envoi à une mutuelle, à une plateforme, à un fournisseur ou à la Sécu, aucun e-mail), " +
  "ne passe AUCUNE commande, ne crée, n'émets et n'envoie AUCUNE facture, ne valide aucun écran d'envoi. " +
  "Prépare tout jusqu'au dernier écran sans valider, puis arrête-toi et préviens l'opticien (demander_prise_en_main) en lui disant ce qui est prêt.";

/**
 * « Début souhaité » autre que « Immédiatement » : écrit EN TÊTE du contexte de la mission. Le site retient aussi la
 * mission (« à valider ») : l'opticien la lance le moment venu. Ce texte protège si le robot la prend malgré tout.
 */
export function consigneDebut(d: { quand: string; valeur: string }): string | null {
  if (!d.quand || d.quand === "maintenant") return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(d.valeur);
  const quand = d.quand === "date" ? `le ${m ? `${dateFr(m[1])} à ${m[2]}` : d.valeur}`
    : d.quand === "evenement" ? `l'événement « ${d.valeur} »` : "la réception des pièces nécessaires";
  return `DÉBUT SOUHAITÉ — consigne de l'opticien, plus forte que la procédure : n'agis pas avant ${quand}. ` +
    "Si ce moment n'est pas atteint, ou si tu ne peux pas le vérifier, ne fais rien et préviens l'opticien (demander_prise_en_main).";
}

const libelleDe = (l: readonly { id: string; label: string }[], id: string) => l.find((x) => x.id === id)?.label ?? id;
const joindre = (morceaux: (string | false | null | undefined)[], sep = ", ") => morceaux.filter(Boolean).join(sep);

// La plateforme d'une vente « Je ne sais pas / À identifier » ou « Autre », dite au robot (23/12, l'opticienne : « je ne
// veux pas que Miya me demande sur quel site aller ») : elle renvoie à la consigne « site du dossier » écrite en tête des
// instructions (lib/sites-dossier.ts), jamais à une question à l'opticien. Jamais un portail pris au hasard.
const RENVOI_SITE_DU_DOSSIER = "sinon le site du dossier indiqué en tête des instructions (consigne « site du dossier »), à ouvrir toi-même. " +
  "Ne demande pas à l'opticien sur quel site aller ; ne prends jamais un portail qui n'est ni sur la carte ni dans cette consigne";
/** « Je ne sais pas / À identifier » : la plateforme écrite sur la carte, sinon le site du dossier. */
export const PLATEFORME_A_IDENTIFIER = `à identifier sur la carte du client (la plateforme de tiers payant écrite sur la carte ; ${RENVOI_SITE_DU_DOSSIER})`;
/** « Autre » : le nom lu sur la carte par l'opticien est la plateforme du dossier. */
export const plateformeAutreLue = (nom: string) => nom.trim()
  ? `${nom.trim()} (nom lu sur la carte par l'opticien) : c'est la plateforme de ce dossier ; suis la consigne « site du dossier » en tête ` +
    "des instructions (ouvre son accès toi-même, sans demander à l'opticien sur quel site aller)"
  : `autre, nom non indiqué : à lire sur la carte du client (${RENVOI_SITE_DU_DOSSIER})`;

/**
 * Les missions créées avant le 23/12 gardent les anciennes phrases de lignesFiche (« ne choisis pas un portail
 * seulement parce qu'un accès existe », « portail à faire confirmer par l'opticien ») : à chaque reprise, elles sont
 * remplacées par les nouvelles, qui renvoient au site du dossier. Rien d'autre ne change.
 */
export function consignesPlateformeAJour(instructions: string): string {
  return instructions
    .replace(/à identifier sur la carte \(ne choisis pas un portail seulement parce qu'un accès existe\)/g, PLATEFORME_A_IDENTIFIER)
    .replace(/Autre(?: \(nom lu sur la carte : ([^)\n]*)\))? — portail à faire confirmer par l'opticien, n'en choisis aucun toi-même/g,
      (_t, nom: string | undefined) => plateformeAutreLue(nom ?? ""));
}

/**
 * « Dans X jours » : c'est le site qui passe le dossier « À facturer » le jour venu (passage horaire,
 * lib/a-facturer-apres-accord.ts). Le robot n'a rien à programmer ni à classer lui-même.
 */
export const CLASSEMENT_PAR_MIYA = "Miya le fait toute seule le jour venu, d'après la date de l'accord : tu n'as rien à programmer, " +
  "ni dans Miya ni dans le logiciel, et tu ne changes pas l'étape du dossier toi-même. ";

/**
 * Le bloc d'informations des six rubriques, écrit pour le robot (une ligne par sujet, seulement ce qui est rempli).
 * Les choix d'origine (équipement, couverture, commande, correction OD/OG) ont déjà leurs lignes dans la mission.
 */
export function lignesFiche(f: FicheVente): string[] {
  const c = f.client, o = f.organisme, a = f.apresAccord, cmd = a.commande;
  const identite = joindre([c.nom && c.prenom ? `${c.nom.toLocaleUpperCase("fr")} ${c.prenom}` : c.nom || c.prenom,
    c.naissance && `né(e) le ${dateFr(c.naissance)}`, c.telephone && `tél. ${c.telephone}`, c.email && `e-mail ${c.email}`, c.adresse && `adresse ${c.adresse}`]);
  // « Je ne sais pas » et « Autre » renvoient au site du dossier (consigne en tête des instructions), sans question
  const plateforme = o.plateforme === PLATEFORME_AUTRE ? plateformeAutreLue(o.plateformeAutre)
    : o.plateforme === PLATEFORME_INCONNUE ? PLATEFORME_A_IDENTIFIER : o.plateforme;
  const articles = f.articles && libelleDe(CHOIX_ARTICLES, f.articles);
  const suites = SUITES_APRES_ACCORD.filter((s) => a.suites[s.id]).map((s) => `${s.label} : ${libelleDe(QUI_FAIT, a.suites[s.id])}`);
  const classement = a.classement.quand && (a.classement.quand === "jours" ? `${a.classement.valeur} jour(s) après l'accord, du lundi au vendredi`
    : a.classement.quand === "date" ? `le ${dateFr(a.classement.valeur)}`
    : joindre([libelleDe(CLASSEMENTS, a.classement.quand), a.classement.valeur], " : "));
  const lignes = [
    identite && `Identité du client : ${identite}`,
    c.assure && `Assuré principal : ${c.assure}`,
    joindre([c.adherent && `n° d'adhérent ${c.adherent}`, c.numeroClient && `n° client du logiciel ${c.numeroClient}`]),
    f.visite.choix && `Visite : ${libelleDe(CHOIX_VISITE, f.visite.choix)}${f.visite.reference ? ` (${f.visite.reference})` : ""}`,
    joindre([o.mutuelle && `Mutuelle : ${o.mutuelle}`, o.plateforme && `plateforme : ${plateforme}`, o.reseau && `réseau de soins : ${o.reseau}`]),
    f.mutuelle2.nom && `Deuxième mutuelle : ${joindre([f.mutuelle2.nom, f.mutuelle2.plateforme && `plateforme ${f.mutuelle2.plateforme}`, f.mutuelle2.adherent && `n° d'adhérent ${f.mutuelle2.adherent}`])}. Deux cartes ne font pas deux ventes ; si elle exige facture et décompte de la première, attends la consigne de l'opticien.`,
    (f.demande.reference || f.demande.date) && `Demande de prise en charge existante : ${joindre([f.demande.reference && `référence ${f.demande.reference}`, f.demande.date && `du ${dateFr(f.demande.date)}`])}`,
    (f.accord.montant || f.accord.date || f.accord.validite) && `Accord reçu : ${joindre([f.accord.montant && `${f.accord.montant} €`, f.accord.date && `le ${dateFr(f.accord.date)}`, f.accord.validite && `valable jusqu'au ${dateFr(f.accord.validite)}`])}`,
    (f.facture.numero || f.facture.date || f.facture.envoyee) && `Facture existante : ${joindre([f.facture.numero && `n° ${f.facture.numero}`, f.facture.date && `du ${dateFr(f.facture.date)}`, f.facture.envoyee === "oui" ? "déjà envoyée à la mutuelle" : f.facture.envoyee === "non" && "pas encore envoyée à la mutuelle"])}`,
    f.equipements.length && `Équipements en plus : ${f.equipements.join(", ")}`,
    articles && `Articles : ${articles}`,
    (f.correction.date || f.correction.prescripteur) && `Ordonnance : ${joindre([f.correction.date && `du ${dateFr(f.correction.date)}`, f.correction.prescripteur && `prescripteur ${f.correction.prescripteur}`])}`,
    (f.monture.designation || f.monture.prix) && `Monture : ${joindre([f.monture.designation, f.monture.prix && `${f.monture.prix} €`])}`,
    (f.verres.designation || f.verres.verrier) && `Verres : ${joindre([f.verres.designation, f.verres.verrier && `verrier ${f.verres.verrier}`])}`,
    (f.lentilles.od || f.lentilles.og || f.lentilles.boites) && `Lentilles : ${joindre([f.lentilles.od && `OD ${f.lentilles.od}`, f.lentilles.og && `OG ${f.lentilles.og}`, f.lentilles.boites && `boîtes ${f.lentilles.boites}`], " ; ")}`,
    (cmd.fournisseur || cmd.reference || cmd.date || cmd.livraison) && `Commande déjà passée : ${joindre([cmd.fournisseur && `fournisseur ${cmd.fournisseur}`, cmd.reference && `référence ${cmd.reference}`, cmd.date && `du ${dateFr(cmd.date)}`, cmd.livraison && `livraison prévue le ${dateFr(cmd.livraison)}`])}`,
    cmd.reprise && `Commande en attente, reprise à : ${cmd.reprise}`,
    cmd.consignes && `Consignes de commande : ${cmd.consignes}`,
    classement && `Classer « À facturer » : ${classement}. ${a.classement.quand === "jours" ? CLASSEMENT_PAR_MIYA : ""}Le classement n'émet pas de facture.`,
    (a.devis.exige || a.devis.etat) && `Devis signé : ${joindre([a.devis.exige && libelleDe(DEVIS_SIGNE, a.devis.exige), a.devis.etat && `état ${libelleDe(ETATS_DEVIS, a.devis.etat).toLocaleLowerCase("fr")}`])}`,
    suites.length && `Qui fait la suite : ${suites.join(" ; ")}`,
    f.exceptions.racPlafond && `Plafond de reste à charge pour cette vente : ${f.exceptions.racPlafond} % du total net`,
    f.exceptions.budget && `Budget du devis pour cette vente : ${f.exceptions.budget} €`,
    f.exceptions.validerAvantEnvoi && "Validation avant envoi demandée pour cette vente : prépare, n'envoie rien et demande la validation de l'opticien avant chaque envoi.",
    f.debut.quand && f.debut.quand !== "maintenant" && `Début souhaité : ${joindre([libelleDe(DEBUTS, f.debut.quand), f.debut.valeur], " : ")}`,
    f.priorite && f.priorite !== "normale" && `Priorité : ${libelleDe(PRIORITES, f.priorite).toLocaleLowerCase("fr")} (elle ne change aucune autorisation)`,
    f.notes && `Remarques : ${f.notes}`,
  ];
  return lignes.filter((l): l is string => typeof l === "string" && !!l);
}

/**
 * « Préparer sans envoyer » : « Qui fait la suite » ne peut pas dire « Miya le fait seule » dans la mission (la fiche
 * enregistrée garde le choix de l'opticien). « Miya le fait seule » y devient « Miya prépare, je valide ».
 */
export function ficheSansEnvoi(f: FicheVente): FicheVente {
  const suites = Object.fromEntries(Object.entries(f.apresAccord.suites).map(([k, v]) => [k, v === "seule" ? "valider" : v])) as FicheVente["apresAccord"]["suites"];
  return { ...f, apresAccord: { ...f.apresAccord, suites } };
}

/** Les champs d'origine du dossier (lib/dossiers.ts, CHAMPS) que les rubriques remplissent. Une valeur vide n'est pas écrite. */
export function champsDepuisFiche(f: FicheVente): Record<string, string> {
  return Object.fromEntries(Object.entries({
    mutuelle: f.organisme.mutuelle, numero_pec: f.demande.reference,
    monture: f.monture.designation, prix_monture: f.monture.prix, verres: f.verres.designation,
    transition: f.transition, couleur: f.transition === "Oui" ? f.couleur : "",
  }).filter(([, v]) => v));
}
