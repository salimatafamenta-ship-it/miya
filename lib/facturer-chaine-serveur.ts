// « À facturer sur les plateformes à la chaîne » côté serveur : lectures et écritures strictement limitées au magasin
// connecté (owner_id). Les décisions sont dans lib/facturer-chaine.ts (fonctions pures, testées).
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { factureParPortailOpticien, jourParis, noteEnvoi, envoiEnregistre, plateformeAFacturer, TRANSMISSION_PORTAIL_OPTICIEN } from "./facture-logiciel";
import { champsActifs } from "./champs-dossier-lecture";
import { reglerMissionsFacturation } from "./missions-reglees";
import { documentsDesDossiers, liensSignes, LIMITE_A_FACTURER } from "./liste-facturer-plateformes-serveur";
import { lienDeTelechargement, type FactureLue } from "./liste-facturer-plateformes";
import {
  construireChaine, lendemain, regleDeLaLigne,
  type BlocChaine, type DossierChaine, type FichePortail, type PecLue, type PieceVue, type PreparationMagasin,
} from "./facturer-chaine";
import { preparationDuMagasin, statutDeRecherche, TYPE_RECHERCHE_PIECES, type RecherchePieces, lireRecherche } from "./pieces-preparation";
import { corrigerDateDepot, saisieDateDepot } from "./date-depot";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/**
 * Les fiches de La norme des plateformes et des mutuelles du catalogue commun (cartes), avec leurs étapes « Où
 * cliquer ». Plateformes d'abord (elles décident quand une mutuelle passe par elles). null si la lecture échoue.
 */
export async function chargerFichesPortail(db: SupabaseClient): Promise<FichePortail[] | null> {
  try {
    const [c, pl, mu] = await Promise.all([
      db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses, consignes"),
      db.from("plateformes_tp").select("id, nom").is("owner_id", null),
      db.from("mutuelles").select("id, nom").is("owner_id", null),
    ]);
    if (c.error || pl.error) return null;
    const nomsP = new Map(((pl.data ?? []) as { id: string; nom: string }[]).map((x) => [x.id, x.nom]));
    const nomsM = new Map(((mu.error ? [] : mu.data ?? []) as { id: string; nom: string }[]).map((x) => [x.id, x.nom]));
    const cartes = (c.data ?? []) as { plateforme_id: string | null; mutuelle_id: string | null; reponses: unknown; consignes?: unknown }[];
    const fiche = (x: (typeof cartes)[number], genre: FichePortail["genre"]): FichePortail | null => {
      const id = genre === "plateforme" ? x.plateforme_id : x.mutuelle_id;
      const nom = id ? (genre === "plateforme" ? nomsP : nomsM).get(id) : undefined;
      return id && nom ? { id: `${genre === "plateforme" ? "p" : "m"}:${id}`, genre, nom, reponses: objet(x.reponses), consignes: texte(x.consignes) || null } : null;
    };
    return [
      ...cartes.filter((x) => x.plateforme_id).map((x) => fiche(x, "plateforme")),
      ...cartes.filter((x) => x.mutuelle_id && !x.plateforme_id).map((x) => fiche(x, "mutuelle")),
    ].filter((x): x is FichePortail => !!x);
  } catch { return null; }
}

/** Une pièce avec son lien signé court (null : lien indisponible, la pièce reste nommée). */
export type PieceAvecLien = PieceVue & { lien: string | null };
export type LigneAvecLiens = Omit<BlocChaine["lignes"][number], "pieces"> & { pieces: PieceAvecLien[] };
export type BlocAvecLiens = Omit<BlocChaine, "lignes"> & { lignes: LigneAvecLiens[] };

/**
 * Ce que Miya peut faire pour préparer les pièces du magasin `ownerId` (preparationDuMagasin) : lire les documents
 * (pas pendant l'essai) et chercher dans le logiciel (robot du magasin et accès « logiciel » enregistré). Seuls le nom
 * et l'adresse des accès sont lus, jamais l'identifiant ni le mot de passe. Lecture en échec : rien (comme l'essai).
 */
