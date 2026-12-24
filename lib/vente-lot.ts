// Mode « Plusieurs dossiers » de Nouvelle vente : une ligne par dossier, chaque ligne devient sa propre vente.
// L'écran envoie les lignes une par une à la même action que « Un dossier à la fois » (lancerVente), chacune avec son
// propre identifiant : une ligne en erreur ou en attente ne retient pas les autres, et renvoyer une ligne déjà
// créée (double clic, coupure juste après l'envoi) retrouve son dossier au lieu d'en créer un second.
// Fonctions pures, utilisables par l'écran comme par le serveur et les tests.
import { nomQuestion } from "./formulaire-vente";
import { memePlateforme } from "./facturation-portail";
import { cleBeneficiaire } from "./pec-mixte";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MAX_LIGNES_LOT = 60;
export const EQUIPEMENTS_LOT = ["Lunettes", "Lentilles"] as const;

export type PieceLot = { fichier: Blob; type: string; nom?: string };
export type LigneLot = {
  /** Identifiant de la vente (`vente_id`), tiré une fois à la création de la ligne et jamais changé ensuite. */
  id: string;
  /** Numéro affiché (1, 2, 3…). */
  numero: number;
  /** Bénéficiaire, « NOM Prénom ». */
  beneficiaire: string;
  equipement: (typeof EQUIPEMENTS_LOT)[number];
  mutuelle?: string;
  plateforme?: string;
  /** Nom lu sur la carte quand la plateforme est « Autre ». */
  plateformeAutre?: string;
  /** « Où en est le dossier ? » pour cette ligne ; sinon celui du lot. */
  choix?: string;
  /** Téléphone et notes de ce dossier, quand le point de départ du lot les demande (envoyés sous `telephone` et `notes`). */
  telephone?: string;
  notes?: string;
  pieces: PieceLot[];
  /** Réponses aux questions ajoutées par la créatrice (celles de la ligne et celles posées une fois pour le lot). */
  ajouts?: Record<string, string[]>;
};

/**
 * Ce que le lot partage : uniquement les réglages de la façon de traiter (bouton, départ, couverture, après l'accord,
 * début, priorité). Le bénéficiaire, les pièces, la mutuelle, la plateforme, la correction, le devis, l'accord, les
 * commandes, les notes et les exceptions appartiennent à chaque ligne et ne passent jamais d'un dossier à l'autre.
 */
export const CHAMPS_COMMUNS_LOT = [
  "mode", "choix", "commande_partie", "couverture", "rechercher_garanties", "apres_garanties", "type_optique", "responsable_verres",
  "visite", "articles", "classement", "classement_valeur", "devis_signe", "devis_etat",
  "suite_facture", "suite_envoi_mutuelle", "suite_teletransmission", "suite_paiements", "debut", "debut_valeur", "priorite",
  // Si Miya commande : une seule paire, celle de l'ordonnance de chaque ligne, avec les mêmes traitements pour tout le lot
  "paire_ordonnance_transition", "paire_ordonnance_couleur", "paire_ordonnance_antireflet", "paire_ordonnance_instructions",
] as const;

/** La ligne de lot envoyée avec une vente (champs `lot` et `lot_ligne`), null hors lot. */
export function lireLigneLot(form: FormData): { lot: string; ligne: number } | null | { erreur: string } {
  const lot = String(form.get("lot") ?? "").trim();
  if (!lot) return null;
  const ligne = Number(String(form.get("lot_ligne") ?? ""));
  if (!UUID.test(lot) || !Number.isInteger(ligne) || ligne < 1 || ligne > MAX_LIGNES_LOT) return { erreur: "Vérifiez la ligne du lot." };
  return { lot, ligne };
}

/** Le formulaire d'une ligne, tel que l'action le reçoit pour « Un dossier à la fois », plus `lot` et `lot_ligne`. */
export function formulaireDeLigne(commun: Readonly<Record<string, string>>, l: LigneLot, lot: string): FormData {
  const f = new FormData();
  for (const k of CHAMPS_COMMUNS_LOT) if (commun[k]) f.set(k, commun[k]);
  f.set("vente_id", l.id);
  f.set("titre", l.beneficiaire.trim());
  f.set("type", l.equipement);
  if (l.mutuelle?.trim()) f.set("mutuelle", l.mutuelle.trim());
  if (l.plateforme?.trim()) f.set("plateforme", l.plateforme.trim());
  if (l.plateformeAutre?.trim()) f.set("plateforme_autre", l.plateformeAutre.trim());
  if (l.telephone?.trim()) f.set("telephone", l.telephone.trim());
  if (l.notes?.trim()) f.set("notes", l.notes.trim());
  if (l.choix) f.set("choix", l.choix);
  if (!f.get("choix")) f.set("choix", "pec");
  // Ni commande de verres ni sous-dossier lentilles dans un lot : la ligne lentilles est son propre dossier
  if (l.equipement !== "Lunettes") { f.delete("responsable_verres"); f.delete("type_optique"); }
  if (f.get("responsable_verres") === "Miya commande les verres") f.set("paire", "ordonnance");
  for (const [id, valeurs] of Object.entries(l.ajouts ?? {})) for (const v of valeurs) if (v.trim()) f.append(nomQuestion(id), v.trim());
  for (const p of l.pieces) {
    f.append("pieces", p.fichier, p.nom ?? (p.fichier instanceof File ? p.fichier.name : "piece"));
    f.append("pieces_type", p.type || "Autre");
  }
  f.set("lot", lot);
  f.set("lot_ligne", String(l.numero));
  return f;
}

