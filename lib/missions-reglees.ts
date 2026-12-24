// « C'est réglé » : l'opticien (ou une facture entièrement faite) règle ce qu'une mission arrêtée devait faire.
// Une seule écriture pour la fiche, les boutons de facture et la conversation du dossier : `donnees.reglee` fusionné
// (aucune autre clé touchée, statut de la mission INCHANGÉ : un échec reste un échec), tâches de la mission fermées.
// La règle « mission réglée » elle-même est dans lib/fiche-dossier.ts (missionReglee).
// Toute lecture et toute écriture sont limitées au magasin (owner_id) et au dossier donné.
import type { SupabaseClient } from "@supabase/supabase-js";
import { STATUTS_ARRETES, factureFaitePour, missionReglee, regleeEnregistree, type FactureReelle, type MissionAReglee, type MissionReglee } from "./fiche-dossier";
import { ETAPES_AVANT_FACTURE, estMissionFacturation, numeroFactureDeMission } from "./facture-logiciel";
import { etapesSuivies } from "./processus/suivi";
import { entrainementAutorise } from "./procedures/entrainement";
import type { PlanProcessus } from "./points-depart";
import { appliquerFermetures, fermerTachesDeMission } from "./taches-ecriture";
import { TYPES_MISSION, fermeturesMissionsReglees } from "./taches-fermeture";
import { missionDeTache, type TacheTri } from "./taches-priorite";
import { attenteApresDocument } from "./pec-mixte";

/**
 * Ce qui est écrit dans `donnees.reglee`. « plateforme » : facture faite dans le logiciel, à facturer par l'opticien sur
 * le portail de cette plateforme (raison « À facturer par vous sur <plateforme> »).
 */
export type RegleeEcrite = { par: "opticien"; le: string } | { par: "facture"; le: string; facture: string; plateforme?: string };

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** `donnees` avec `reglee` ajouté, toutes les autres clés gardées telles quelles. */
export const donneesAvecReglee = (donnees: unknown, reglee: RegleeEcrite): Record<string, unknown> => ({ ...objet(donnees), reglee });

/** `donnees` sans `reglee` (mission relancée : elle n'est plus réglée), ou null s'il n'y avait rien à retirer. */
export function donneesSansReglee(donnees: unknown): Record<string, unknown> | null {
  const d = objet(donnees);
  if (!("reglee" in d)) return null;
  const { reglee: _retiree, ...reste } = d;
  return reste;
}

/** `donnees.reglee` compte-t-il encore (présent, et la mission n'est pas repartie depuis) ? */
const dejaReglee = (m: { donnees?: unknown; updated_at?: string | null }) => !!regleeEnregistree(objet(m.donnees).reglee, m.updated_at);

/**
 * Le dossier attendait un document pour CETTE mission (« En attente de document », `attente.mission_id`) : il revient à
 * son étape d'avant (ou à `etapeApres`) et n'attend plus rien. Sinon l'arrivée d'un document relancerait toute seule
 * la mission réglée (lib/attente.ts), et sans document le dossier finirait « Sans suite ». Limité au magasin.
 */
async function libererAttente(db: SupabaseClient, ownerId: string, dossierId: string, missionId: string, etapeApres?: (avant: string) => string) {
  const { data: d } = await db.from("dossiers").select("etape, attente").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  const attente = objet(d?.attente);
  if (!d || d.etape !== "attente_document" || attente.mission_id !== missionId) return;
  const avant = typeof attente.etape_avant === "string" && attente.etape_avant ? attente.etape_avant : "pec_a_faire";
  await db.from("dossiers").update({ etape: etapeApres ? etapeApres(avant) : avant, attente: attenteApresDocument(d.attente), updated_at: new Date().toISOString() })
    .eq("id", dossierId).eq("owner_id", ownerId).eq("etape", "attente_document");
}

/**
 * La mission est une étape du parcours du dossier (son identifiant est celui de l'étape) : l'étape est confirmée, comme
 * « Étape confirmée par l'opticien » (app/espace/dossiers/[id]/processus-actions.ts), pour que le parcours passe à
 * l'étape suivante au lieu de proposer encore celle-ci. Même découpage que la fiche ; rien si ce n'est pas une étape.
 */