export async function contextePreparation(db: SupabaseClient, ownerId: string): Promise<Omit<PreparationMagasin, "missions"> & { demo: boolean }> {
  try {
    const [m, a] = await Promise.all([
      db.from("magasins").select("robot, mode_demo, parametres").eq("owner_id", ownerId).maybeSingle(),
      db.from("acces").select("nom, url, type").eq("owner_id", ownerId).eq("type", "logiciel"),
    ]);
    if (m.error || !m.data) return { lecture: false, logiciel: null, demo: true };
    const p = preparationDuMagasin(m.data as { robot?: string | null; mode_demo?: boolean | null; parametres?: unknown }, a.error ? [] : (a.data ?? []) as { nom?: string | null; url?: string | null }[]);
    return { ...p, demo: m.data.mode_demo === true };
  } catch { return { lecture: false, logiciel: null, demo: true }; }
}

/** Une mission de recherche de pièces lue : son statut lu par statutDeRecherche, et son statut en base (`brut`). */
export type MissionRecherche = { id: string; dossier_id: string; statut: string; brut: string; creee: string; donnees: unknown };
/**
 * Les missions de recherche de pièces de ces dossiers (magasin `ownerId`). null si une lecture échoue : rien ne se
 * conclut alors (une recherche qui tourne n'est jamais notée finie ou en échec sur la foi d'une lecture ratée).
 */
export async function missionsDeRecherche(db: SupabaseClient, ownerId: string, dossierIds: readonly string[]): Promise<MissionRecherche[] | null> {
  const sortie: MissionRecherche[] = [];
  for (let i = 0; i < dossierIds.length; i += 200) {
    const { data, error } = await db.from("missions").select("id, dossier_id, statut, donnees, created_at")
      .eq("owner_id", ownerId).eq("type", TYPE_RECHERCHE_PIECES).in("dossier_id", dossierIds.slice(i, i + 200));
    if (error) return null;
    for (const m of (data ?? []) as { id: string; dossier_id: string; statut: string; donnees?: unknown; created_at?: string }[]) {
      sortie.push({ id: m.id, dossier_id: m.dossier_id, statut: statutDeRecherche(m), brut: String(m.statut ?? ""), creee: String(m.created_at ?? ""), donnees: m.donnees ?? null });
    }
  }
  return sortie;
}

/** Les documents rangés par une recherche de pièces finie (donnees.recherche_robot.rangees). */
const rangeesDeLaRecherche = (donnees: unknown): string[] => {
  const r = (donnees && typeof donnees === "object" ? (donnees as { recherche_robot?: { rangees?: unknown } }).recherche_robot : null)?.rangees;
  return Array.isArray(r) ? r.filter((x): x is string => typeof x === "string") : [];
};

/**
 * Les pièces déjà cherchées dans chaque dossier (magasin `ownerId`), toutes factures du dossier réunies, même celles
 * déjà déposées : « jamais deux recherches pour le même manque » vaut pour le dossier, pas pour une seule facture.
 * null si une lecture échoue (aucune recherche ne part alors : elle pourrait refaire celle d'une autre facture).
 */
export async function recherchesDesDossiers(db: SupabaseClient, ownerId: string, dossierIds: readonly string[]): Promise<Record<string, RecherchePieces[]> | null> {
  const sortie: Record<string, RecherchePieces[]> = {};
  for (let i = 0; i < dossierIds.length; i += 200) {
    const { data, error } = await db.from("factures").select("dossier_id, recherche:details->recherche_pieces")
      .eq("owner_id", ownerId).in("dossier_id", dossierIds.slice(i, i + 200));
    if (error) return null;
    for (const f of (data ?? []) as { dossier_id: string | null; recherche?: unknown }[]) {
      const r = f.dossier_id ? lireRecherche({ recherche_pieces: f.recherche }) : null;
      if (r && f.dossier_id) (sortie[f.dossier_id] ??= []).push(r);
    }
  }
  return sortie;
}

/**
 * La page entière du magasin `ownerId` : factures à facturer par l'opticien sur un portail, dossiers, documents,
 * prises en charge, champs de la fiche du dossier et fiches de La norme, puis les blocs (construireChaine) avec un lien
 * signé court par pièce. null si les factures ne se lisent pas ; `documentsLus: false` si les documents ne se lisent
 * pas (les pièces sont alors dites « pas dans Miya » à tort : l'écran le dit et rien n'est « Prêt »).
 */
