// Le passage qui applique le classement « À facturer sur les plateformes » (lib/classement-portail.ts) aux factures
// d'un magasin, et la vérification que la facture est réellement dans la liste.
// Appelé avec confirmerFacturesEmises (lib/facture-emission.ts) : à l'ouverture de « À facturer sur les plateformes »,
// de Factures, du tableau de bord et du dossier, au passage de app/api/cron, et par le robot à jour dès la fin d'une
// mission de facturation (lib/facture-fin-mission.ts) ; aussi juste après « Facture déjà faite dans le logiciel ».
// - Ne crée jamais de facture : mise à jour de la ligne existante, seulement si elle est toujours dans l'état lu.
// - Idempotent : une facture déjà classée ou déjà déposée n'est jamais modifiée ; une seule note par facture.
// - Pas de suivi du paiement avant le dépôt : une facture « envoi à faire » perd son échéance (rien d'autre ne change).
// - Après le classement, la liste est relue avec la même condition que la page (lireAFacturer) : une facture qui doit y
//   être et n'y est pas est classée de nouveau ; si elle n'y est toujours pas, le dossier le dit (note), une tâche est
//   créée pour l'opticien (sans doublon) et le résultat de la mission qui l'a faite le dit.
// Chaque lecture et chaque écriture restent limitées au magasin de la facture (owner_id), y compris avec la clé serveur.
// Pas d'import serveur Next : le robot l'utilise aussi. Testé dans tests/classement-portail-passage.test.ts.
import type { SupabaseClient } from "@supabase/supabase-js";
import { chargerFacturationPortail } from "./cartes-plateformes";
import { nomsDuDossier, type PecMission } from "./contexte-dossier";
import { accordPropose, memePlateforme, regleFacturationPortail, type CarteFacturationPortail } from "./facturation-portail";
import { TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { mentionAccord, montantAccordeDuDossier, partMutuelleFacture, type MentionAccord } from "./accord-facture";
import {
  declassement, decisionClassement, factureAClasser, factureClassee, ficheDeLaRegle, majClassement, MENTION_PREPAREE, missionDeLaFacture,
  noteClassement, noteDejaEcrite, nomsPourRegle, organismeDuDossier, STATUTS_A_DEPOSER, titreAbsenceListe,
  type DecisionClassement, type FactureAClasser, type FicheCatalogue, type MissionDuDossier,
} from "./classement-portail";
import { creerTache } from "./taches-ecriture";

type Db = SupabaseClient;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Au plus ce nombre de factures « envoi à faire » est lu par passage (les plus récentes d'abord). */
export const LIMITE_CLASSEMENT = 300;

/**
 * La condition de la liste « À facturer sur les plateformes », telle que lireAFacturer la pose
 * (lib/liste-facturer-plateformes-serveur.ts ; tests/classement-portail-passage.test.ts vérifie qu'elles restent
 * les mêmes) : magasin, `details.transmission = "portail_opticien"`, `details.envoi_mutuelle = "a_faire"`, ni brouillon
 * ni annulée.
 */
export const CONDITION_LISTE = { transmission: TRANSMISSION_PORTAIL_OPTICIEN, envoi: "a_faire", statutsExclus: "(brouillon,annulee)" } as const;

/** Les colonnes lues d'une facture « envoi à faire ». */
const COLONNES_FACTURE = "id, owner_id, dossier_id, numero, statut, date_emission, echeance, part_mutuelle, details";
/** Les clés de `details` relues au moment d'écrire : un autre passage entre-temps (montants, écart, envoi) → rien. */
const ETAT_LU = ["envoi_mutuelle", "envoyee_le", "montant_a_completer", "montant_raison", "ecart_dossier_total", "ecart_dossier_mutuelle"];
/** La valeur d'une clé de `details` telle que PostgREST la lit en texte (`details->>cle`) ; undefined : pas comparable (objet). */
const enTexte = (v: unknown): string | null | undefined =>
  v == null ? null : typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : undefined;

/** Les fiches du catalogue commun (plateformes et mutuelles) avec leurs réponses. null : lecture impossible. */
export async function chargerFichesCatalogue(db: Db): Promise<FicheCatalogue[] | null> {
  try {
    const [c, p, m] = await Promise.all([
      db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses"),
      db.from("plateformes_tp").select("id, nom").is("owner_id", null),
      db.from("mutuelles").select("id, nom, url, domaines").is("owner_id", null),
    ]);
    if (c.error || p.error || m.error) return null;
    const reponses = new Map<string, Record<string, unknown>>();
    for (const x of (c.data ?? []) as { plateforme_id: string | null; mutuelle_id: string | null; reponses: unknown }[]) {
      const id = x.plateforme_id ?? x.mutuelle_id;
      if (id) reponses.set(id, objet(x.reponses));
    }
    return [
      ...((p.data ?? []) as { id: string; nom: string }[]).map((x): FicheCatalogue => ({ id: x.id, genre: "plateforme", nom: String(x.nom ?? ""), reponses: reponses.get(x.id) ?? {} })),
      ...((m.data ?? []) as { id: string; nom: string; url?: string | null; domaines?: string[] | null }[])
        .map((x): FicheCatalogue => ({ id: x.id, genre: "mutuelle", nom: String(x.nom ?? ""), reponses: reponses.get(x.id) ?? {}, url: x.url ?? null, domaines: x.domaines ?? null })),
    ].filter((f) => f.nom.trim());
  } catch { return null; }
}

type PecLue = PecMission & { owner_id?: string | null; dossier_id?: string | null; created_at?: string | null };
type DossierLu = { id: string; owner_id: string | null; champs?: unknown };

/** Tout ce qu'il faut pour décider, lu une fois pour les factures du passage. null : une lecture a échoué (rien n'est affirmé). */
type Contexte = {
  dossiers: Map<string, DossierLu>; pecs: PecLue[]; missions: MissionDuDossier[];
  cartes: CarteFacturationPortail[]; fiches: FicheCatalogue[];
};

async function lireContexte(db: Db, ownerId: string | null, factures: readonly FactureAClasser[]): Promise<Contexte | null> {
  const ids = [...new Set(factures.map((f) => f.dossier_id).filter((x): x is string => !!x))];
  if (!ids.length) return null;
  const dossiers = new Map<string, DossierLu>();
  const pecs: PecLue[] = [], missions: MissionDuDossier[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const paquet = ids.slice(i, i + 100);
    let qd = db.from("dossiers").select("id, owner_id, champs").in("id", paquet);
    let qp = db.from("prises_en_charge").select("owner_id, dossier_id, organisme, plateforme, numero_pec, statut, montant_accorde, created_at").in("dossier_id", paquet);
    let qm = db.from("missions")
      .select("id, owner_id, dossier_id, statut, type, titre, created_at, updated_at, sans_envoi:donnees->sans_envoi, vente_mode:donnees->vente->>mode, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, vente_point:donnees->vente->point->>id")
      .in("dossier_id", paquet);
    if (ownerId) { qd = qd.eq("owner_id", ownerId); qp = qp.eq("owner_id", ownerId); qm = qm.eq("owner_id", ownerId); }
    const [d, p, m] = await Promise.all([qd, qp, qm.order("updated_at", { ascending: false }).limit(1000)]);
    if (d.error || p.error || m.error) return null;
    for (const x of (d.data ?? []) as DossierLu[]) dossiers.set(`${x.owner_id}|${x.id}`, x);
    pecs.push(...((p.data ?? []) as PecLue[]));
    missions.push(...((m.data ?? []) as MissionDuDossier[]));
  }
  const [cartes, fiches] = await Promise.all([chargerFacturationPortail(db), chargerFichesCatalogue(db)]);
  if (!cartes || !fiches) return null;
  return { dossiers, pecs, missions, cartes, fiches };
}

/** Ce que le passage sait d'une facture : la décision, et ce qu'il faut pour l'écrire. */
type Examen = { f: FactureAClasser; decision: DecisionClassement; pecs: PecLue[]; champs: unknown; missions: MissionDuDossier[] };

function examiner(f: FactureAClasser, ctx: Contexte): Examen | null {
  const dossier = ctx.dossiers.get(`${f.owner_id}|${f.dossier_id}`);
  // Un dossier d'un autre magasin (ou illisible) ne dit rien de cette facture
  if (!dossier || dossier.owner_id !== f.owner_id) return null;
  const pecs = ctx.pecs.filter((p) => p.dossier_id === f.dossier_id && (!p.owner_id || p.owner_id === f.owner_id))
    .sort((a, b) => texte(b.created_at).localeCompare(texte(a.created_at)));
  const missions = ctx.missions.filter((m) => m.dossier_id === f.dossier_id && (!m.owner_id || m.owner_id === f.owner_id));
  const noms = nomsDuDossier(dossier.champs, pecs[0] ?? null);
  // La règle telle que le reste de Miya la lit pour ce dossier ; sinon celle de la plateforme par laquelle passe sa mutuelle
  const regle = regleFacturationPortail(noms, ctx.cartes) ?? regleFacturationPortail(nomsPourRegle(noms, ctx.fiches), ctx.cartes);
  const decision = decisionClassement(f, {
    regle, ficheRegle: regle ? ficheDeLaRegle(regle, ctx.cartes) : null, organisme: organismeDuDossier(noms, ctx.fiches), missions,
  });
  return { f, decision, pecs, champs: dossier.champs, missions };
}

/** La mention « accord = facture » d'une facture classée sur `plateforme` (lib/accord-facture.ts). */
function mentionDe(e: { f: FactureAClasser; pecs: PecLue[]; champs: unknown }, plateforme: string): MentionAccord {
  const accorde = montantAccordeDuDossier(e.pecs, e.champs, (p) => memePlateforme(p.plateforme, plateforme) || memePlateforme(p.organisme, plateforme));
  return mentionAccord(accorde, partMutuelleFacture(e.f));
}

/** Écrit le classement si la facture est toujours dans l'état lu. Rend vrai si la ligne a été écrite. */
async function ecrireClassement(db: Db, e: Examen, quand: string): Promise<boolean> {
  const { f, decision } = e;
  if (!decision.classer || !f.owner_id || !f.dossier_id) return false;
  const maj = majClassement(f, decision, { accord: accordPropose(e.pecs, decision.plateforme), quand });
  const d = objet(f.details);
  let q = db.from("factures").update(maj).eq("id", f.id).eq("owner_id", f.owner_id).eq("dossier_id", f.dossier_id).eq("statut", f.statut)
    .is("details->>transmission", null);
  for (const cle of ETAT_LU) {
    const v = enTexte(d[cle]);
    if (v === null) q = q.is(`details->>${cle}`, null);
    else if (v !== undefined) q = q.eq(`details->>${cle}`, v);
  }
  const { data, error } = await q.select("id");
  if (error || !Array.isArray(data) || !data.length) return false;
  if (!noteDejaEcrite(f)) await noterUneFois(db, f.owner_id, f.dossier_id, noteClassement(f.numero, decision, mentionDe(e, decision.plateforme)));
  return true;
}

/** Écrit la note dans la conversation du dossier, sauf si la même y est déjà (une seule note par facture). */
async function noterUneFois(db: Db, ownerId: string, dossierId: string, note: string): Promise<void> {
  const { data: deja, error } = await db.from("observations").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("texte", note).limit(1);
  if (!error && Array.isArray(deja) && deja.length) return;
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: note });
}