async function confirmerEtape(db: SupabaseClient, ownerId: string, dossierId: string, missionId: string) {
  const [{ data: d }, { data: obs }] = await Promise.all([
    db.from("dossiers").select("champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle(),
    db.from("observations").select("id").eq("dossier_id", dossierId).eq("owner_id", ownerId).eq("agent_id", "suivi_processus"),
  ]);
  const champs = objet(d?.champs);
  const plan = (objet(objet(champs.parcours_points).processus).plan ?? objet(objet(champs.vente).processus).plan) as PlanProcessus | undefined;
  if (!plan || !Array.isArray(plan.etapes)) return;
  const confirmees = new Set(((obs ?? []) as { id: string }[]).map((o) => o.id));
  if (confirmees.has(missionId)) return;
  const etape = etapesSuivies(dossierId, plan, { pilote: entrainementAutorise(ownerId), confirmees }).find((e) => e.id === missionId);
  if (!etape) return;
  await db.from("observations").insert({ id: missionId, owner_id: ownerId, dossier_id: dossierId, auteur: "opticien", agent_id: "suivi_processus",
    texte: `Étape réglée par l’opticien : ${etape.libelle}` });
}

/** La note écrite dans la conversation du dossier. */
export const noteReglee = (titre: string) => `Vous avez indiqué avoir réglé vous-même « ${titre.trim()} ».`;

export type IssueReglee = { ok: true; titre: string } | { ok: false; message: string };

/**
 * « C'est réglé » sur une mission arrêtée de ce dossier et de ce magasin : `donnees.reglee = { par: "opticien", le }`
 * par fusion, statut inchangé (revérifié au moment d'écrire), tâches de la mission fermées (« Réglé par vous »), note
 * dans la conversation du dossier. Refuse une mission qui tourne, attend son tour ou une validation, ou est finie.
 */
export async function marquerMissionReglee(db: SupabaseClient, ownerId: string, dossierId: string, missionId: string, quand = new Date()): Promise<IssueReglee> {
  const { data: m } = await db.from("missions").select("id, titre, statut, donnees, dossier_id, updated_at")
    .eq("id", missionId).eq("owner_id", ownerId).eq("dossier_id", dossierId).maybeSingle();
  if (!m) return { ok: false, message: "Cette mission n’est pas accessible." };
  if (!(STATUTS_ARRETES as readonly string[]).includes(m.statut as string)) {
    return { ok: false, message: "Cette mission n’est pas arrêtée : rechargez la page pour voir son état." };
  }
  const titre = String(m.titre ?? "cette mission");
  if (!dejaReglee(m)) {
    const { data: faite, error } = await db.from("missions")
      .update({ donnees: donneesAvecReglee(m.donnees, { par: "opticien", le: quand.toISOString() }) })
      .eq("id", missionId).eq("owner_id", ownerId).eq("statut", m.statut as string).select("id");
    if (error || !faite?.length) return { ok: false, message: "La mission n’a pas pu être marquée réglée : rechargez la page pour voir son état." };
    await fermerTachesDeMission(db, ownerId, missionId, "Réglé par vous");
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: noteReglee(titre) });
  }
  // Rien ne la relance ensuite, et le parcours passe à l'étape suivante (sans effet si déjà fait)
  await libererAttente(db, ownerId, dossierId, missionId);
  await confirmerEtape(db, ownerId, dossierId, missionId);
  return { ok: true, titre };
}

/**
 * Après un bouton de facture de la fiche : les missions de facturation arrêtées du dossier dont une facture est
 * maintenant entièrement faite (même règle que la fiche : factureFaitePour) sont marquées réglées
 * (`donnees.reglee = { par: "facture", le, facture }`) et leurs tâches fermées. Jamais une mission en cours ou en
 * attente. Une erreur de lecture ne marque rien. Rend le nombre de missions marquées.
 */