export async function lireChaine(db: SupabaseClient, ownerId: string, aujourdhui = jourParis(new Date()), o: { liens?: boolean } = {}): Promise<{
  blocs: BlocAvecLiens[]; documentsLus: boolean; fichesLues: boolean;
  /** Ce que Miya peut faire pour les pièces, et les missions de recherche lues (pour la préparation en arrière-plan). */
  preparation: Omit<PreparationMagasin, "missions" | "recherches"> & {
    demo: boolean; missions: MissionRecherche[]; missionsLues: boolean; recherches: Readonly<Record<string, RecherchePieces[]>>;
    /** false : les recherches des autres factures des dossiers n'ont pas pu être lues (aucune nouvelle recherche). */
    recherchesLues: boolean;
  };
} | null> {
  const { data: factures, error } = await db.from("factures")
    .select("id, dossier_id, numero, statut, date_emission, montant_ttc, part_mutuelle, client_nom, details")
    .eq("owner_id", ownerId).eq("details->>transmission", TRANSMISSION_PORTAIL_OPTICIEN).eq("details->>envoi_mutuelle", "a_faire")
    .not("statut", "in", "(brouillon,annulee)")
    .order("date_emission", { ascending: true }).limit(LIMITE_A_FACTURER);
  if (error) return null;
  const lues = (factures ?? []) as FactureLue[];
  const ids = [...new Set(lues.map((f) => f.dossier_id).filter((x): x is string => !!x))];
  const dossiers: DossierChaine[] = [];
  const pecs: PecLue[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const paquet = ids.slice(i, i + 200);
    const [d, p] = await Promise.all([
      db.from("dossiers").select("id, titre, champs, type").eq("owner_id", ownerId).in("id", paquet),
      db.from("prises_en_charge").select("dossier_id, numero_pec, montant_accorde, date_validite, statut, organisme, created_at")
        .eq("owner_id", ownerId).in("dossier_id", paquet),
    ]);
    if (d.error) return null;
    dossiers.push(...((d.data ?? []) as DossierChaine[]));
    if (!p.error) pecs.push(...((p.data ?? []) as PecLue[]));
  }
  const [documents, champs, fiches, contexte, missionsLues, recherchesLues] = await Promise.all([
    ids.length ? documentsDesDossiers(db, ownerId, ids).catch(() => null) : Promise.resolve([]),
    champsActifs(db).catch(() => []),
    chargerFichesPortail(db),
    contextePreparation(db, ownerId),
    ids.length ? missionsDeRecherche(db, ownerId, ids).catch(() => null) : Promise.resolve([]),
    ids.length ? recherchesDesDossiers(db, ownerId, ids).catch(() => null) : Promise.resolve({}),
  ]);
  const missions = missionsLues ?? [];
  const recherches = recherchesLues ?? {};
  const blocs = construireChaine({
    factures: lues, dossiers, documents: documents ?? [], pecs, aujourdhui,
    champs: champs.map((c) => ({ cle: c.cle, nom: c.nom, type: c.type })), fiches: fiches ?? [],
    preparation: { lecture: contexte.lecture, logiciel: contexte.logiciel, missions: Object.fromEntries(missions.map((m) => [m.id, m.statut])),
      missionsLues: !!missionsLues, recherches, rangees: missions.flatMap((m) => rangeesDeLaRecherche(m.donnees)) },
  });
  // Sans liens (préparation en arrière-plan) : aucune demande au stockage
  const liens = o.liens === false ? new Map<string, string>()
    : await liensSignes(db, blocs.flatMap((b) => b.lignes.flatMap((l) => l.pieces.flatMap((p) => (p.document ? [p.document.chemin] : [])))));
  const avecLiens: BlocAvecLiens[] = blocs.map((b) => ({ ...b, lignes: b.lignes.map((l) => {
    // Documents illisibles : rien n'est « Prêt » sur la foi d'une lecture incomplète (incomplet : ce n'est pas à
    // l'opticien de vérifier, la page se recharge)
    const etat = documents ? l.etat : l.etat === "pret" ? "incomplet" : l.etat;
    return { ...l, etat, phrase: documents ? l.phrase : etat === l.etat ? l.phrase : "Incomplet : les documents du dossier n’ont pas pu être lus, rechargez la page",
      raisons: documents || etat === l.etat ? l.raisons : [{ texte: "Les documents du dossier n’ont pas pu être lus : rechargez la page", poids: "manque" as const }],
      verifications: documents ? l.verifications : [],
      pieces: l.pieces.map((p) => ({ ...p, lien: p.document && liens.has(p.document.chemin) ? lienDeTelechargement(liens.get(p.document.chemin)!, p.document.nom) : null })) };
  }) }));
  return { blocs: avecLiens, documentsLus: !!documents, fichesLues: !!fiches, preparation: { ...contexte, missions, missionsLues: !!missionsLues, recherches, recherchesLues: !!recherchesLues } };
}