export type EtatLigne = { numero: number; etat: "pret" | "a_completer" | "a_verifier"; motifs: string[] };

/**
 * La règle d'une plateforme pour un même client en lunettes et en lentilles (La norme, lib/pec-mixte.ts), préparée par
 * la page : les noms qui la désignent (la plateforme, les mutuelles qui ne passent que par elle), et ce qu'elle impose.
 * Seules les plateformes qui changent quelque chose sont listées ; sans elles, le lot reste exactement comme avant.
 */
export type RegleMixteLot = { plateforme: string; noms: string[]; mixte: boolean; attente: boolean };

/** La règle qui s'applique à une ligne : sa plateforme (ou le nom lu sur la carte), sinon sa mutuelle. */
export function regleMixteDeLaLigne(l: LigneLot, regles: readonly RegleMixteLot[]): RegleMixteLot | null {
  if (!regles.length) return null;
  const p = (l.plateforme ?? "").trim();
  const plateforme = /^autre$/i.test(p) ? (l.plateformeAutre ?? "").trim() : /^(je ne sais pas|[àa] confirmer)$/i.test(p) ? "" : p;
  const nom = plateforme || (l.mutuelle ?? "").trim();
  return nom ? regles.find((r) => r.noms.some((n) => memePlateforme(n, nom))) ?? null : null;
}

/** Ce que l'opticien lit sur les deux lignes d'un même client en lunettes et en lentilles, selon la règle. */
export function motifMixteLot(r: RegleMixteLot): string {
  return r.mixte
    ? `même client en lunettes et en lentilles : ${r.plateforme} accepte une seule demande mixte, faites ce client dans « Un dossier à la fois » (lunettes avec lentilles)`
    : `même client en lunettes et en lentilles : sur ${r.plateforme}, la demande lentilles attend la facturation des lunettes, faites ce client dans « Un dossier à la fois » (lunettes avec lentilles)`;
}
/** Ce que le point de départ du lot exige pour une ligne (exigencesPoints) : noms des informations et des pièces. */
export type ExigencesLigne = (l: LigneLot) => { informations: readonly string[]; documents: readonly string[] };

/** Les pièces qu'une ligne peut porter : les types de la vente, rangés comme le serveur les range. */
const typeRange = (t: string) => (/^ordonnance\b/i.test(t.trim()) ? "Ordonnance" : t.trim() || "Autre");

/**
 * Ce qui manque à une ligne pour le point de départ choisi : la mutuelle, la plateforme, le téléphone, les notes, une
 * pièce d'un type demandé. Une information propre au départ ou une pièce hors des types de la vente se saisit dans
 * « Un dossier à la fois ».
 */
function manqueExigences(l: LigneLot, e: ReturnType<ExigencesLigne>, typesVente: readonly string[]): string[] {
  const manque: string[] = [];
  for (const nom of e.informations) {
    if (nom === "mutuelle") { if (!l.mutuelle?.trim()) manque.push("la mutuelle (demandée par ce point de départ)"); }
    else if (nom === "plateforme") { if (!l.plateforme?.trim() || l.plateforme === "Je ne sais pas") manque.push("la plateforme (demandée par ce point de départ)"); }
    else if (nom === "telephone") { if (!l.telephone?.trim()) manque.push("le téléphone (demandé par ce point de départ)"); }
    else if (nom === "notes") { if (!l.notes?.trim()) manque.push("les notes pour Miya (demandées par ce point de départ)"); }
    else manque.push(`« ${nom} », demandé par ce point de départ : à saisir dans « Un dossier à la fois »`);
  }
  for (const nom of e.documents) {
    if (!typesVente.some((t) => typeRange(t) === nom)) manque.push(`la pièce « ${nom} », demandée par ce point de départ : à déposer dans « Un dossier à la fois »`);
    else if (!l.pieces.some((p) => typeRange(p.type) === nom)) manque.push(`une pièce « ${nom} » (demandée par ce point de départ)`);
  }
  return manque;
}

/**
 * Ce que chaque ligne attend avant d'être envoyée. Une ligne « à compléter » ou « à vérifier » n'empêche jamais
 * les autres de partir : elle attend seule. manqueAjouts : les questions ajoutées requises restées sans réponse.
 */
