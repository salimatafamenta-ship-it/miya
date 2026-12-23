// Une facture faite dans le logiciel du magasin, enregistrée dans Miya (21/12 : la facture n°5409 émise par le robot
// dans MyEasy restait inconnue de Miya, la mission ayant fini en échec faute de PDF).
// Deux chemins, un seul enregistrement (enregistrerFactureLogiciel) :
// - le numéro rendu par une mission de facturation arrêtée est retrouvé (retrouverFacturesLogiciel, appelée par
//   confirmerFacturesEmises : dès la fin de la mission par le robot, lib/facture-fin-mission.ts ; puis, en secours,
//   à l'ouverture du dossier et au passage de app/api/cron) ;
// - l'opticien indique une facture déjà faite dans son logiciel (« Facture déjà faite dans le logiciel » sur la fiche).
// Aucun montant n'est deviné : sans montant connu, la facture porte `details.montant_a_completer`.
// Une facture enregistrée ici n'est pas « envoyée » tant que rien ne le dit (`details.envoi_mutuelle`) : elle n'a pas
// d'échéance, donc ni retard ni relance, jusqu'à ce que l'opticien indique son envoi ; ni tant que son montant est
// à compléter (aucune relance d'une facture de « 0,00 € »). Ce qui le dit : l'opticien, ou le robot qui l'a lui-même
// envoyée sur une plateforme, un portail ou par la messagerie du magasin (`resultat.facture_envoyee`, 23/12), à
// l'enregistrement de la facture ou plus tard (mission relancée après un échec).
// Testé dans tests/facture-logiciel.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { PARCOURS } from "./departs";
import { numeroValable } from "./robot-resultat";
import { numeroDuResultat } from "./numero-resultat";
import { regleDeMission, valeursPortail, type ValeursPortail } from "./facturation-portail";

/** Étapes du dossier qui précèdent la facture (même liste que lib/facture-emission.ts, qui la réexporte). */
export const ETAPES_AVANT_FACTURE = ["processus", "pec_a_faire", "devis", "commande", "a_facturer"];

/**
 * Missions de facturation dont le numéro est lu : `terminee` et `echec` (le robot a fini et rendu son compte rendu ;
 * le 21/12, la facture était émise mais la mission en échec) et `besoin_humain` (le robot s'est arrêté pour demander
 * de l'aide, souvent après avoir émis la facture : elle existe dans le logiciel, quoi qu'il arrive ensuite).
 * Jamais `annulee` : l'opticien a arrêté la mission lui-même, Miya ne passe pas outre ; il peut enregistrer la facture
 * avec le bouton de la fiche, prérempli avec ce numéro. Ni une mission en cours : son compte rendu n'est pas écrit.
 */
export const STATUTS_FACTURE_RETROUVEE = ["terminee", "echec", "besoin_humain"];

/** Délai de paiement compté à partir de l'envoi, quand rien d'autre n'est connu (même défaut que la préparation). */
export const DELAI_PAIEMENT_JOURS = 30;

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();
const echapper = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Ce qu'il faut d'une mission pour savoir si elle facture (colonnes ou `donnees` complètes). */
export type MissionAFacturer = {
  type: string; titre?: string | null;
  donnees?: unknown;
  /** Lectures à plat de `donnees` (requêtes qui ne lisent pas tout `donnees`). */
  savoir_faire_id?: string | null; vente_choix?: string | null; vente_point?: string | null;
};

const PARCOURS_AUTRES = new Set<string>(Object.entries(PARCOURS).filter(([cle]) => cle !== "facturer").map(([, id]) => id));

/**
 * Une mission « de facturation » : `facturer_logiciel` (« Facturer et télétransmettre »), ou un parcours lancé par le
 * robot qui facture : le parcours « Facturation · Vente prête à facturer », un titre qui commence par « Facturation »,
 * ou une vente au départ « À facturer » (`donnees.vente.choix` ou `donnees.vente.point.id`). Une vente « À facturer »
 * garde ses choix dans les missions lancées ensuite depuis le dossier : un autre parcours publié (annuler une PEC,
 * suivre les paiements…) n'est donc jamais pris pour une facturation.
 */
export function estMissionFacturation(m: MissionAFacturer): boolean {
  if (m.type === "facturer_logiciel") return true;
  if (m.type !== "executer_savoir_faire") return false;
  const d = objet(m.donnees);
  const vente = objet(d.vente);
  const savoir = texte(m.savoir_faire_id ?? d.savoir_faire_id);
  if (savoir === PARCOURS.facturer) return true;
  if (/^facturation\b/i.test(texte(m.titre))) return true;
  if (savoir && PARCOURS_AUTRES.has(savoir)) return false;
  return texte(m.vente_choix ?? vente.choix) === "facturer" || texte(m.vente_point ?? objet(vente.point).id) === "facturer";
}

/**
 * À la reprise d'une mission d'un dossier, « Qui facture sur le portail » : « relire » le réglage pour une mission de
 * facturation (estMissionFacturation) ; « retirer » la règle d'une autre mission qui la porte encore (sa consigne
 * demande de faire la facture : un suivi des paiements ou une annulation ne doit jamais refaire une facture) ; null
 * quand rien n'est à revoir.
 */
export function portailALaReprise(m: MissionAFacturer & { instructions?: string | null; dossier_id?: string | null }): "relire" | "retirer" | null {
  if (!m.dossier_id) return null;
  if (estMissionFacturation(m)) return "relire";
  return regleDeMission(m.donnees, m.instructions) ? "retirer" : null;
}

/** Un mot qui dit que le numéro voisin n'est pas celui d'une facture. */
const AUTRE_NUMERO = /prise en charge|\bpec\b|commande|dossier|devis|adh[ée]rent|accord|ordonnance|\bfse\b|\blot\b/i;

/**
 * Le numéro de facture du logiciel rendu par une mission de facturation, ou null.
 * Le robot remplit `resultat.numero` avec « le n° de prise en charge, de commande ou de dossier obtenu » : le numéro
 * n'est donc pris pour une facture que si le compte rendu le dit (« Facture mutuelle n°5409 »), ou pour une mission
 * « Facturer et télétransmettre » réussie, dont c'est le contrat. Le robot actuel rend aussi `resultat.numero_facture`,
 * lu en premier : il est un n° de facture par définition (sauf si rien n'est parti, lib/numero-resultat.ts). Jamais la
 * référence Miya (`donnees.numero`), ni un numéro de prise en charge du dossier (`exclus`).
 */