export async function reglerMissionsFacturation(db: SupabaseClient, ownerId: string, dossierId: string, quand = new Date()): Promise<number> {
  try {
    const [{ data: missions, error: em }, { data: factures, error: ef }] = await Promise.all([
      db.from("missions").select("id, type, titre, statut, donnees, created_at, updated_at")
        .eq("owner_id", ownerId).eq("dossier_id", dossierId).in("statut", [...STATUTS_ARRETES]),
      db.from("factures").select("numero, statut, details, created_at").eq("owner_id", ownerId).eq("dossier_id", dossierId),
    ]);
    if (em || ef || !missions?.length) return 0;
    let marquees = 0;
    for (const m of missions as { id: string; type: string; titre: string; statut: string; donnees: unknown; created_at: string; updated_at?: string | null }[]) {
      if (dejaReglee(m) || !estMissionFacturation(m)) continue;
      const f = factureFaitePour(m, (factures ?? []) as FactureReelle[]);
      if (!f) continue;
      const { data: faite } = await db.from("missions")
        .update({ donnees: donneesAvecReglee(m.donnees, { par: "facture", le: quand.toISOString(), facture: f.numero }) })
        .eq("id", m.id).eq("owner_id", ownerId).eq("statut", m.statut).select("id");
      if (!faite?.length) continue;
      marquees++;
      await fermerTachesDeMission(db, ownerId, m.id, `Facture n° ${f.numero} enregistrée`);
      // La facture est faite : un dossier qui attendait un document pour cette mission passe « Facturé »
      await libererAttente(db, ownerId, dossierId, m.id, (avant) => (ETAPES_AVANT_FACTURE.includes(avant) ? "facture" : avant));
      await confirmerEtape(db, ownerId, dossierId, m.id);
    }
    return marquees;
  } catch {
    return 0;
  }
}

const texteDe = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const objetDe = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const compacte = (s: string) => s.replace(/[\s.\-/]/g, "").toLowerCase();

/**
 * La mission de facturation porte-t-elle sur cette facture ? Même lien que factureFaitePour, pour une facture donnée :
 * lien écrit (`details.mission_id`, référence Miya de la mission `donnees.numero`, ou n° de facture rendu par la mission)
 * → oui ; lien écrit vers une autre facture du dossier → non ; sinon, oui seulement si la mission a été lancée avant
 * cette facture et qu'aucune autre facture du dossier n'a été enregistrée depuis son lancement (sinon on ne sait pas
 * laquelle elle devait faire : elle n'est pas réglée). Dates absentes : seul le lien écrit compte.
 */
export function missionDeLaFacture(
  m: MissionAReglee & { id: string },
  f: FactureReelle,
  factures: readonly FactureReelle[],
): boolean {
  const numeros = [texteDe(m.numero), texteDe(objetDe(m.donnees).numero), numeroFactureDeMission(m as Parameters<typeof numeroFactureDeMission>[0]) ?? ""]
    .filter(Boolean).map(compacte);
  const ecrite = (x: FactureReelle) => {
    const d = objetDe(x.details);
    if (texteDe(d.mission_id) === m.id) return true;
    return [texteDe(x.numero), texteDe(d.numero_logiciel)].filter(Boolean).some((n) => numeros.includes(compacte(n)));
  };
  if (ecrite(f)) return true;
  const autres = factures.filter((x) => x !== f && compacte(texteDe(x.numero)) !== compacte(texteDe(f.numero)));
  if (autres.some(ecrite)) return false;
  if (!m.created_at || !f.created_at || f.created_at < m.created_at) return false;
  const lancee = m.created_at;
  return !autres.some((x) => !x.created_at || x.created_at >= lancee);
}

/** La raison écrite quand la facture est à facturer par l'opticien sur la plateforme. */
export const raisonFactureSurPlateforme = (plateforme: string) => `À facturer par vous sur ${plateforme.trim()}`;