export function controlerLot(lignes: readonly LigneLot[], exigences?: ExigencesLigne, typesVente: readonly string[] = [], manqueAjouts?: (l: LigneLot) => string[],
  /** Règles « lunettes et lentilles » des plateformes (La norme) ; absentes : rien ne change. */
  reglesMixte: readonly RegleMixteLot[] = []): EtatLigne[] {
  const personne = (l: LigneLot) => l.beneficiaire.trim().toLocaleLowerCase("fr").replace(/\s+/g, " ");
  const cle = (l: LigneLot) => `${personne(l)}|${l.equipement}`;
  const ids = new Map<string, number>(), personnes = new Map<string, number>();
  for (const l of lignes) {
    ids.set(l.id, (ids.get(l.id) ?? 0) + 1);
    if (l.beneficiaire.trim()) personnes.set(cle(l), (personnes.get(cle(l)) ?? 0) + 1);
  }
  return lignes.map((l, i) => {
    const manque: string[] = [], verifier: string[] = [];
    if (i >= MAX_LIGNES_LOT) manque.push(`au plus ${MAX_LIGNES_LOT} dossiers par lot`);
    if (!UUID.test(l.id) || (ids.get(l.id) ?? 0) > 1) manque.push("identifiant de vente à renouveler");
    if (!l.beneficiaire.trim()) manque.push("le bénéficiaire");
    if (!(EQUIPEMENTS_LOT as readonly string[]).includes(l.equipement)) manque.push("lunettes ou lentilles");
    if (!l.pieces.length && !l.mutuelle?.trim()) manque.push("une pièce (ordonnance, carte) ou la mutuelle");
    if (exigences) manque.push(...manqueExigences(l, exigences(l), typesVente));
    if (manqueAjouts) manque.push(...manqueAjouts(l));
    if (l.beneficiaire.trim() && (personnes.get(cle(l)) ?? 0) > 1) verifier.push("même bénéficiaire et même équipement sur une autre ligne");
    // Le même client en lunettes sur une ligne et en lentilles sur une autre, sur une plateforme réglée (demande mixte,
    // ou lentilles après la facturation des lunettes) : ces lignes attendent, rien ne part en deux demandes séparées.
    // Même client comme le serveur le reconnaît (mots dans n'importe quel ordre, sans accents ni ponctuation) ; deux
    // plateformes réglées différentes sur les deux lignes : chacune garde sa règle, rien ne les lie
    if (reglesMixte.length && cleBeneficiaire(l.beneficiaire)) {
      const autre = lignes.find((x) => x !== l && x.equipement !== l.equipement && cleBeneficiaire(x.beneficiaire) === cleBeneficiaire(l.beneficiaire));
      const rl = autre ? regleMixteDeLaLigne(l, reglesMixte) : null, ra = autre ? regleMixteDeLaLigne(autre, reglesMixte) : null;
      const r = rl && ra ? (rl.plateforme === ra.plateforme ? rl : null) : rl ?? ra;
      if (r) verifier.push(motifMixteLot(r));
    }
    return { numero: l.numero, etat: manque.length ? "a_completer" : verifier.length ? "a_verifier" : "pret", motifs: [...manque, ...verifier] };
  });
}

/** Réponse de l'action pour une ligne du lot (aucune redirection en mode lot). */
export type ResultatLigne = {
  numero: number; venteId: string;
  /** « cree » : dossier créé ; « deja_cree » : ligne déjà reçue, rien n'est recréé ni relancé ; « erreur » : rien n'est créé. */
  etat: "cree" | "deja_cree" | "erreur";
  dossierId?: string; missionId?: string;
  /** Ce qui s'est passé, en clair pour l'opticien (mission confiée, préparation seule, ce qui manque…). */
  message: string;
  /** « deja_cree » sans mission ni préparation : l'envoi précédent s'est arrêté après la création du dossier. */
  incomplet?: boolean;
};

/** Les lignes prêtes qui n'ont pas encore de dossier : renvoyer le lot ne renvoie jamais une ligne déjà créée. */
export function lignesAEnvoyer(
  lignes: readonly LigneLot[], resultats: Readonly<Record<string, ResultatLigne | undefined>>, exigences?: ExigencesLigne, typesVente: readonly string[] = [],
  manqueAjouts?: (l: LigneLot) => string[], reglesMixte: readonly RegleMixteLot[] = [],
): LigneLot[] {
  const etats = new Map(controlerLot(lignes, exigences, typesVente, manqueAjouts, reglesMixte).map((e) => [e.numero, e.etat]));
  const prets = lignes.filter((l) => etats.get(l.numero) === "pret" && !resultats[l.id]?.dossierId);
  // Une plateforme réglée : les lunettes partent avant les lentilles (le serveur met alors une ligne lentilles du même
  // client en attente au lieu de lancer deux demandes) ; sans règle, l'ordre du tableau, comme avant
  return reglesMixte.length ? [...prets.filter((l) => l.equipement !== "Lentilles"), ...prets.filter((l) => l.equipement === "Lentilles")] : prets;
}

/** Bilan du lot : le compteur compte des dossiers distincts, jamais deux fois le même. */
export function bilanLot(resultats: readonly ResultatLigne[]) {
  const dossiers = new Set(resultats.flatMap((r) => (r.dossierId ? [r.dossierId] : [])));
  const missions = new Set(resultats.flatMap((r) => (r.missionId ? [r.missionId] : [])));
  return { dossiers: dossiers.size, missions: missions.size, erreurs: resultats.filter((r) => r.etat === "erreur").length };
}