// ---------------------------------------------------------------------------
// Écritures (appelées par des actions serveur qui ont commencé par requireUser, ou par la conversation du dossier)
// ---------------------------------------------------------------------------
export type Retour = { ok: true; message: string } | { ok: false; message: string };
/** Une marque d'annulation valable : celle que l'écran a tirée au hasard pour ce clic. */
const MARQUE = /^[a-zA-Z0-9-]{8,64}$/;
/** Au-delà, « Annuler » n'est plus accepté (l'écran le propose 10 secondes). */
const ANNULATION_MAX_MS = 10 * 60 * 1000;

/** Le délai de paiement réglé dans la fiche du portail de cette facture, ou null (le repli de 30 jours s'applique). */
export async function delaiDeLaFiche(db: SupabaseClient, details: unknown): Promise<number | null> {
  const plateforme = plateformeAFacturer({ statut: "emise", details });
  if (!plateforme) return null;
  const fiches = await chargerFichesPortail(db);
  return fiches ? regleDeLaLigne({ nom: plateforme, ficheId: texte(objet(objet(details).portail).fiche_id) || null }, null, fiches).delaiJours : null;
}

/**
 * Enregistre l'envoi d'une facture (« Envoyée à la mutuelle », ou « Facturé sur X » pour une facture à facturer par
 * l'opticien sur un portail) à la date donnée (déjà vérifiée : aujourd'hui ou avant). Sur un portail : échéance = date
 * du dépôt + délai de la fiche (30 jours si rien n'est réglé) et, si l'écran a donné une marque, de quoi annuler ce
 * clic pendant quelques secondes. Puis la note dans la conversation et les missions de facturation arrêtées réglées.
 */
export async function enregistrerEnvoiFacture(db: SupabaseClient, ownerId: string, o: {
  dossierId: string; factureId: string; date: string; attendu: "email" | "portail"; marque?: string | null;
}): Promise<Retour & { plateforme?: string }> {
  const { data: f } = await db.from("factures").select("id, numero, statut, details, echeance")
    .eq("id", o.factureId).eq("owner_id", ownerId).eq("dossier_id", o.dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  const surPortail = factureParPortailOpticien(f.details);
  if (o.attendu === "portail" && !surPortail) return { ok: false, message: "Cette facture ne se facture pas sur une plateforme : utilisez « Envoyée à la mutuelle »." };
  const plateforme = plateformeAFacturer(f as { statut: string; details?: unknown }) ?? undefined;
  const delai = surPortail ? await delaiDeLaFiche(db, f.details).catch(() => null) : null;
  const maj = envoiEnregistre(f as { statut: string; details?: unknown }, o.date, delai);
  if ("erreur" in maj) return { ok: false, message: maj.erreur };
  const marque = o.attendu === "portail" && o.marque && MARQUE.test(o.marque) ? o.marque : null;
  const details = marque ? { ...maj.details, facture_portail: { marque, le: new Date().toISOString(), echeance_avant: f.echeance ?? null, statut: f.statut } } : maj.details;
  const { data: faite } = await db.from("factures").update({ ...maj, details }).eq("id", o.factureId).eq("owner_id", ownerId)
    .eq("details->>envoi_mutuelle", "a_faire").select("id");
  if (!faite?.length) return { ok: false, message: "La facture n’a pas pu être mise à jour : rechargez la page pour voir son état." };
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: o.dossierId, auteur: "ia", agent_id: "robot",
    texte: noteEnvoi(String(f.numero), o.date, f.details) });
  // La date du dépôt (ou de l'envoi) est celle enregistrée ci-dessus sur la facture : le champ « Date de dépôt /
  // d'envoi » de la fiche la reprend (lib/date-depot.ts), rien n'est recopié dans le dossier
  // Une recherche de pièces pour cette facture encore dans la file : devenue inutile, elle ne part pas
  if (surPortail) await annulerRecherchesEnFile(db, ownerId, o.dossierId, o.factureId).catch(() => 0);
  const reglees = await reglerMissionsFacturation(db, ownerId, o.dossierId).catch(() => 0);
  // Une mission réglée par ce clic : « Annuler » ne remettrait pas tout comme avant, il n'est plus proposé
  if (marque && reglees > 0) {
    await db.from("factures").update({ details: { ...details, facture_portail: { ...objet(details.facture_portail), missions_reglees: reglees } } })
      .eq("id", o.factureId).eq("owner_id", ownerId).eq("details->facture_portail->>marque", marque);
  }
  return { ok: true, message: surPortail ? "Facturation sur la plateforme enregistrée." : "Envoi enregistré.", ...(plateforme ? { plateforme } : {}) };
}