/**
 * « Facturé sur le logiciel, pas sur la plateforme » (bouton de la fiche du dossier) : la facture existe dans le logiciel
 * et l'opticien la facturera lui-même sur le portail de la plateforme ; le travail continue dans la liste « À facturer
 * sur les plateformes ». Les missions de facturation ARRÊTÉES de ce dossier sont réglées comme « C'est réglé »
 * (`donnees.reglee = { par: "facture", le, facture, plateforme }` fusionné, statut inchangé et revérifié au moment
 * d'écrire, tâches fermées avec la raison « À facturer par vous sur <plateforme> », attente de document libérée, étape
 * du parcours confirmée). Jamais une mission en cours, en attente ou à valider ; jamais une mission déjà réglée ;
 * seulement les missions qui portent sur CETTE facture (missionDeLaFacture : une mission pour une autre facture du
 * dossier reste à faire). La règle « facture entièrement faite » (factureFaitePour) ne change pas : seul ce bouton
 * règle ainsi. Facture introuvable ou erreur de lecture : rien n'est marqué. Rend le nombre de missions réglées.
 */
export async function reglerMissionsFacturationSurPlateforme(db: SupabaseClient, ownerId: string, dossierId: string,
  f: { numero: string; plateforme: string }, quand = new Date()): Promise<number> {
  const numero = f.numero.trim(), plateforme = f.plateforme.trim();
  if (!numero || !plateforme) return 0;
  try {
    const [{ data: missions, error }, { data: factures, error: ef }] = await Promise.all([
      db.from("missions").select("id, type, titre, statut, donnees, resultat, created_at, updated_at")
        .eq("owner_id", ownerId).eq("dossier_id", dossierId).in("statut", [...STATUTS_ARRETES]),
      db.from("factures").select("numero, statut, details, created_at").eq("owner_id", ownerId).eq("dossier_id", dossierId),
    ]);
    if (error || ef || !missions?.length) return 0;
    const liste = (factures ?? []) as FactureReelle[];
    // La facture du bouton : par son numéro (référence Miya ou n° du logiciel)
    const facture = liste.find((x) => compacte(texteDe(x.numero)) === compacte(numero))
      ?? liste.find((x) => compacte(texteDe(objetDe(x.details).numero_logiciel)) === compacte(numero));
    if (!facture) return 0;
    let marquees = 0;
    for (const m of missions as (MissionAReglee & { id: string; type: string; titre: string; statut: string; donnees: unknown; updated_at?: string | null })[]) {
      if (!(STATUTS_ARRETES as readonly string[]).includes(m.statut) || dejaReglee(m) || !estMissionFacturation(m)) continue;
      if (!missionDeLaFacture(m, facture, liste)) continue;
      const { data: faite } = await db.from("missions")
        .update({ donnees: donneesAvecReglee(m.donnees, { par: "facture", le: quand.toISOString(), facture: numero, plateforme }) })
        .eq("id", m.id).eq("owner_id", ownerId).eq("statut", m.statut).select("id");
      if (!faite?.length) continue;
      marquees++;
      await fermerTachesDeMission(db, ownerId, m.id, raisonFactureSurPlateforme(plateforme));
      // La facture existe dans le logiciel : un dossier qui attendait un document pour cette mission passe « Facturé »
      await libererAttente(db, ownerId, dossierId, m.id, (avant) => (ETAPES_AVANT_FACTURE.includes(avant) ? "facture" : avant));
      await confirmerEtape(db, ownerId, dossierId, m.id);
    }
    return marquees;
  } catch {
    return 0;
  }
}

/** Une mission lue dans une liste : colonnes, et `donnees` complètes ou lues à plat. */
export type MissionDeListe = MissionAReglee & { id: string; dossier_id: string | null };

/**
 * Les missions arrêtées réglées parmi `missions`, avec la règle de la fiche du dossier (missionReglee) : l'étape et les
 * factures de leurs dossiers sont lues, dans ce magasin seulement. Sans dossier, seul « C'est réglé » compte. Rend
 * null si une lecture échoue (rien n'est alors dit réglé par erreur).
 */
