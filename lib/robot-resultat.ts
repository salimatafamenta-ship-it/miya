// Ce que le robot a le droit d'écrire à la fin d'une mission : preuve de dépôt, état de l'envoi, demande de prise
// en charge du dossier, étape du dossier, documents à ranger dans le logiciel.
// Fonctions pures (testées dans tests/robot-resultat.test.ts). Règle commune : sans preuve, rien n'est déclaré fait.
// Même convention que le site : details.etat_envoi et details.preuve (lib/envoi-pec.ts, lib/statut-demande.ts).
import { detailsApresEnvoi } from "./envoi-pec";
import { etatEnvoi as etatAffiche, lirePreuve } from "./statut-demande";
import { PARCOURS } from "./departs";

/** Convention commune aux lots : prises_en_charge.details.etat_envoi et details.preuve. */
export type EtatEnvoi = "prepare" | "attente_verification" | "envoi_a_verifier" | "envoye";
export type Preuve = { type: "numero" | "capture" | "document"; valeur: string; date: string };
export type FinMission = {
  succes: boolean; resume: string; numero: string | null; statut_pec: string | null;
  montant_accorde: number | null; date_validite: string | null; motif: string | null;
  /** Numéros précis (robot à jour). Absents dans les comptes rendus des anciennes versions du robot, qui n'ont que `numero`. */
  numero_pec?: string | null; numero_facture?: string | null; numero_commande?: string | null; numero_vente?: string | null;
  /** Mission de facturation : les montants lus sur la facture faite dans le logiciel (montantsFactureRendus). */
  montants_facture?: unknown;
};

// ---------------------------------------------------------------- Montants lus sur la facture (23/12)

/**
 * Ce que le robot rend dans `resultat.montants_facture` à la fin d'une mission de facturation : les montants écrits sur
 * la facture qu'il vient de faire dans le logiciel du magasin, en euros. Le site s'en sert avant la fiche du dossier
 * (lib/montants-facture.ts). Une part absente de la facture vaut null.
 */
export type MontantsFactureRendus = { total_ttc: number; part_mutuelle: number | null; part_secu: number | null; reste_a_charge: number | null };

/** La consigne de fin d'une mission de facturation : relever les montants sur la facture elle-même. */
export const CONSIGNE_MONTANTS_FACTURE =
  "MONTANTS DE LA FACTURE : une fois la facture faite dans le logiciel, relève sur la facture elle-même (son écran ou son PDF) " +
  "le total TTC, la part mutuelle (AMC), la part Sécu (AMO) et le reste à charge du client, et rends-les dans terminer_mission " +
  "(montants_facture, en euros, par exemple 259.91). Seulement ce qui est écrit sur la facture : n'en calcule et n'en devine aucun, " +
  "mets null pour une part qui n'y figure pas, et montants_facture = null si tu n'as pas pu lire la facture. Le montant accordé " +
  "de la prise en charge n'est pas le total de la facture.";

/**
 * Un montant rendu par le robot ou écrit dans la fiche (nombre, ou texte « 259,91 » / « 259.91 € ») : positif ou nul, au
 * centime ; sinon null. Même lecture que la fiche du dossier (lireNombre, lib/champs-dossier.ts) : la virgule est la
 * décimale, et des points par groupes de trois chiffres séparent les milliers (« 1.250 » = 1 250 €, jamais 1,25 €).
 */
export function montantRendu(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const brut = v.replace(/[\s\u00a0\u202f€]/g, "");
    const s = brut.includes(",") || /^\d{1,3}(\.\d{3})+$/.test(brut) ? brut.replace(/\./g, "").replace(",", ".") : brut;
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    n = Number(s);
  } else return null;
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Les montants de la facture tels que le robot les a rendus (`montants_facture`), relus prudemment : il faut un total
 * TTC plus grand que zéro ; chaque part est un montant lisible ou null. Rien de lisible : null (le site lira alors la
 * fiche du dossier, comme avec les anciennes versions du robot, qui ne rendent pas ces montants).
 */