/**
 * « Annuler » juste après « Facturé sur X » : la facture redevient « à faire », seulement si rien d'autre n'a changé
 * depuis ce clic (même marque, toujours « facturée », pas de paiement, aucune mission réglée par ce clic, quelques
 * minutes au plus). L'échéance d'avant est remise.
 */
export async function annulerEnvoiPortail(db: SupabaseClient, ownerId: string, o: { dossierId: string; factureId: string; marque: string }): Promise<Retour> {
  if (!MARQUE.test(o.marque)) return { ok: false, message: "Ce « Facturé » ne peut plus être annulé ici : ouvrez le dossier." };
  const { data: f } = await db.from("factures").select("id, numero, statut, details, montant_paye")
    .eq("id", o.factureId).eq("owner_id", ownerId).eq("dossier_id", o.dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  const d = objet(f.details);
  const clic = objet(d.facture_portail);
  const depuis = Date.now() - Date.parse(texte(clic.le));
  const inchange = d.envoi_mutuelle === "envoyee" && clic.marque === o.marque && !clic.missions_reglees
    && f.statut === clic.statut && f.statut !== "payee" && !(Number(f.montant_paye) > 0) && Number.isFinite(depuis) && depuis >= 0 && depuis <= ANNULATION_MAX_MS;
  if (!inchange) return { ok: false, message: "Ce « Facturé » ne peut plus être annulé ici : quelque chose a changé depuis. Ouvrez le dossier pour corriger." };
  const { envoyee_le: _le, facture_portail: _clic, ...reste } = d;
  const { data: faite } = await db.from("factures").update({ details: { ...reste, envoi_mutuelle: "a_faire" }, echeance: clic.echeance_avant ?? null })
    .eq("id", o.factureId).eq("owner_id", ownerId).eq("details->>envoi_mutuelle", "envoyee").eq("details->facture_portail->>marque", o.marque).select("id");
  if (!faite?.length) return { ok: false, message: "Ce « Facturé » ne peut plus être annulé ici : rechargez la page." };
  // La date de dépôt n'était que sur la facture : la fiche du dossier reprend d'elle-même celle d'une autre facture
  // partie, ou rien (une date tapée par l'opticien n'a jamais été touchée)
  const plateforme = plateformeAFacturer({ statut: f.statut as string, details: { ...reste, envoi_mutuelle: "a_faire" } }) ?? "la plateforme";
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: o.dossierId, auteur: "ia", agent_id: "robot",
    texte: `« Facturé sur ${plateforme} » annulé par l’opticien : la facture n°${f.numero} est de nouveau à facturer sur ${plateforme}.` });
  return { ok: true, message: "Annulé : la facture est de nouveau à faire." };
}

/**
 * « Facturé sur X » : les recherches de pièces de cette facture encore dans la file (pas commencées) sont annulées, avec
 * une note dans la conversation. Une recherche déjà commencée finit sa lecture (lecture seule). Rend le nombre annulé.
 */