/** Les factures (parmi `ids`) qui sont dans la liste, relues avec la même condition que la page. null : lecture impossible. */
export async function dansLaListe(db: Db, ownerId: string, ids: readonly string[]): Promise<Set<string> | null> {
  if (!ids.length) return new Set();
  const { data, error } = await db.from("factures").select("id")
    .eq("owner_id", ownerId).eq("details->>transmission", CONDITION_LISTE.transmission).eq("details->>envoi_mutuelle", CONDITION_LISTE.envoi)
    .not("statut", "in", CONDITION_LISTE.statutsExclus).in("id", [...ids]);
  if (error || !Array.isArray(data)) return null;
  return new Set((data as { id: string }[]).map((x) => x.id));
}

/**
 * La facture devait être dans la liste et n'y est toujours pas : note dans le dossier, tâche pour l'opticien (une seule :
 * même titre, même dossier) et résultat de la mission qui l'a faite. Rien de plus si la tâche existait déjà.
 */
async function signalerAbsence(db: Db, e: Examen, plateforme: string): Promise<void> {
  const { f } = e;
  if (!f.owner_id || !f.dossier_id) return;
  const titre = titreAbsenceListe(f.numero, plateforme);
  const message = `${titre}. Miya n'a pas pu l'y classer : déposez-la vous-même sur ${plateforme}, puis cliquez sur « Facturé sur ${plateforme} » dans le dossier.`;
  const tache = await creerTache(db, f.owner_id, {
    titre, type: "autre", source: "agent", dossier_id: f.dossier_id, facture_id: f.id,
    detail: message, lien: { facture_id: f.id, page: "/espace/facturer-plateformes" },
  }, { garder: true }).catch(() => ({ id: null, existante: false }));
  if (tache.existante) return;
  await noterUneFois(db, f.owner_id, f.dossier_id, message);
  const mission = missionDeLaFacture(f, e.missions);
  if (!mission) return;
  const { data: m } = await db.from("missions").select("resultat").eq("id", mission.id).eq("owner_id", f.owner_id).maybeSingle();
  if (!m) return;
  await db.from("missions").update({ resultat: { ...objet(m.resultat), liste_a_facturer: { present: false, facture: f.numero, plateforme, message } } })
    .eq("id", mission.id).eq("owner_id", f.owner_id);
}