export function montantsFactureRendus(v: unknown): MontantsFactureRendus | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const total = montantRendu(o.total_ttc);
  if (total == null || total <= 0) return null;
  return { total_ttc: total, part_mutuelle: montantRendu(o.part_mutuelle), part_secu: montantRendu(o.part_secu), reste_a_charge: montantRendu(o.reste_a_charge) };
}

/**
 * Le compte rendu enregistré avec ses montants de facture relus (montantsFactureRendus) : seulement pour une mission de
 * facturation où quelque chose est parti ; sinon la clé est retirée (un montant d'une autre mission ne vaut rien ici).
 */
export function avecMontantsFacture<T extends FinMission>(fin: T | null, o: { facturation: boolean; rienParti?: boolean }): T | null {
  if (!fin) return fin;
  const { montants_facture: brut, ...reste } = fin;
  const montants = o.facturation && !o.rienParti ? montantsFactureRendus(brut) : null;
  return (montants ? { ...reste, montants_facture: montants } : reste) as T;
}

const RANG: Record<EtatEnvoi, number> = { prepare: 0, attente_verification: 1, envoi_a_verifier: 2, envoye: 3 };
const ETATS = Object.keys(RANG) as EtatEnvoi[];
export const estEtatEnvoi = (v: unknown): v is EtatEnvoi => typeof v === "string" && (ETATS as string[]).includes(v);

const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ");

/** Un vrai numéro rendu par le site : au moins un chiffre, pas une formule d'attente (« inconnu », « à venir »…). */
export function numeroValable(numero: string | null | undefined): string | null {
  const n = String(numero ?? "").trim();
  if (n.length < 3 || n.length > 80 || !/\d/.test(n)) return null;
  return /inconnu|non communi|a venir|en attente|aucun/.test(sansAccent(n)) ? null : n;
}

const OBJET = "(demande|prise en charge|pec|commande|facture|teletransmission|annulation|dossier|lot|envoi)";
// Verbes qui disent que le site a reçu, et verbes qui ne le disent qu'avec une demande, une commande ou une facture
// (« Dossier enregistré » ou « validé » peut n'être qu'une fiche gardée)
// « facturée » et « déposée » : la phrase des portails qui reçoivent une facture (Korelio, 23/12 : « Votre prise en
// charge a bien été facturée »)
const RECU = "(envoyee?s?|transmise?s?|recue?s?|prise?s? en compte|facturee?s?|deposee?s?)";
const FAIBLE = "(enregistree?s?|effectuee?s?|confirmee?s?|acceptee?s?|accordee?s?|validee?s?)";
const OBJET_FORT = /\b(demande|prise en charge|pec|commande|facture|teletransmission|annulation|envoi)\b/;
// La formule de réception : « a bien été envoyée », « est confirmée », « bien reçue », « envoyée avec succès »
const formule = (v: string) => new RegExp(`\\b(a|ont) (bien )?ete ${v}\\b|\\b(est|sont) (bien )?${v}\\b|\\bbien ${v}\\b|\\b${v} avec succes\\b`);
const FORMULE_RECU = formule(RECU), FORMULE_FAIBLE = formule(FAIBLE);
// Titre court sans chiffre : « Demande envoyée », « Demande de prise en charge transmise » (pas une ligne de liste)
const TITRE = new RegExp(`^(votre |la |le |l )?${OBJET}( de prise en charge| de pec)? (bien )?${RECU}( avec succes)?[.!]?$`);
// Une phrase qui nie, promet, conditionne l'envoi ou parle d'un brouillon n'est pas une confirmation
const PAS_CONFIRME = /\b(non|pas|ne|sera|seront|serait|va|vont|doit|doivent|peut|pourra|impossible|erreur|echec|echoue|avant|apres|si|pour|brouillons?|attente|a (transmettre|envoyer|valider|confirmer|completer|signer))\b|n'/;
// Lu sur tout l'écran : une phrase voisine dit que rien n'est encore parti (« Elle sera transmise après signature »)
const PAS_PARTI = /\bbrouillon\b|\b(sera|seront) (transmise?s?|envoyee?s?)\b|\ba (transmettre|envoyer|signer)\b|\bpourr(ez|a) (la |le |les )?(transmettre|envoyer)\b|\ben attente de (transmission|signature|validation|envoi)\b|\bapres (votre )?signature\b/;