async function annulerRecherchesEnFile(db: SupabaseClient, ownerId: string, dossierId: string, factureId: string): Promise<number> {
  const { data } = await db.from("missions").update({ statut: "annulee", updated_at: new Date().toISOString() })
    .eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("type", TYPE_RECHERCHE_PIECES).eq("statut", "en_attente")
    .eq("donnees->>facture_id", factureId).select("id");
  const n = data?.length ?? 0;
  if (n) {
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
      texte: "Facture déposée : la recherche des pièces dans le logiciel, pas encore commencée, est annulée." });
  }
  return n;
}

/**
 * La date de dépôt tapée par l'opticien dans la fiche du dossier (champ « Date de dépôt / d'envoi ») : reportée sur la
 * facture partie le plus récemment, sa date de dépôt et son échéance (corrigerDateDepot, lib/date-depot.ts), puis la
 * fiche reprend la date de la facture. Une saisie refusée (rien de déposé, facture payée, tapée avant le dépôt
 * enregistré…) quitte la fiche et le refus est écrit dans la conversation : elle n'écrase jamais plus tard le vrai
 * dépôt (fait par Miya, ou noté par l'opticien). Appelée par la page du dossier avant de lire le dossier (comme
 * confirmerFacturesEmises), et juste après l'enregistrement du champ (le message s'affiche sous la fiche). Rend le
 * message, ou null s'il n'y a rien à reporter.
 */
export async function reporterDateDepotTapee(db: SupabaseClient, ownerId: string, dossierId: string, aujourdhui = jourParis(new Date())) {
  const { data: d } = await db.from("dossiers").select("champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  const saisie = d ? saisieDateDepot(d.champs) : null;
  if (!saisie) return null;
  return corrigerDateDepot(db, ownerId, dossierId, saisie.date, { aujourdhui, tapeeLe: saisie.le, delaiDe: (details) => delaiDeLaFiche(db, details) });
}

/**
 * Un réglage de la ligne gardé dans `details` de la facture, tant qu'elle est encore à facturer par l'opticien :
 * « Le portail refuse » (motif et date ; la ligne passe « À vérifier ») ou « Reporter à demain » (la ligne descend en
 * bas jusqu'au lendemain). `null` retire le réglage.
 */
export async function reglerLigne(db: SupabaseClient, ownerId: string, o: {
  dossierId: string; factureId: string; quoi: "refus" | "report"; motif?: string | null; retirer?: boolean;
}): Promise<Retour> {
  const { data: f } = await db.from("factures").select("id, numero, statut, details")
    .eq("id", o.factureId).eq("owner_id", ownerId).eq("dossier_id", o.dossierId).maybeSingle();
  if (!f || !plateformeAFacturer(f as { statut: string; details?: unknown })) return { ok: false, message: "Cette facture n’est plus à facturer sur une plateforme : rechargez la page." };
  const d = objet(f.details);
  const aujourdhui = jourParis(new Date());
  const cle = o.quoi === "refus" ? "portail_refus" : "reporte_au";
  const { [cle]: _ancien, ...reste } = d;
  const motif = (o.motif ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (o.quoi === "refus" && !o.retirer && !motif) return { ok: false, message: "Écrivez ce que le portail répond (par exemple « accord introuvable »)." };
  const details = o.retirer ? reste : { ...reste, [cle]: o.quoi === "refus" ? { motif, le: aujourdhui } : lendemain(aujourdhui) };
  const { data: faite } = await db.from("factures").update({ details }).eq("id", o.factureId).eq("owner_id", ownerId)
    .eq("details->>envoi_mutuelle", "a_faire").select("id");
  if (!faite?.length) return { ok: false, message: "La facture n’a pas pu être mise à jour : rechargez la page pour voir son état." };
  if (o.quoi === "refus" && !o.retirer) {
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: o.dossierId, auteur: "opticien",
      texte: `Le portail refuse la facture n°${f.numero} : ${motif}` });
  }
  return { ok: true, message: o.quoi === "refus" ? (o.retirer ? "Refus retiré." : "Noté : la ligne passe « À vérifier ».") : (o.retirer ? "La ligne reprend sa place." : "Reportée à demain.") };
}