export function numeroFactureDeMission(m: MissionAFacturer & { resultat?: unknown; numero?: string | null }, exclus: readonly string[] = []): string | null {
  if (!estMissionFacturation(m)) return null;
  const r = objet(m.resultat);
  // D'abord `resultat.numero_facture` (le robot l'a nommé n° de facture), puis l'ancien `resultat.numero`
  const lu = numeroDuResultat(m.resultat, "numero_facture");
  if (!lu) return null;
  const n = lu.numero;
  const c = compact(n);
  const reference = texte(m.numero ?? objet(m.donnees).numero);
  if (reference && compact(reference) === c) return null;
  if (exclus.some((x) => x && compact(x) === c)) return null;
  // Un n° de facture nommé comme tel vaut la phrase « facture n°… » du compte rendu
  if (lu.precis) return n;
  if (m.type === "facturer_logiciel" && r.succes !== false) return n;
  const compteRendu = [texte(r.resume), texte(r.motif)].join(" ");
  const re = new RegExp(`factur[a-zéèê]*([^.;:!?\\n]{0,40}?)(?<![0-9A-Za-z])${echapper(n)}(?![0-9A-Za-z])`, "gi");
  for (const t of compteRendu.matchAll(re)) if (!AUTRE_NUMERO.test(t[1] ?? "")) return n;
  return null;
}

/** Date AAAA-MM-JJ, à l'heure de Paris. */
export function jourParis(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
}

/** La date d'émission dite par le compte rendu (« émise le 21/12/2026 »), sinon celle de la fin de la mission. */
export function dateEmissionDeMission(m: { resultat?: unknown; updated_at?: string | null; created_at?: string | null }): string {
  const r = objet(m.resultat);
  const dite = /[ée]mise?s? le (\d{2})\/(\d{2})\/(\d{4})/i.exec([texte(r.resume), texte(r.motif)].join(" "));
  if (dite) {
    const iso = `${dite[3]}-${dite[2]}-${dite[1]}`;
    if (!Number.isNaN(new Date(`${iso}T00:00:00Z`).getTime())) return iso;
  }
  return jourParis(m.updated_at ?? m.created_at ?? new Date().toISOString());
}

export type MissionLueFacture = MissionAFacturer & {
  id: string; owner_id?: string | null; dossier_id: string | null; statut: string;
  resultat?: unknown; numero?: string | null; created_at?: string | null; updated_at?: string | null;
  /** Lecture à plat de `donnees.facturation_portail` : plateforme où l'opticien facture lui-même (lib/facturation-portail.ts). */
  facturation_portail?: unknown;
};
export type FactureExistante = { id?: string | null; owner_id?: string | null; dossier_id: string | null; numero: string; statut: string; details?: unknown };
export type FactureRetrouvee = {
  ownerId: string; dossierId: string; numero: string; date: string; missionId: string;
  /** Plateforme où l'opticien facture lui-même : ce qu'il devra saisir sur le portail (valeurs non relevées : vides). */
  portail?: ValeursPortail;
  /** Envoyée à la mutuelle par le robot pendant la mission (envoyeeLeDuResultat) : le jour de l'envoi. */
  envoyeeLe?: string;
};

// ---------------------------------------------------------------- Facture envoyée par le robot (23/12)

/**
 * Les genres de sites par où une facture part vers la mutuelle : plateforme de tiers payant ou portail d'une mutuelle
 * (« portail_mutuelle » dans les accès du magasin, « plateforme » et « mutuelle » ailleurs), messagerie du magasin
 * (« email »). Jamais le logiciel du magasin : y faire la facture n'est pas l'envoyer.
 */
export const SITES_ENVOI_FACTURE: readonly string[] = ["portail_mutuelle", "plateforme", "mutuelle", "email"];

/** Ce que le robot note dans `resultat.facture_envoyee` : le jour de l'envoi (heure de Paris) et les sites. */
export type FactureEnvoyee = { le: string; sur: string[] };

const nomDeSite = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Un bouton qui fait partir la facture (pas « Valider », « Enregistrer » ni « Créer ») : envoyer, transmettre, déposer. */
const VERBE_ENVOI = /\b(envoy|envoi|transmet|transmission|teletransmet|teletransmission|depos|depot|soumet|soumission)/;
/** Une heure lisible (millisecondes), ou null. */
const instant = (v: unknown) => { const n = Date.parse(texte(v)); return Number.isFinite(n) ? n : null; };

/**
 * Fin d'une mission de facturation : la facture est-elle partie vers la mutuelle ? `etat_envoi = "envoye"` ne suffit
 * pas (il peut ne venir que de gestes dans le logiciel, et pour une facturation sa « preuve » est souvent le n° de
 * facture du logiciel), ni le genre d'opération noté pour le geste (23/12 : le dépôt sur le portail de la plateforme
 * noté « auto.pec »). Il faut une mission de facturation terminée, envoi prouvé, et au moins un geste qui engage fait
 * sur une plateforme, un portail ou la messagerie du magasin (le genre vient des accès, retrouvés par le nom noté dans
 * le geste ; un site inconnu ou du genre « logiciel » ne compte pas), et pour CE geste :
 * - un écran de confirmation (« … a bien été envoyée », « Message envoyé ») capturé sur le même site, après le geste ;
 * - ou, sans cette capture, un bouton qui dit l'envoi de la facture (« Envoyer la facture », « Transmettre la
 *   facture » : `sur`, « auto.envoi_facture » et un verbe d'envoi). Un « Valider » ou un « Confirmer » général
 *   (consultation des droits, étape 1 d'une saisie), « Demander la prise en charge », « Valider la facture » ou
 *   « Enregistrer la facture » (peut-être un brouillon) ne suffisent jamais seuls.
 * Les gestes notés avant la vérification de l'opticien (« J'ai vérifié, reprendre ») ne comptent pas. Jamais pour une
 * plateforme où l'opticien facture lui-même, ni pour « Préparer sans envoyer ». null : rien n'est affirmé.
 */