/**
 * L'écran dit-il noir sur blanc que le site a bien reçu l'envoi ? (sert de preuve avec la capture)
 * Il faut une formule de réception (« a bien été envoyée », « est confirmée »…) ou un titre court sans numéro :
 * une ligne de liste (« Demande 123456 Envoyée 12/11/2026 »), un brouillon ou une simple fiche enregistrée ne comptent pas,
 * ni un écran qui dit ailleurs que rien n'est encore parti (« sera transmise », « à signer », « en attente de transmission »).
 */
export function confirmationVisible(texte: string | null | undefined): boolean {
  const t = String(texte ?? "").slice(0, 8000).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[’'`]/g, "'");
  if (PAS_PARTI.test(t.replace(/\s+/g, " "))) return false;
  // Phrase par phrase : une question ou une négation ne confirme rien
  for (const brute of t.match(/[^.!?\n]+[.!?]?/g) ?? []) {
    const phrase = brute.replace(/\s+/g, " ").trim();
    if (phrase.endsWith("?") || PAS_CONFIRME.test(phrase)) continue;
    if (/accuse de reception/.test(phrase)) return true;
    if (!new RegExp(`\\b${OBJET}\\b`).test(phrase)) continue;
    if (FORMULE_RECU.test(phrase) || (OBJET_FORT.test(phrase) && FORMULE_FAIBLE.test(phrase))) return true;
    if (!/\d/.test(phrase) && TITRE.test(phrase.replace(/'/g, " "))) return true;
  }
  return false;
}

/**
 * La preuve de dépôt, dans l'ordre : numéro rendu par le site, document téléchargé sur le site (accusé, accord),
 * capture d'un écran de confirmation. Rien de tout cela : pas de preuve.
 */
export function preuveDeDepot(e: { numero?: string | null; documents?: readonly string[]; captureConfirmee?: string | null }, date: string): Preuve | null {
  const numero = numeroValable(e.numero);
  if (numero) return { type: "numero", valeur: numero, date };
  if (e.documents?.length) return { type: "document", valeur: e.documents[0], date };
  if (e.captureConfirmee) return { type: "capture", valeur: e.captureConfirmee, date };
  return null;
}

/**
 * État d'un envoi après une mission. « Préparé » si rien n'est parti ; un envoi tenté ou annoncé n'est « Envoyé »
 * qu'avec une preuve, sinon « Envoi à vérifier ». null : la mission n'a rien envoyé ni annoncé.
 */
export function etatEnvoiApres(e: { prepare: boolean; tente: boolean; preuve: Preuve | null }): EtatEnvoi | null {
  if (e.tente) return e.preuve ? "envoye" : "envoi_a_verifier";
  return e.prepare ? "prepare" : null;
}

/** Un état ne recule jamais : un envoi prouvé ne redevient pas « à vérifier », un envoi tenté ne redevient pas « préparé ». */
export function etatEnvoiGarde(actuel: unknown, nouveau: EtatEnvoi | null): EtatEnvoi | null {
  const a = estEtatEnvoi(actuel) ? actuel : null;
  if (!nouveau) return a;
  return a && RANG[a] > RANG[nouveau] ? a : nouveau;
}

export type LignePec = { id: string; statut: string; numero_pec: string | null; details: Record<string, unknown> | null; created_at?: string; plateforme?: string | null };

/**
 * La demande du dossier que la mission concerne, quand la mission ne la désigne pas elle-même : celle qui porte
 * le même numéro, sinon la demande encore ouverte. S'il y en a plusieurs, seule celle de la plateforme du site de la
 * mission convient (la plus récente) : sans plateforme reconnue, aucune n'est choisie, pour ne jamais écrire le
 * résultat sur la demande d'une autre plateforme. null : aucune ne correspond.
 */
export function pecDuDossier(lignes: readonly LignePec[], numero: string | null, plateforme?: string | null): string | null {
  const n = numeroValable(numero);
  if (n) { const meme = lignes.find((l) => (l.numero_pec ?? "").trim() === n); if (meme) return meme.id; }
  const ouvertes = lignes.filter((l) => ["a_envoyer", "envoyee", "annulation_demandee"].includes(l.statut) && (!n || !(l.numero_pec ?? "").trim()));
  const recente = (l: readonly LignePec[]) => [...l].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0]?.id ?? null;
  if (ouvertes.length <= 1) return recente(ouvertes);
  const site = sansAccent(plateforme ?? "").replace(/[^a-z0-9]+/g, " ").trim();
  if (!site) return null;
  return recente(ouvertes.filter((l) => {
    const p = sansAccent(l.plateforme ?? "").replace(/[^a-z0-9]+/g, " ").trim();
    return !!p && (p.includes(site) || site.includes(p));
  }));
}

const STATUTS_ANNONCES = ["envoyee", "accordee", "refusee", "annulee"];

export type NumerosFin = { pec: string | null; facture: string | null; commande: string | null; vente: string | null };
const PRECIS = ["numero_pec", "numero_facture", "numero_commande", "numero_vente"] as const;
/** Le compte rendu porte-t-il au moins un numéro précis (n° de PEC, de facture, de commande ou de vente) ? */
const avecNumerosPrecis = (fin: FinMission) => PRECIS.some((k) => !!numeroValable(fin[k]));

/**
 * Chaque numéro du compte rendu à sa place. `numero` (ancien champ, seul numéro des anciennes versions du robot) ne vaut
 * n° de PEC que pour une mission de prise en charge qui annonce un statut de demande, et n° de commande que pour une
 * mission de commande ; dès qu'un numéro précis est rendu, `numero` n'est plus lu. Un n° de facture, de vente ou de
 * commande n'est donc jamais enregistré comme n° de PEC.
 */
export function numerosDeFin(fin: FinMission | null, o: { missionPec: boolean; missionCommande: boolean }): NumerosFin {
  const r: NumerosFin = { pec: null, facture: null, commande: null, vente: null };
  if (!fin) return r;
  r.pec = numeroValable(fin.numero_pec);
  r.facture = numeroValable(fin.numero_facture);
  r.commande = numeroValable(fin.numero_commande);
  r.vente = numeroValable(fin.numero_vente);
  if (!avecNumerosPrecis(fin)) {
    const ancien = numeroValable(fin.numero);
    if (o.missionPec && STATUTS_ANNONCES.includes(String(fin.statut_pec ?? ""))) r.pec = ancien;
    else if (o.missionCommande) r.commande = ancien;
  }
  return r;
}

/**
 * Le compte rendu tel qu'il est enregistré dans la mission : le site lit encore `numero` (facture créée ou confirmée,
 * lib/facture-logiciel.ts et lib/facture-emission.ts ; n° de PEC, lib/envoi-apres-preparation.ts). Quand le robot rend
 * des numéros précis, `numero` devient celui du genre de la mission (n° de facture pour une facturation, de PEC pour une
 * demande, de commande pour une commande), ou null s'il n'y en a pas : jamais un n° de vente pris pour un n° de facture.
 * Ancien compte rendu (seulement `numero`) ou autre mission : inchangé. Rien n'est parti : `numero` est vidé.
 */
export function avecNumeroPourLeSite<T extends FinMission>(fin: T | null,
  o: { facturation: boolean; missionPec: boolean; missionCommande: boolean; rienParti?: boolean }): T | null {
  if (!fin || !avecNumerosPrecis(fin)) return fin;
  const precis = o.facturation ? fin.numero_facture ?? null : o.missionPec ? fin.numero_pec ?? null : o.missionCommande ? fin.numero_commande ?? null : undefined;
  // Rien n'est parti (préparé sans envoyer, envoi refusé) : aucun numéro ne doit créer une facture ni une demande
  return precis === undefined ? fin : { ...fin, numero: o.rienParti ? null : numeroValable(precis) };
}

/**
 * Le numéro qui peut prouver un dépôt : n° de PEC, sinon de commande, sinon de facture (un n° de vente ne prouve aucun
 * envoi). Ancien compte rendu sans numéro précis : `numero`, comme avant.
 */
export function numeroDePreuve(fin: FinMission | null, n: NumerosFin): string | null {
  if (!fin) return null;
  if (!avecNumerosPrecis(fin)) return numeroValable(fin.numero);
  return n.pec ?? n.commande ?? n.facture;
}

/** Un numéro qui n'est pas celui de la demande ne prouve pas son dépôt : la preuve sans numéro est gardée à la place. */
export function preuvePourLaPec(preuve: Preuve | null, preuveSansNumero: Preuve | null, numeroPec: string | null): Preuve | null {
  return preuve?.type === "numero" && preuve.valeur !== numeroPec ? preuveSansNumero : preuve;
}

/** « n° de PEC 123456, n° de facture 5409 » pour la conversation ; ancien compte rendu : « n° 123456 ». */
export function numerosEnTexte(fin: FinMission | null, n: NumerosFin): string {
  if (!fin) return "";
  if (!avecNumerosPrecis(fin)) { const a = numeroValable(fin.numero) ?? String(fin.numero ?? "").trim(); return a ? `n° ${a}` : ""; }
  return [n.pec && `n° de PEC ${n.pec}`, n.commande && `n° de commande ${n.commande}`, n.facture && `n° de facture ${n.facture}`,
    n.vente && `n° de vente ${n.vente}`].filter(Boolean).join(", ");
}

/**
 * Ce que le compte rendu d'une mission terminée remplit dans la fiche du dossier (mêmes clés que la liste des champs,
 * lib/champs-dossier.ts) : les numéros à leur place, et, pour un accord, le montant accordé et la date de validité.
 * Les clés absentes de la liste active du magasin sont simplement écartées à l'écriture (lib/robot-champs.ts).
 * `rienParti` (« préparer sans envoyer », ou envoi refusé par les réglages du magasin) : seul le n° de vente est noté ;
 * un n° de PEC, de commande ou de facture ne prouverait rien et ferait avancer l'étape à tort.
 */
export function champsDeFin(fin: FinMission | null, n: NumerosFin, o: { rienParti?: boolean } = {}): { cle: string; valeur: unknown }[] {
  if (!fin?.succes) return [];
  const r: { cle: string; valeur: unknown }[] = [];
  if (n.pec && !o.rienParti) r.push({ cle: "numero_pec", valeur: n.pec });
  if (n.facture && !o.rienParti) r.push({ cle: "numero_facture", valeur: n.facture });
  if (n.commande && !o.rienParti) r.push({ cle: "numero_commande", valeur: n.commande });
  if (n.vente) r.push({ cle: "numero_vente", valeur: n.vente });
  if (o.rienParti) return r;
  if (fin.statut_pec === "accordee") {
    if (typeof fin.montant_accorde === "number" && fin.montant_accorde > 0) r.push({ cle: "montant_accorde", valeur: fin.montant_accorde });
    if (fin.date_validite && /^\d{4}-\d{2}-\d{2}$/.test(fin.date_validite)) r.push({ cle: "date_validite", valeur: fin.date_validite });
  }
  return r;
}
const DEFINITIFS = ["accordee", "refusee", "annulee"];

export type MajPec = {
  /** Colonnes de prises_en_charge à changer (vide : aucune). */
  colonnes: Record<string, string | number>;
  details: Record<string, unknown>;
  etat: EtatEnvoi | null;
  /** Envoi (ou modification, annulation) tenté ou annoncé sans preuve : l'opticien doit vérifier sur le site. */
  aVerifier: boolean;
};

/**
 * Mise à jour de la demande de prise en charge après une mission.
 * - Avec preuve : statut, numéro, montant et validité sont enregistrés, details.etat_envoi = « envoye » et details.preuve.
 * - Sans preuve : le statut ne bouge pas, details.etat_envoi = « envoi_a_verifier », ce que Miya a relevé est gardé à part.
 * - Rien n'est parti (« préparer sans envoyer », geste refusé) : aucun statut ne change, details.etat_envoi = « prepare ».
 * null : rien à écrire.
 */
export function majPecApresMission(e: {
  typeMission: string; fin: FinMission | null; preuve: Preuve | null;
  /** Un geste d'envoi, de modification ou d'annulation de demande a réellement été fait par le robot. */
  gesteFait: boolean;
  /** Rien n'a pu partir pour cette demande pendant cette mission. */
  prepare: boolean;
  actuel: Pick<LignePec, "statut" | "numero_pec" | "details"> | null;
  missionId: string; maintenant: string;
  /** Le n° de la demande lu dans le compte rendu (numerosDeFin). Absent : `fin.numero`, comme avant. */
  numeroPec?: string | null;
}): MajPec | null {
  const annonce = e.fin && STATUTS_ANNONCES.includes(String(e.fin.statut_pec ?? "")) ? String(e.fin.statut_pec) : null;
  const succes = !!e.fin?.succes;
  // Ancien fonctionnement conservé : une mission de demande ou d'annulation réussie annonce au moins un envoi
  const typeAnnonce = succes && !e.prepare
    ? (e.typeMission === "annuler_pec" ? "annulee" : ["envoyer_pec", "dossier_pec_complet"].includes(e.typeMission) ? (annonce ?? "envoyee") : annonce)
    : null;
  const tente = !e.prepare && (e.gesteFait || !!typeAnnonce);
  // Sans compte rendu de fin (mission interrompue), rien ne vaut preuve
  const preuve = tente && e.fin ? e.preuve : null;
  const etatNouveau = etatEnvoiApres({ prepare: e.prepare, tente, preuve });
  if (!etatNouveau) return null;
  const detailsAvant = e.actuel?.details ?? {};
  const etat = etatEnvoiGarde(detailsAvant.etat_envoi, etatNouveau);
  const details: Record<string, unknown> = { ...detailsAvant, etat_envoi: etat, etat_envoi_le: e.maintenant, etat_envoi_mission: e.missionId };
  const colonnes: Record<string, string | number> = {};
  if (etatNouveau === "envoye" && preuve && e.fin) {
    // Comme le site (detailsApresEnvoi) : un numéro déjà enregistré comme preuve garde sa date d'origine ;
    // une capture ou un document ne remplace jamais une preuve déjà enregistrée
    Object.assign(details, detailsApresEnvoi(details, preuve.type === "numero" ? preuve.valeur : null, preuve.date));
    if (preuve.type !== "numero" && !lirePreuve(detailsAvant)) details.preuve = preuve;
    const statutActuel = e.actuel?.statut ?? "a_envoyer";
    const statut = typeAnnonce ?? "envoyee";
    // Un statut définitif n'est jamais remplacé par un simple « envoyée »
    if (!(DEFINITIFS.includes(statutActuel) && statut === "envoyee")) colonnes.statut = statut;
    const numero = e.numeroPec !== undefined ? numeroValable(e.numeroPec) : numeroValable(e.fin.numero);
    if (numero) colonnes.numero_pec = numero;
    if (e.fin.montant_accorde != null) colonnes.montant_accorde = e.fin.montant_accorde;
    if (e.fin.date_validite) colonnes.date_validite = e.fin.date_validite;
    if (e.fin.motif) colonnes.motif = e.fin.motif;
  } else if (etatNouveau === "envoi_a_verifier") {
    // Ce que Miya a relevé est conservé, sans valoir preuve (même si un envoi précédent, lui, était prouvé)
    details.a_verifier = {
      mission: e.missionId, date: e.maintenant, statut_annonce: typeAnnonce,
      ...(e.fin?.montant_accorde != null ? { montant_accorde: e.fin.montant_accorde } : {}),
      ...(e.fin?.date_validite ? { date_validite: e.fin.date_validite } : {}),
      ...(e.fin?.motif ? { motif: e.fin.motif } : {}),
    };
  }
  // Ce geste-ci n'est pas prouvé : l'opticien est prévenu, même si l'état affiché reste celui d'un envoi précédent prouvé
  return { colonnes, details, etat, aVerifier: etatNouveau === "envoi_a_verifier" };
}

/**
 * Étape du dossier après une mission réussie. Un accord ne vaut pas commande : seul un numéro ou un accusé du
 * fournisseur, obtenu par une mission de commande, fait passer de « Devis » à « Commandé ». null : l'étape ne bouge pas.
 */
export function etapeApresMission(e: { etapeActuelle: string | null | undefined; commande: boolean; preuve: Preuve | null }): "commande" | null {
  return e.commande && e.preuve && e.preuve.type !== "capture" && e.etapeActuelle === "devis" ? "commande" : null;
}

/**
 * Mission dont le but est la commande des verres : ancienne mission « commander_verres » ou parcours publié
 * « Commander ». Une autre mission (vente complète, prise en charge) ne fait jamais passer le dossier à « Commandé » :
 * son numéro est celui de la demande, pas celui d'une commande.
 */
export const estMissionDeCommande = (typeMission: string, parcours: string | null | undefined): boolean =>
  typeMission === "commander_verres" || (!!parcours && parcours === PARCOURS.commander);

/**
 * Documents qui peuvent prouver un dépôt : ceux du site (pas du logiciel) téléchargés APRÈS le dernier geste qui
 * engage. Un récapitulatif ouvert avant l'envoi, ou un document d'une exécution précédente, ne prouve pas ce dépôt.
 * « avantGeste » : nombre de documents déjà téléchargés au moment du dernier geste (ou au début de l'exécution).
 */
export function documentsDePreuve(telecharges: readonly string[], duLogiciel: readonly string[], avantGeste: number): string[] {
  return documentsAArchiver(telecharges.slice(Math.max(0, avantGeste)), duLogiciel);
}

/** Documents récupérés à ranger dans le logiciel : jamais ceux que le logiciel a produits lui-même. */
export function documentsAArchiver(telecharges: readonly string[], duLogiciel: readonly string[] = []): string[] {
  const exclus = new Set(duLogiciel);
  return telecharges.filter((id) => !exclus.has(id));
}

/**
 * Opérations que le robot ne refait pas sans la validation de l'opticien, d'après les demandes du dossier telles que
 * la fiche les affiche (lib/statut-demande.ts) :
 * - « Envoi à vérifier » écrit après un clic d'envoi sans preuve : ni nouvelle demande, ni modification ;
 * - demande notée envoyée sans preuve, « Envoyé » ou « Accord reçu » : pas de nouvelle demande.
 * Une demande refusée, annulée ou encore à envoyer ne retient rien.
 * « accord » à false : une demande déjà accordée ne retient rien (mission qui ne désigne pas sa demande : une
 * nouvelle demande sur un dossier dont l'ancienne est accordée est voulue, pas un doublon).
 */
export function operationsDejaEngagees(lignes: readonly Pick<LignePec, "statut" | "details">[], o: { accord?: boolean } = {}): string[] {
  const r = new Set<string>();
  for (const l of lignes) {
    const declare = (l.details as Record<string, unknown> | null)?.etat_envoi;
    if (declare === "envoi_a_verifier") { r.add("auto.pec"); r.add("auto.modifier_pec"); continue; }
    const etat = etatAffiche({ statut: l.statut, details: l.details }).etat;
    if (etat === "envoi_a_verifier" || etat === "envoye" || (etat === "accord_recu" && o.accord !== false)) r.add("auto.pec");
  }
  return [...r];
}
