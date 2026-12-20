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