export async function regleesDesMissions(db: SupabaseClient, ownerId: string, missions: readonly MissionDeListe[]): Promise<Map<string, MissionReglee> | null> {
  const arretees = missions.filter((m) => (STATUTS_ARRETES as readonly string[]).includes(m.statut));
  const dossiers = [...new Set(arretees.map((m) => m.dossier_id).filter((x): x is string => !!x))];
  const [{ data: etapes, error: ed }, { data: factures, error: ef }] = dossiers.length ? await Promise.all([
    db.from("dossiers").select("id, etape").eq("owner_id", ownerId).in("id", dossiers),
    db.from("factures").select("dossier_id, numero, statut, details, created_at").eq("owner_id", ownerId).in("dossier_id", dossiers),
  ]) : [{ data: [], error: null }, { data: [], error: null }];
  if (ed || ef) return null;
  const etapeDe = new Map(((etapes ?? []) as { id: string; etape: string }[]).map((d) => [d.id, d.etape]));
  const reglees = new Map<string, MissionReglee>();
  for (const m of arretees) {
    const r = missionReglee(m, {
      etape: (m.dossier_id && etapeDe.get(m.dossier_id)) || "",
      factures: ((factures ?? []) as (FactureReelle & { dossier_id: string | null })[]).filter((f) => !!m.dossier_id && f.dossier_id === m.dossier_id),
    });
    if (r) reglees.set(m.id, r);
  }
  return reglees;
}

/**
 * Les colonnes de `missions` dont la règle « réglée » a besoin (lectures à plat de `donnees`). Une liste qui veut écarter
 * les missions réglées (liste des dossiers, « À traiter », pastille du menu, anti-doublon) les met dans son select.
 */
export const COLONNES_REGLEE = "id, type, titre, statut, dossier_id, created_at, updated_at, numero:donnees->>numero, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, vente_point:donnees->vente->point->>id, reglee:donnees->reglee";

/**
 * `missions` sans les missions réglées (même règle que la fiche du dossier), dans le même ordre. Si une lecture échoue,
 * la liste est rendue entière : rien n'est caché par erreur, l'écran reste comme avant.
 */
export async function sansMissionsReglees<T extends MissionDeListe>(db: SupabaseClient, ownerId: string, missions: readonly T[]): Promise<T[]> {
  if (!missions.some((m) => (STATUTS_ARRETES as readonly string[]).includes(m.statut))) return [...missions];
  const reglees = await regleesDesMissions(db, ownerId, missions).catch(() => null);
  return reglees ? missions.filter((m) => !reglees.has(m.id)) : [...missions];
}

/**
 * Nettoyage de « À traiter » : les tâches d'état ouvertes des missions réglées sont fermées (statut « fait »,
 * lien.ferme_auto, lien.raison = la raison du réglage). Même règle que la fiche du dossier (missionReglee) : facture
 * entièrement faite, étape du dossier plus loin, dossier fini, ou « C'est réglé ». Jamais une tâche de l'opticien.
 * Limité au magasin ; une erreur de lecture ne ferme rien. Rend le nombre de tâches fermées.
 */
export async function fermerTachesMissionsReglees(db: SupabaseClient, ownerId: string, quand = new Date()): Promise<number> {
  try {
    const { data: lues, error } = await db.from("taches").select("id, titre, detail, type, source, lien, facture_id, created_at, dossier_id, statut")
      .eq("owner_id", ownerId).eq("statut", "a_faire").in("type", [...TYPES_MISSION]).neq("source", "opticien").limit(300);
    if (error || !lues?.length) return 0;
    const taches = lues as TacheTri[];
    const ids = [...new Set(taches.map(missionDeTache).filter((x): x is string => !!x))];
    if (!ids.length) return 0;
    const { data: missions, error: em } = await db.from("missions")
      .select(COLONNES_REGLEE)
      .eq("owner_id", ownerId).in("id", ids).in("statut", [...STATUTS_ARRETES]);
    if (em || !missions?.length) return 0;
    const trouvees = await regleesDesMissions(db, ownerId, missions as MissionDeListe[]);
    if (!trouvees) return 0;
    const reglees = new Map([...trouvees].map(([idMission, r]) => [idMission, r.raison]));
    const fermetures = fermeturesMissionsReglees(taches, reglees);
    return fermetures.length ? await appliquerFermetures(db, ownerId, taches, fermetures, quand) : 0;
  } catch {
    return 0;
  }
}