export function factureEnvoyeeParMission(e: {
  facturation: boolean; statut: string; etatEnvoi: string | null | undefined;
  /** « Préparer sans envoyer » (estSansEnvoi). */ sansEnvoi?: boolean;
  /** Plateforme où l'opticien facture lui-même (regleDeMission). */ portail?: boolean;
  gestes: readonly { t?: string; site?: string; sur?: boolean; operations?: readonly string[]; libelle?: string }[];
  /** Écrans de confirmation capturés pendant la mission (preuve de dépôt sans numéro) : le site et l'heure. */
  confirmations?: readonly { site?: string | null; t?: string | null }[];
  /** Heure de la vérification de l'opticien (« J'ai vérifié, reprendre ») : les gestes notés avant ne comptent pas. */
  verifieLe?: string | null;
  /** Les sites de la mission et les accès du magasin : nom et genre (`type`). */ sites: readonly { nom?: string | null; type?: string | null }[];
  /** Repli pour la date si aucun geste n'a d'heure lisible. */ maintenant: string;
}): FactureEnvoyee | null {
  if (!e.facturation || e.statut !== "terminee" || e.etatEnvoi !== "envoye" || e.sansEnvoi || e.portail) return null;
  const genres = new Map<string, Set<string>>();
  for (const s of e.sites) {
    const nom = nomDeSite(texte(s.nom));
    if (!nom) continue;
    genres.set(nom, new Set([...(genres.get(nom) ?? []), texte(s.type)]));
  }
  const versLaMutuelle = (site: string) => {
    const g = genres.get(nomDeSite(site));
    return !!g && !g.has("logiciel") && [...g].some((x) => SITES_ENVOI_FACTURE.includes(x));
  };
  // Vérification illisible : aucun geste ne compte (prudence)
  const verifie = texte(e.verifieLe) ? instant(e.verifieLe) ?? Number.POSITIVE_INFINITY : null;
  const confirme = (g: { t?: string; site?: string }) => {
    const t = instant(g.t);
    return t != null && (e.confirmations ?? []).some((c) => nomDeSite(texte(c.site)) === nomDeSite(texte(g.site)) && (instant(c.t) ?? -1) >= t);
  };
  const nommeLEnvoi = (g: { sur?: boolean; operations?: readonly string[]; libelle?: string }) =>
    g.sur === true && !!g.operations?.includes("auto.envoi_facture") && VERBE_ENVOI.test(sansAccent(texte(g.libelle)));
  const retenus = e.gestes.filter((g) => {
    if (verifie != null && !((instant(g.t) ?? -1) > verifie)) return false;
    return versLaMutuelle(texte(g.site)) && (confirme(g) || nommeLEnvoi(g));
  });
  if (!retenus.length) return null;
  const heures = retenus.map((g) => Date.parse(texte(g.t))).filter(Number.isFinite);
  return {
    le: jourParis(heures.length ? new Date(Math.max(...heures)) : e.maintenant),
    sur: [...new Set(retenus.map((g) => texte(g.site)))],
  };
}

/**
 * Le jour d'envoi noté par le robot (`resultat.facture_envoyee.le`, factureEnvoyeeParMission), ou null : il faut que la
 * mission dise l'envoi prouvé (`etat_envoi = "envoye"`) et une vraie date AAAA-MM-JJ qui ne soit pas dans le futur.
 */