/** Relit une facture (son état du moment), dans son magasin. */
async function relire(db: Db, f: FactureAClasser): Promise<FactureAClasser | null> {
  if (!f.owner_id) return null;
  const { data } = await db.from("factures").select(COLONNES_FACTURE).eq("id", f.id).eq("owner_id", f.owner_id).maybeSingle();
  return (data as FactureAClasser | null) ?? null;
}

/**
 * Les factures « envoi à faire » qui ont encore une échéance perdent leur échéance (rien d'autre ne change) : le délai
 * de paiement, le retard et les relances ne partent que du dépôt (« Facturé sur … », « Envoyée à la mutuelle », ou dépôt
 * confirmé par Miya). Rend le nombre de factures corrigées.
 */
async function retirerEcheancesAvantDepot(db: Db, factures: readonly FactureAClasser[]): Promise<number> {
  let n = 0;
  for (const f of factures) {
    if (!f.echeance || !f.owner_id || objet(f.details).envoi_mutuelle !== "a_faire") continue;
    const { data, error } = await db.from("factures").update({ echeance: null }).eq("id", f.id).eq("owner_id", f.owner_id)
      .eq("details->>envoi_mutuelle", "a_faire").not("echeance", "is", null).select("id");
    if (!error && Array.isArray(data) && data.length) n++;
  }
  return n;
}

/** Rapport d'un passage (lecture seule possible avec `ecrire: false`) : ce qui serait classé, ce qui reste, et pourquoi. */
export type RapportClassement = {
  classees: { id: string; numero: string; plateforme: string; raison: string }[];
  laissees: { id: string; numero: string; motif: string }[];
  echeancesRetirees: number; absentes: string[];
  /** Les factures réellement classées par ce passage (écriture faite). */
  ecrites: number;
};

/**
 * Le passage : classe les factures du magasin `ownerId` (tous les magasins si null, chaque écriture dans le magasin de
 * la facture), éventuellement d'un seul dossier, retire les échéances posées avant le dépôt, sort de la liste une
 * facture « préparée sans envoyer » dont l'envoi a été confié à Miya, puis vérifie que chaque facture classée est
 * réellement dans la liste. `ecrire: false` : rien n'est écrit, le rapport dit ce qui serait fait.
 */
export async function passageClassement(db: Db, ownerId: string | null, dossierId?: string | null, o: { ecrire?: boolean; quand?: Date } = {}): Promise<RapportClassement> {
  const ecrire = o.ecrire !== false;
  const quand = (o.quand ?? new Date()).toISOString();
  const rapport: RapportClassement = { classees: [], laissees: [], echeancesRetirees: 0, absentes: [], ecrites: 0 };
  let q = db.from("factures").select(COLONNES_FACTURE).eq("details->>envoi_mutuelle", "a_faire").in("statut", STATUTS_A_DEPOSER).not("dossier_id", "is", null);
  if (ownerId) q = q.eq("owner_id", ownerId);
  if (dossierId) q = q.eq("dossier_id", dossierId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(LIMITE_CLASSEMENT);
  if (error || !Array.isArray(data)) return rapport;
  const factures = (data as FactureAClasser[]).filter((f) => f.owner_id && (!ownerId || f.owner_id === ownerId));
  if (ecrire) rapport.echeancesRetirees = await retirerEcheancesAvantDepot(db, factures);
  else rapport.echeancesRetirees = factures.filter((f) => !!f.echeance).length;
  const aClasser = factures.filter(factureAClasser);
  const classeesAvant = factures.filter(factureClassee);
  if (!aClasser.length && !classeesAvant.some((f) => objet(objet(f.details).classement).raison === "preparee")) return rapport;
  const ctx = await lireContexte(db, ownerId, [...aClasser, ...classeesAvant]);
  if (!ctx) return rapport;

  // Facture « préparée sans envoyer » dont l'envoi est confié à Miya : hors de la liste pendant qu'elle dépose
  for (const f of classeesAvant) {
    const missions = ctx.missions.filter((m) => m.dossier_id === f.dossier_id && (!m.owner_id || m.owner_id === f.owner_id));
    const details = declassement(f, missions, quand);
    if (!details || !ecrire || !f.owner_id) continue;
    await db.from("factures").update({ details }).eq("id", f.id).eq("owner_id", f.owner_id)
      .eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire").eq("details->classement->>raison", "preparee");
  }

  const attendues: Examen[] = [];
  for (const f of aClasser) {
    const e = examiner(f, ctx);
    if (!e) { rapport.laissees.push({ id: f.id, numero: f.numero, motif: "dossier illisible" }); continue; }
    if (!e.decision.classer) { rapport.laissees.push({ id: f.id, numero: f.numero, motif: e.decision.motif }); continue; }
    rapport.classees.push({ id: f.id, numero: f.numero, plateforme: e.decision.plateforme, raison: e.decision.raison });
    if (!ecrire) continue;
    if (await ecrireClassement(db, e, quand)) rapport.ecrites++;
    attendues.push(e);
  }
  if (!ecrire || !attendues.length) return rapport;

  // Vérification : chaque facture classée est-elle réellement dans la liste (même condition que la page) ?
  for (const magasin of [...new Set(attendues.map((e) => e.f.owner_id as string))]) {
    const siennes = attendues.filter((e) => e.f.owner_id === magasin);
    const presentes = await dansLaListe(db, magasin, siennes.map((e) => e.f.id));
    if (!presentes) continue; // lecture impossible : rien n'est affirmé, le prochain passage vérifiera
    for (const e of siennes) {
      if (presentes.has(e.f.id) || !e.decision.classer) continue;
      // Pas dans la liste alors qu'elle devrait : classée de nouveau, sur son état du moment
      const fraiche = await relire(db, e.f);
      if (fraiche && factureClassee(fraiche)) continue;
      if (fraiche && factureAClasser(fraiche)) await ecrireClassement(db, { ...e, f: fraiche }, quand);
      const encore = await dansLaListe(db, magasin, [e.f.id]);
      if (!encore || encore.has(e.f.id)) continue;
      // Toujours pas dans la liste (et ni déposée ni annulée entre-temps) : le dossier, l'opticien et la mission le savent
      const apres = await relire(db, e.f);
      if (apres && objet(apres.details).envoi_mutuelle !== "a_faire") continue;
      if (apres && !STATUTS_A_DEPOSER.includes(apres.statut)) continue;
      rapport.absentes.push(e.f.id);
      await signalerAbsence(db, e, e.decision.plateforme);
    }
  }
  return rapport;
}

/** Le passage, tel que confirmerFacturesEmises l'appelle : rend le nombre de factures classées. Ne lève jamais d'erreur. */
export async function classerFacturesPortail(db: Db, ownerId: string | null, dossierId?: string | null): Promise<number> {
  try {
    const r = await passageClassement(db, ownerId, dossierId);
    return r.ecrites + r.echeancesRetirees;
  } catch {
    return 0;
  }
}

/** Ce que la liste montre en plus pour une ligne : « Préparée par Miya, pas encore déposée », et l'accord comparé à la facture. */
export type InfoLigne = { preparee: string | null; accord: MentionAccord };

/**
 * Pour les factures de la liste (`factureIds`, magasin `ownerId`) : la mention « préparée par Miya » et l'écart avec
 * l'accord (lib/accord-facture.ts). Lecture seule ; une lecture impossible rend une liste vide (rien n'est affiché).
 */
export async function infosLignes(db: Db, ownerId: string, factureIds: readonly string[]): Promise<Map<string, InfoLigne>> {
  const sortie = new Map<string, InfoLigne>();
  try {
    if (!factureIds.length) return sortie;
    const { data: fs, error } = await db.from("factures").select("id, dossier_id, part_mutuelle, details").eq("owner_id", ownerId).in("id", [...factureIds]);
    if (error || !Array.isArray(fs)) return sortie;
    const factures = fs as { id: string; dossier_id: string | null; part_mutuelle?: unknown; details?: unknown }[];
    const dossiers = [...new Set(factures.map((f) => f.dossier_id).filter((x): x is string => !!x))];
    const [p, d] = await Promise.all([
      db.from("prises_en_charge").select("dossier_id, organisme, plateforme, statut, montant_accorde, created_at").eq("owner_id", ownerId).in("dossier_id", dossiers),
      db.from("dossiers").select("id, montant_accorde:champs->>montant_accorde").eq("owner_id", ownerId).in("id", dossiers),
    ]);
    if (p.error || d.error) return sortie;
    const pecs = (p.data ?? []) as PecLue[];
    const champs = new Map(((d.data ?? []) as { id: string; montant_accorde?: unknown }[]).map((x) => [x.id, { montant_accorde: x.montant_accorde }]));
    for (const f of factures) {
      const det = objet(f.details);
      const plateforme = texte(objet(det.portail).plateforme);
      const accorde = montantAccordeDuDossier(pecs.filter((x) => x.dossier_id === f.dossier_id), champs.get(f.dossier_id ?? "") ?? {},
        (x) => !!plateforme && (memePlateforme(x.plateforme, plateforme) || memePlateforme(x.organisme, plateforme)));
      sortie.set(f.id, {
        preparee: objet(det.classement).raison === "preparee" ? MENTION_PREPAREE : null,
        accord: mentionAccord(accorde, partMutuelleFacture(f)),
      });
    }
  } catch { /* rien d'affiché en plus */ }
  return sortie;
}