export function envoyeeLeDuResultat(resultat: unknown, aujourdhui: string): string | null {
  const r = objet(resultat);
  if (r.etat_envoi !== "envoye") return null;
  const le = texte(objet(r.facture_envoyee).le);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(le)) return null;
  const d = new Date(`${le}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== le || le > aujourdhui) return null;
  return le;
}

/**
 * Le montant TTC et la part mutuelle d'une facture envoyée par le robot, lus dans les champs du dossier
 * (`montant_total`, `part_mutuelle` : « 272 », « 259,91 »). Illisible, vide ou nul : null (« Montant à compléter »).
 * Une part mutuelle plus grande que le total n'est pas gardée.
 */
export function montantsDuDossier(champs: { montant_total?: unknown; part_mutuelle?: unknown } | null | undefined): { montantTtc: number | null; partMutuelle: number | null } {
  const lu = (v: unknown) => { const n = montantSaisi(v); return n != null && Number.isFinite(n) ? n : null; };
  const total = lu(champs?.montant_total);
  const montantTtc = total != null && total > 0 ? total : null;
  const part = lu(champs?.part_mutuelle);
  return { montantTtc, partMutuelle: part != null && (montantTtc == null || part <= montantTtc) ? part : null };
}

/** Un champ tel qu'il est gardé (texte, ou nombre), pour le comparer à l'historique. */
const valeurBrute = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : texte(v));

/**
 * Le montant TTC et la part mutuelle d'une facture envoyée par le robot, seulement s'ils ont été notés pour CETTE
 * mission : écrits par Miya pendant la mission (`champs.historique_champs` : même mission, ou après son début), ou
 * saisis par l'opticien après son début (`champs.saisies_opticien`), et encore tels quels dans le dossier. Une valeur
 * plus ancienne (restée d'une autre vente après « Changer de tâche ») n'est pas prise : « Montant à compléter ».
 */
export function montantsDeLaMission(champs: unknown, mission: { id: string; debut?: string | null }): { montantTtc: number | null; partMutuelle: number | null } {
  const c = objet(champs);
  const debut = instant(mission.debut);
  const historique = (Array.isArray(c.historique_champs) ? c.historique_champs : []).map(objet);
  const saisies = objet(c.saisies_opticien);
  const pendantLaMission = (le: unknown) => debut != null && (instant(le) ?? -1) >= debut;
  const noteePourLaMission = (cle: string) => {
    const actuelle = valeurBrute(c[cle]);
    if (!actuelle) return false;
    const parMiya = historique.some((h) => h.cle === cle && h.gardee !== true && valeurBrute(h.apres) === actuelle
      && (texte(h.mission) === mission.id || pendantLaMission(h.le)));
    const s = objet(saisies[cle]);
    return parMiya || (valeurBrute(s.valeur) === actuelle && pendantLaMission(s.le));
  };
  return montantsDuDossier({
    montant_total: noteePourLaMission("montant_total") ? c.montant_total : null,
    part_mutuelle: noteePourLaMission("part_mutuelle") ? c.part_mutuelle : null,
  });
}

/** Le numéro d'une facture tel que le logiciel le connaît : son numéro, ou celui du logiciel noté à la confirmation. */
const numerosDe = (f: FactureExistante) => [f.numero, texte(objet(f.details).numero_logiciel)].filter(Boolean).map(compact);

/**
 * Les factures à enregistrer : une par numéro et par dossier, la mission la plus récente d'abord. Rien pour un dossier
 * qui a déjà une facture à ce numéro (quel que soit son état, annulée comprise) ou de cette mission, ni pour un dossier
 * dont une facture préparée par Miya attend encore son numéro (elle a son propre chemin). Chaque facture et chaque
 * numéro exclu ne comptent que dans le magasin de la mission.
 * Facture que le robot a lui-même envoyée à la mutuelle (`resultat.facture_envoyee`, envoyeeLeDuResultat) : le jour
 * de l'envoi (`envoyeeLe`), jamais pour une plateforme où l'opticien facture lui-même.
 */
export function facturesRetrouvees(
  missions: readonly MissionLueFacture[], factures: readonly FactureExistante[],
  numerosExclus: readonly { owner_id?: string | null; dossier_id: string | null; numero: string | null }[] = [],
  aujourdhui: string = jourParis(new Date()),
): FactureRetrouvee[] {
  const sortie: FactureRetrouvee[] = [];
  const ordre = [...missions].sort((a, b) => String(b.updated_at ?? b.created_at ?? "").localeCompare(String(a.updated_at ?? a.created_at ?? "")));
  for (const m of ordre) {
    if (!m.dossier_id || !m.owner_id || !STATUTS_FACTURE_RETROUVEE.includes(m.statut)) continue;
    const memeDossier = <T extends { owner_id?: string | null; dossier_id: string | null }>(x: T) =>
      x.dossier_id === m.dossier_id && (!x.owner_id || x.owner_id === m.owner_id);
    const exclus = numerosExclus.filter(memeDossier).map((x) => x.numero ?? "");
    const numero = numeroFactureDeMission(m, exclus);
    if (!numero) continue;
    const duDossier = factures.filter(memeDossier);
    if (duDossier.some((f) => f.statut === "brouillon")) continue;
    if (duDossier.some((f) => numerosDe(f).includes(compact(numero)) || texte(objet(f.details).mission_id) === m.id)) continue;
    if (sortie.some((s) => s.ownerId === m.owner_id && s.dossierId === m.dossier_id && compact(s.numero) === compact(numero))) continue;
    const regle = regleDeMission({ facturation_portail: m.facturation_portail ?? objet(m.donnees).facturation_portail });
    const envoyeeLe = regle ? null : envoyeeLeDuResultat(m.resultat, aujourdhui);
    sortie.push({ ownerId: m.owner_id, dossierId: m.dossier_id, numero, date: dateEmissionDeMission(m), missionId: m.id,
      ...(regle ? { portail: valeursPortail(m.resultat, regle) } : {}), ...(envoyeeLe ? { envoyeeLe } : {}) });
  }
  return sortie;
}

/** Facture déjà enregistrée « pas encore envoyée », que la mission a ensuite envoyée elle-même à la mutuelle. */
export type EnvoiParMiya = {
  ownerId: string; dossierId: string; factureId: string; numero: string; statut: string; details: unknown;
  missionId: string; envoyeeLe: string;
};

/**
 * Mission relancée après un échec (21/12 : facture faite dans le logiciel, PDF introuvable) ou facture indiquée par l'opticien
 * (« Facture déjà faite dans le logiciel ») : la facture est déjà dans le dossier, « Pas encore envoyée à la mutuelle »,
 * quand la mission terminée dit l'avoir envoyée elle-même (`resultat.facture_envoyee`, envoyeeLeDuResultat). Les
 * factures à passer « envoyées » : même numéro ou même mission, dans le dossier et le magasin de la mission, émise,
 * envoi à faire (`details.envoi_mutuelle = "a_faire"`), jamais à facturer par l'opticien sur un portail, jamais pour
 * une mission sur une plateforme où l'opticien facture lui-même. Une fois par facture, la mission la plus récente d'abord.
 */
export function envoisParMiya(
  missions: readonly MissionLueFacture[], factures: readonly FactureExistante[],
  numerosExclus: readonly { owner_id?: string | null; dossier_id: string | null; numero: string | null }[] = [],
  aujourdhui: string = jourParis(new Date()),
): EnvoiParMiya[] {
  const sortie: EnvoiParMiya[] = [];
  const ordre = [...missions].sort((a, b) => String(b.updated_at ?? b.created_at ?? "").localeCompare(String(a.updated_at ?? a.created_at ?? "")));
  for (const m of ordre) {
    if (!m.dossier_id || !m.owner_id || m.statut !== "terminee") continue;
    if (regleDeMission({ facturation_portail: m.facturation_portail ?? objet(m.donnees).facturation_portail })) continue;
    const envoyeeLe = envoyeeLeDuResultat(m.resultat, aujourdhui);
    if (!envoyeeLe) continue;
    const memeDossier = <T extends { owner_id?: string | null; dossier_id: string | null }>(x: T) =>
      x.dossier_id === m.dossier_id && (!x.owner_id || x.owner_id === m.owner_id);
    const numero = numeroFactureDeMission(m, numerosExclus.filter(memeDossier).map((x) => x.numero ?? ""));
    if (!numero) continue;
    for (const f of factures.filter(memeDossier)) {
      const d = objet(f.details);
      const id = texte(f.id);
      if (!id || ["brouillon", "annulee"].includes(f.statut) || d.envoi_mutuelle !== "a_faire" || factureParPortailOpticien(d)) continue;
      if (!numerosDe(f).includes(compact(numero)) && texte(d.mission_id) !== m.id) continue;
      if (sortie.some((s) => s.factureId === id)) continue;
      sortie.push({ ownerId: m.owner_id, dossierId: m.dossier_id, factureId: id, numero: f.numero, statut: f.statut, details: f.details, missionId: m.id, envoyeeLe });
    }
  }
  return sortie;
}

/**
 * Le numéro proposé dans le formulaire « Facture déjà faite dans le logiciel » : celui rendu par la dernière mission
 * de facturation du dossier (annulée comprise), s'il y en a un.
 */
export function dernierNumeroFacturation(missions: readonly (MissionAFacturer & { statut: string; resultat?: unknown; numero?: string | null; created_at?: string | null })[], exclus: readonly string[] = []): string {
  const ordre = [...missions].sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
  for (const m of ordre) {
    const n = numeroFactureDeMission(m, exclus);
    if (n) return n;
  }
  return "";
}

/** Facture enregistrée sans montant connu : « Montant à compléter » au lieu de « 0,00 € », jamais comptée payée. */
export const montantACompleter = (details: unknown) => objet(details).montant_a_completer === true;
export const MONTANT_A_COMPLETER = "Montant à compléter";

/**
 * Une part (Sécu, mutuelle, reste client) que personne n'a saisie sur une facture faite dans le logiciel : la base y
 * met 0, Miya affiche un tiret plutôt qu'un « 0,00 € » qui aurait l'air connu.
 */
export const partInconnue = (details: unknown, valeur: unknown) => objet(details).source === "logiciel" && !(Number(valeur) > 0);

/** Montant saisi par l'opticien (« 120 », « 120,50 », « 1 200,00 € ») ; vide → null ; illisible ou négatif → NaN. */
export function montantSaisi(v: unknown): number | null {
  const brut = String(v ?? "").replace(/[\s\u00a0\u202f€]/g, "");
  if (!brut) return null;
  const s = brut.includes(",") ? brut.replace(/\./g, "").replace(",", ".") : brut;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return Number.NaN;
  return Number(s);
}

const JOUR_MS = 86_400_000;
const decaler = (date: string, jours: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + jours * JOUR_MS).toISOString().slice(0, 10);

/** L'échéance d'une facture envoyée : le délai de paiement court à partir de l'envoi, jamais avant. */
export const echeanceApresEnvoi = (envoyeeLe: string, jours = DELAI_PAIEMENT_JOURS) => decaler(envoyeeLe, jours);

export type FactureLogiciel = {
  dossierId: string; numero: string;
  /** Date d'émission AAAA-MM-JJ. */ date: string;
  montantTtc?: number | null; partMutuelle?: number | null;
  /** Mission qui a rendu le numéro (chemin automatique). */ missionId?: string | null;
  par: "robot" | "opticien";
  /** Date d'envoi à la mutuelle, si l'opticien dit l'avoir déjà envoyée. */ envoyeeLe?: string | null;
  /**
   * Plateforme où l'opticien facture lui-même sur le portail : la facture attend qu'il le fasse (`details.transmission =
   * "portail_opticien"`), avec ce qu'il devra saisir (`details.portail`).
   */ portail?: ValeursPortail | null;
};
export type Enregistrement = { ok: true; id: string } | { ok: false; message: string };

/** Ce qui est écrit dans la table `factures` (sans l'appel à la base, pour les tests). */
export function ligneFactureLogiciel(ownerId: string, f: FactureLogiciel, clientNom: string) {
  const montant = f.montantTtc != null && Number.isFinite(f.montantTtc) && f.montantTtc > 0 ? f.montantTtc : null;
  const mutuelle = f.partMutuelle != null && Number.isFinite(f.partMutuelle) && f.partMutuelle >= 0 ? f.partMutuelle : null;
  return {
    owner_id: ownerId, dossier_id: f.dossierId, numero: f.numero, client_nom: clientNom, statut: "emise" as const,
    date_emission: f.date,
    // Pas d'échéance tant que la facture n'est pas envoyée, ni tant que son montant est inconnu : ni retard ni relance
    echeance: f.envoyeeLe && montant != null ? echeanceApresEnvoi(f.envoyeeLe) : null,
    ...(montant != null ? { montant_ttc: montant } : {}),
    ...(mutuelle != null ? { part_mutuelle: mutuelle } : {}),
    details: {
      source: "logiciel", numero_logiciel: f.numero, emise_le: f.date, enregistree_par: f.par,
      ...(f.missionId ? { mission_id: f.missionId } : {}),
      ...(montant == null ? { montant_a_completer: true } : {}),
      envoi_mutuelle: f.envoyeeLe ? "envoyee" : "a_faire",
      ...(f.envoyeeLe ? { envoyee_le: f.envoyeeLe } : {}),
      ...(f.portail ? { transmission: "portail_opticien", portail: f.portail } : {}),
    },
  };
}

/** Le nom du client tel que le titre du dossier le donne (« MARTIN Sophie — progressifs » → « MARTIN Sophie »). */
export const clientDuTitre = (titre: string) => titre.split(/\s+[—–·-]\s+/)[0]?.trim() || titre.trim();

/**
 * Enregistre une facture faite dans le logiciel du magasin : la facture « émise », puis le dossier « Facturé » s'il
 * n'est pas déjà plus loin, et une note dans la conversation. Toujours dans le magasin `ownerId` : un dossier d'un
 * autre magasin n'est pas trouvé. Refuse un numéro déjà connu dans ce dossier, et un dossier dont une facture préparée
 * par Miya attend son numéro (« J'ai vérifié, la facture existe dans le logiciel » sert à celle-ci).
 */
export async function enregistrerFactureLogiciel(db: SupabaseClient, ownerId: string, f: FactureLogiciel): Promise<Enregistrement> {
  const numero = numeroValable(f.numero);
  if (!numero) return { ok: false, message: "Indiquez le numéro de la facture tel qu'il apparaît dans le logiciel du magasin (au moins 3 caractères, dont un chiffre)." };
  const { data: dossier } = await db.from("dossiers").select("id, titre, etape").eq("id", f.dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!dossier) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const { data: factures } = await db.from("factures").select("numero, statut, details").eq("owner_id", ownerId).eq("dossier_id", f.dossierId);
  const existantes = (factures ?? []) as FactureExistante[];
  if (existantes.some((x) => x.statut === "brouillon")) {
    return { ok: false, message: "Une facture préparée par Miya attend déjà son numéro dans ce dossier : indiquez-le sous cette facture (« J'ai vérifié, la facture existe dans le logiciel »)." };
  }
  if (existantes.some((x) => numerosDe(x).includes(compact(numero)) || (f.missionId && texte(objet(x.details).mission_id) === f.missionId))) {
    return { ok: false, message: `La facture n°${numero} est déjà enregistrée dans ce dossier.` };
  }
  const ligne = ligneFactureLogiciel(ownerId, { ...f, numero }, clientDuTitre(String(dossier.titre ?? "")));
  const { data: creee, error } = await db.from("factures").insert(ligne).select("id").single();
  if (error || !creee) {
    return { ok: false, message: error?.code === "23505"
      ? `Le numéro ${numero} est déjà utilisé par une autre facture de Miya : vérifiez le numéro dans le logiciel du magasin.`
      : "La facture n’a pas pu être enregistrée. Réessayez dans un instant." };
  }
  await db.from("dossiers").update({ etape: "facture" })
    .eq("id", f.dossierId).eq("owner_id", ownerId).in("etape", ETAPES_AVANT_FACTURE);
  const complement = [ligne.details.montant_a_completer ? "Montant à compléter" : "",
    f.envoyeeLe ? "" : f.portail ? `À facturer par vous sur ${f.portail.plateforme}` : "Pas encore envoyée à la mutuelle"].filter(Boolean).join(", ");
  await db.from("observations").insert({
    owner_id: ownerId, dossier_id: f.dossierId, auteur: "ia", agent_id: "robot",
    texte: (f.par === "robot"
      // Facture que le robot a aussi envoyée lui-même à la mutuelle (resultat.facture_envoyee)
      ? f.envoyeeLe
        ? `Facture n°${numero} faite dans le logiciel et envoyée à la mutuelle le ${f.envoyeeLe.split("-").reverse().join("/")}, enregistrée dans Miya.`
        : `Facture n°${numero} retrouvée dans le logiciel et enregistrée dans Miya.`
      : `Facture n°${numero} faite dans le logiciel, enregistrée dans Miya.`) + (complement ? ` ${complement}.` : ""),
  });
  return { ok: true, id: creee.id as string };
}

/**
 * Filtre de base (PostgREST) des missions qui peuvent facturer : un sur-ensemble de estMissionFacturation, qui trie
 * ensuite chaque mission lue.
 */
export const FILTRE_MISSIONS_FACTURATION = [
  "type.eq.facturer_logiciel", "titre.ilike.Facturation*", "donnees->>savoir_faire_id.eq." + PARCOURS.facturer,
  "donnees->vente->>choix.eq.facturer", "donnees->vente->point->>id.eq.facturer",
].join(",");

/** Un numéro est rendu : à sa place (n° de facture) ou dans l'ancien champ `numero`. */
export const FILTRE_NUMERO_RENDU = "resultat->>numero_facture.not.is.null,resultat->>numero.not.is.null";

/**
 * Retrouve les factures que le robot a faites dans le logiciel sans que Miya les connaisse (mission de facturation
 * arrêtée avec un numéro de facture), et les enregistre. Deux passages n'en font qu'une : la facture existante, puis la
 * clé unique (magasin, numéro) de la base, l'empêchent. `ownerId` nul : tous les magasins (passage horaire, client
 * administrateur) ; chaque lecture du dossier et chaque écriture restent limitées au magasin de la mission.
 * Une facture déjà enregistrée « pas encore envoyée » que la mission (relancée) a ensuite envoyée elle-même passe
 * « envoyée » (envoisParMiya). Rend le nombre de factures enregistrées ou passées « envoyées ».
 */
export async function retrouverFacturesLogiciel(db: SupabaseClient, ownerId: string | null, dossierId?: string | null): Promise<number> {
  const lire = (filtrees: boolean) => {
    let qm = db.from("missions")
      .select("id, owner_id, dossier_id, statut, type, titre, resultat, created_at, updated_at, numero:donnees->>numero, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, vente_point:donnees->vente->point->>id, facturation_portail:donnees->facturation_portail")
      .in("statut", STATUTS_FACTURE_RETROUVEE).in("type", ["facturer_logiciel", "executer_savoir_faire"])
      .not("dossier_id", "is", null)
      // Lecture d'avant (filtre refusé par la base) : un numéro dans l'ancien `resultat.numero` ; lecture filtrée : le
      // numéro est cherché plus bas (FILTRE_NUMERO_RENDU), « dossier_id » répété ne change rien
      .not(filtrees ? "dossier_id" : "resultat->>numero", "is", null);
    // Seulement les missions qui peuvent facturer : les demandes de PEC et les commandes, qui rendent aussi un numéro,
    // ne repoussent pas une facturation au-delà des 200 lignes lues ; numéro à sa place (`resultat.numero_facture`)
    // ou dans l'ancien `resultat.numero`
    if (filtrees) qm = qm.or(FILTRE_MISSIONS_FACTURATION).or(FILTRE_NUMERO_RENDU);
    if (ownerId) qm = qm.eq("owner_id", ownerId);
    if (dossierId) qm = qm.eq("dossier_id", dossierId);
    return qm.order("updated_at", { ascending: false }).limit(200);
  };
  let { data: lues, error } = await lire(true);
  // Filtre refusé par la base : la lecture d'avant, sans ce filtre (estMissionFacturation trie ensuite)
  if (error) ({ data: lues, error } = await lire(false));
  if (error || !lues?.length) return 0;
  const missions = (lues as MissionLueFacture[]).filter((m) => m.owner_id && (!ownerId || m.owner_id === ownerId) && numeroFactureDeMission(m));
  if (!missions.length) return 0;
  const dossiers = [...new Set(missions.map((m) => m.dossier_id as string))];
  let qf = db.from("factures").select("id, owner_id, dossier_id, numero, statut, details").in("dossier_id", dossiers);
  let qp = db.from("prises_en_charge").select("owner_id, dossier_id, numero:numero_pec").in("dossier_id", dossiers);
  if (ownerId) { qf = qf.eq("owner_id", ownerId); qp = qp.eq("owner_id", ownerId); }
  const [{ data: factures, error: ef }, { data: pecs }] = await Promise.all([qf, qp]);
  // Sans la liste des factures existantes, rien n'est écrit
  if (ef) return 0;
  const lesFactures = (factures ?? []) as FactureExistante[];
  const lesPecs = (pecs ?? []) as { owner_id: string | null; dossier_id: string | null; numero: string | null }[];
  const aujourdhui = jourParis(new Date());
  const retrouvees = facturesRetrouvees(missions, lesFactures, lesPecs, aujourdhui);
  // Facture déjà dans le dossier, « pas encore envoyée », que la mission (relancée) a ensuite envoyée elle-même
  const envois = envoisParMiya(missions, lesFactures, lesPecs, aujourdhui);
  // Montant et part mutuelle notés pour la mission (montantsDeLaMission) : facture envoyée par le robot à enregistrer,
  // ou facture déjà enregistrée dont le montant reste à compléter
  const champs = await champsDesDossiers(db, ownerId, [...retrouvees.filter((r) => r.envoyeeLe), ...envois.filter((e) => montantACompleter(e.details))]);
  const debutDe = new Map(missions.map((m) => [m.id, m.created_at ?? null]));
  const montantsDe = (x: { ownerId: string; dossierId: string; missionId: string }) => {
    const c = champs.get(`${x.ownerId}|${x.dossierId}`);
    return c ? montantsDeLaMission(c, { id: x.missionId, debut: debutDe.get(x.missionId) }) : null;
  };
  let enregistrees = 0;
  for (const r of retrouvees) {
    const montant = r.envoyeeLe ? montantsDe(r) : null;
    const e = await enregistrerFactureLogiciel(db, r.ownerId, {
      dossierId: r.dossierId, numero: r.numero, date: r.date, missionId: r.missionId, par: "robot", portail: r.portail ?? null,
      ...(r.envoyeeLe ? { envoyeeLe: r.envoyeeLe } : {}),
      ...(montant ? { montantTtc: montant.montantTtc, partMutuelle: montant.partMutuelle } : {}),
    });
    if (e.ok) enregistrees++;
  }
  for (const e of envois) {
    if (await enregistrerEnvoiParMiya(db, e, montantACompleter(e.details) ? montantsDe(e) : null)) enregistrees++;
  }
  return enregistrees;
}

/**
 * Les champs utiles aux montants (total TTC, part mutuelle, historique des écritures de Miya, saisies de l'opticien)
 * des dossiers de ces factures, par « magasin|dossier ». Une seule lecture, limitée aux dossiers concernés et à leur
 * magasin ; lecture impossible : aucun montant (la facture est enregistrée quand même, « Montant à compléter »).
 */
async function champsDesDossiers(db: SupabaseClient, ownerId: string | null, factures: readonly { ownerId: string; dossierId: string }[]) {
  const sortie = new Map<string, Record<string, unknown>>();
  if (!factures.length) return sortie;
  try {
    let q = db.from("dossiers")
      .select("id, owner_id, montant_total:champs->>montant_total, part_mutuelle:champs->>part_mutuelle, historique_champs:champs->historique_champs, saisies_opticien:champs->saisies_opticien")
      .in("id", [...new Set(factures.map((f) => f.dossierId))]);
    q = ownerId ? q.eq("owner_id", ownerId) : q.in("owner_id", [...new Set(factures.map((f) => f.ownerId))]);
    const { data, error } = await q;
    if (error || !Array.isArray(data)) return sortie;
    for (const d of data as ({ id: string; owner_id: string | null } & Record<string, unknown>)[]) {
      // Chaque montant ne vaut que pour le dossier de ce magasin
      if (factures.some((f) => f.dossierId === d.id && f.ownerId === d.owner_id)) sortie.set(`${d.owner_id}|${d.id}`, d);
    }
  } catch { /* sans montant : « Montant à compléter » */ }
  return sortie;
}

/**
 * Passe « envoyée à la mutuelle » une facture déjà enregistrée que la mission a envoyée elle-même (envoisParMiya), avec
 * une note dans la conversation. Mise à jour limitée au magasin et au dossier, et seulement si la facture attend encore
 * son envoi par e-mail ou dépôt (ni déjà envoyée, ni à facturer par l'opticien sur un portail) : deux passages n'écrivent
 * qu'une note. Rend vrai si la facture a été mise à jour.
 */
async function enregistrerEnvoiParMiya(db: SupabaseClient, e: EnvoiParMiya, montants: { montantTtc: number | null; partMutuelle: number | null } | null): Promise<boolean> {
  const maj = envoiParMiyaEnregistre({ statut: e.statut, details: e.details }, e.envoyeeLe, montants);
  if ("erreur" in maj) return false;
  const { data, error } = await db.from("factures").update(maj)
    .eq("id", e.factureId).eq("owner_id", e.ownerId).eq("dossier_id", e.dossierId)
    .eq("details->>envoi_mutuelle", "a_faire").is("details->>transmission", null).select("id");
  if (error || !Array.isArray(data) || !data.length) return false;
  await db.from("observations").insert({
    owner_id: e.ownerId, dossier_id: e.dossierId, auteur: "ia", agent_id: "robot",
    texte: noteEnvoiParMiya(e.numero, e.envoyeeLe, montantACompleter(maj.details)),
  });
  return true;
}

// ---------------------------------------------------------------- « Facturé » ne veut pas dire « envoyé »

/** Libellé de l'étape « facture » quand la facture n'est pas encore envoyée à la mutuelle. */
export const FACTURE_PAS_ENVOYEE = "Facturé · pas encore envoyé";

type FactureEnvoi = { statut: string; details?: unknown };

// Plateforme où l'opticien facture lui-même (Mercer Pro Santé) : deux étapes bien distinctes.
// Étape 1 : la facture est faite dans le logiciel (`details.transmission = "portail_opticien"`, `envoi_mutuelle =
// "a_faire"`) ; étape 2 : l'opticien la facture sur le portail (« Facturé sur <Plateforme> »), ce qui vaut envoi.

/** Valeur de `details.transmission` pour une facture que l'opticien facture lui-même sur le portail. */
export const TRANSMISSION_PORTAIL_OPTICIEN = "portail_opticien";

/** La facture est-elle à facturer par l'opticien sur un portail (ou déjà facturée par lui) ? */
export const factureParPortailOpticien = (details: unknown) => objet(details).transmission === TRANSMISSION_PORTAIL_OPTICIEN;

/** Le nom de la plateforme où l'opticien facture cette facture (`details.portail.plateforme`), ou « la plateforme ». */
export function plateformeDeFacture(details: unknown): string {
  return texte(objet(objet(details).portail).plateforme) || "la plateforme";
}

/** La facture attend que l'opticien la facture sur le portail : le nom de la plateforme, sinon null. */
export function plateformeAFacturer(f: FactureEnvoi): string | null {
  if (["brouillon", "annulee"].includes(f.statut)) return null;
  const d = objet(f.details);
  return d.envoi_mutuelle === "a_faire" && factureParPortailOpticien(d) ? plateformeDeFacture(d) : null;
}

/** « Facturé sur le logiciel · à facturer sur Mercer Pro Santé » : étape 1 faite, étape 2 à faire par l'opticien. */
export const libelleAFacturerSur = (plateforme: string) => `Facturé sur le logiciel · à facturer sur ${plateforme}`;

/**
 * Le libellé « Facturé » d'un dossier dont une facture n'est pas encore partie : « Facturé sur le logiciel · à facturer
 * sur <Plateforme> » (l'opticien facture lui-même sur le portail) avant « Facturé · pas encore envoyé » (envoi par
 * e-mail) ; null quand tout est parti (« Facturé · attente paiement »).
 */
export function libelleFactureNonEnvoyee(factures: readonly FactureEnvoi[]): string | null {
  const plateforme = factures.map(plateformeAFacturer).find(Boolean);
  if (plateforme) return libelleAFacturerSur(plateforme);
  return factureNonEnvoyee(factures) ? FACTURE_PAS_ENVOYEE : null;
}

/**
 * Le dossier a une facture émise que rien ne dit envoyée (`details.envoi_mutuelle = "a_faire"`). Les factures
 * d'avant ce réglage (sans `envoi_mutuelle`) ne sont jamais concernées : elles gardent leur affichage.
 */
export function factureNonEnvoyee(factures: readonly FactureEnvoi[]): boolean {
  return factures.some((f) => !["brouillon", "annulee"].includes(f.statut) && objet(f.details).envoi_mutuelle === "a_faire");
}

/** Le libellé de l'étape d'un dossier : « Facturé · pas encore envoyé » au lieu de « Facturé · attente paiement » si besoin. */
export function libelleEtapeDossier(etape: string, libelles: Record<string, string>, factures: readonly FactureEnvoi[]): string {
  if (etape === "facture") {
    const nonEnvoyee = libelleFactureNonEnvoyee(factures);
    if (nonEnvoyee) return nonEnvoyee;
  }
  return libelles[etape] ?? etape;
}

/** La ligne « Envoi » d'une facture enregistrée ici, ou null pour les autres (affichage d'avant). */
export function envoiMutuelle(details: unknown): { valeur: string; detail?: string } | null {
  const d = objet(details);
  if (factureParPortailOpticien(d)) {
    const p = plateformeDeFacture(d);
    if (d.envoi_mutuelle === "a_faire") return { valeur: `À facturer par vous sur ${p}`, detail: "Faite dans le logiciel. Le délai de paiement et les relances partiront de la date de facturation sur la plateforme" };
    if (d.envoi_mutuelle === "envoyee") {
      const le = texte(d.envoyee_le);
      return { valeur: le ? `Facturé sur ${p} le ${le.split("-").reverse().join("/")}` : `Facturé sur ${p}`,
        ...(d.montant_a_completer === true ? { detail: "Pas de relance tant que le montant n’est pas complété" } : {}) };
    }
  }
  if (d.envoi_mutuelle === "a_faire") return { valeur: "Pas encore envoyée à la mutuelle", detail: "Le délai de paiement et les relances partiront de la date d’envoi" };
  if (d.envoi_mutuelle === "envoyee") {
    const le = texte(d.envoyee_le);
    return { valeur: le ? `Envoyée à la mutuelle le ${le.split("-").reverse().join("/")}` : "Envoyée à la mutuelle",
      ...(d.montant_a_completer === true ? { detail: "Pas de relance tant que le montant n’est pas complété" } : {}) };
  }
  return null;
}

/**
 * La mise à jour qui marque une facture envoyée à la mutuelle : `details` gardés et complétés, l'échéance comptée à
 * partir de l'envoi (aucune tant que le montant est à compléter : pas de relance d'une facture de « 0,00 € »).
 * Refusée si la facture n'attend pas d'envoi (déjà envoyée, ou facture d'avant ce réglage).
 */
export function envoiEnregistre(f: { statut: string; details?: unknown }, envoyeeLe: string,
  /** Délai de paiement de la fiche du portail (« Délai de paiement après dépôt (jours) », La norme) ; sinon DELAI_PAIEMENT_JOURS. */ delaiJours?: number | null): { details: Record<string, unknown>; echeance: string | null } | { erreur: string } {
  if (f.statut === "brouillon" || f.statut === "annulee") return { erreur: "Cette facture n’est pas émise : elle ne peut pas être marquée envoyée." };
  const d = objet(f.details);
  if (d.envoi_mutuelle !== "a_faire") return { erreur: "Cette facture n’attend pas d’envoi : rechargez la page pour voir son état." };
  return { details: { ...d, envoi_mutuelle: "envoyee", envoyee_le: envoyeeLe },
    echeance: d.montant_a_completer === true ? null : echeanceApresEnvoi(envoyeeLe, delaiJours && delaiJours > 0 ? delaiJours : DELAI_PAIEMENT_JOURS) };
}

/**
 * Une facture déjà enregistrée « pas encore envoyée » (par e-mail), que l'opticien doit en fait facturer lui-même sur
 * une plateforme (facture retrouvée avant ce réglage, ou mauvais bouton choisi) : peut-elle passer à l'étape 2 ?
 */
export function peutPasserSurPlateforme(f: { statut: string; details?: unknown }): boolean {
  const d = objet(f.details);
  return !["brouillon", "annulee"].includes(f.statut) && d.envoi_mutuelle === "a_faire" && !factureParPortailOpticien(d);
}

/**
 * La mise à jour qui la fait passer « à facturer sur <Plateforme> » : `details.transmission` et `details.portail`
 * fusionnés (rien d'autre n'est retiré), et plus d'échéance tant que l'opticien n'a pas facturé sur le portail.
 */
export function passageSurPlateforme(f: { statut: string; details?: unknown }, portail: ValeursPortail): { details: Record<string, unknown>; echeance: null } | { erreur: string } {
  if (!peutPasserSurPlateforme(f)) return { erreur: "Cette facture n’attend pas d’envoi : rechargez la page pour voir son état." };
  return { details: { ...objet(f.details), transmission: TRANSMISSION_PORTAIL_OPTICIEN, portail }, echeance: null };
}

/**
 * Facture déjà enregistrée que la mission a envoyée elle-même (envoisParMiya) : la même mise à jour que « Envoyée à la
 * mutuelle » (envoiEnregistre), et, si son montant restait à compléter, le montant noté pour la mission
 * (montantsDeLaMission) : l'échéance part alors de la date d'envoi. Sans montant connu, il reste à compléter.
 */
export function envoiParMiyaEnregistre(f: { statut: string; details?: unknown }, envoyeeLe: string, montants?: { montantTtc: number | null; partMutuelle: number | null } | null):
  { details: Record<string, unknown>; echeance: string | null; montant_ttc?: number; part_mutuelle?: number } | { erreur: string } {
  const maj = envoiEnregistre(f, envoyeeLe);
  if ("erreur" in maj) return maj;
  const total = montants?.montantTtc;
  if (maj.details.montant_a_completer !== true || total == null || !Number.isFinite(total) || total <= 0) return maj;
  const { montant_a_completer: _complete, ...details } = maj.details;
  const part = montants?.partMutuelle;
  return { details, echeance: echeanceApresEnvoi(envoyeeLe), montant_ttc: total,
    ...(part != null && Number.isFinite(part) && part >= 0 && part <= total ? { part_mutuelle: part } : {}) };
}

/** La note de la conversation quand Miya a envoyé elle-même une facture déjà enregistrée. */
export function noteEnvoiParMiya(numero: string, envoyeeLe: string, montantACompleterEncore: boolean): string {
  return `Facture n°${numero} envoyée à la mutuelle le ${envoyeeLe.split("-").reverse().join("/")} par Miya.` + (montantACompleterEncore ? ` ${MONTANT_A_COMPLETER}.` : "");
}

/**
 * La note écrite dans la conversation du dossier quand l'opticien indique l'envoi : « Facturé sur Mercer Pro Santé
 * par l'opticien le 22/12/2026 » pour une facture qu'il facture lui-même sur le portail, sinon l'envoi à la mutuelle.
 */
export function noteEnvoi(numero: string, envoyeeLe: string, details: unknown): string {
  const le = envoyeeLe.split("-").reverse().join("/");
  return factureParPortailOpticien(details)
    ? `Facturé sur ${plateformeDeFacture(details)} par l'opticien le ${le} (facture n°${numero}).`
    : `Facture n°${numero} envoyée à la mutuelle le ${le} (indiqué par l'opticien).`;
}

/**
 * Parmi ces dossiers, le libellé « Facturé » de ceux dont une facture émise n'est pas encore partie
 * (libelleFactureNonEnvoyee), pour les listes. Lecture limitée au magasin ; en cas d'erreur, aucun dossier
 * (l'affichage d'avant reste).
 */
export async function libellesFactureNonEnvoyee(db: SupabaseClient, ownerId: string | null, dossierIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(dossierIds.filter(Boolean))];
  const parDossier = new Map<string, FactureEnvoi[]>();
  for (let i = 0; i < ids.length; i += 200) {
    let q = db.from("factures").select("dossier_id, statut, details").in("dossier_id", ids.slice(i, i + 200))
      .eq("details->>envoi_mutuelle", "a_faire");
    if (ownerId) q = q.eq("owner_id", ownerId);
    const { data, error } = await q;
    if (error) return new Map();
    for (const f of (data ?? []) as { dossier_id: string | null; statut: string; details?: unknown }[]) {
      if (f.dossier_id) parDossier.set(f.dossier_id, [...(parDossier.get(f.dossier_id) ?? []), f]);
    }
  }
  const sortie = new Map<string, string>();
  for (const [id, factures] of parDossier) {
    const libelle = libelleFactureNonEnvoyee(factures);
    if (libelle) sortie.set(id, libelle);
  }
  return sortie;
}

/**
 * Parmi ces dossiers, ceux dont une facture émise n'est pas encore envoyée à la mutuelle (`envoi_mutuelle = "a_faire"`),
 * pour afficher « Facturé · pas encore envoyé » dans les listes. Lecture limitée au magasin ; en cas d'erreur, aucun
 * dossier (l'affichage d'avant reste).
 */
export async function dossiersFactureNonEnvoyee(db: SupabaseClient, ownerId: string | null, dossierIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(dossierIds.filter(Boolean))];
  const sortie = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    let q = db.from("factures").select("dossier_id, statut, details").in("dossier_id", ids.slice(i, i + 200))
      .eq("details->>envoi_mutuelle", "a_faire");
    if (ownerId) q = q.eq("owner_id", ownerId);
    const { data, error } = await q;
    if (error) return new Set();
    for (const f of (data ?? []) as { dossier_id: string | null; statut: string; details?: unknown }[]) {
      if (f.dossier_id && factureNonEnvoyee([f])) sortie.add(f.dossier_id);
    }
  }
  return sortie;
}
