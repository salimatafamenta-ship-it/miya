// Le passage horaire (app/api/cron/route.ts) qui lance la facturation des dossiers que Miya vient de classer « À
// facturer » après l'accord (lib/a-facturer-apres-accord-serveur.ts pose la marque champs.facturation_auto =
// { etat: "a_lancer" }). Règles et textes : lib/facturation-apres-classement.ts.
// - Le parcours publié « Facturation · Vente prête à facturer » (PARCOURS.facturer), lu une fois par passage, jamais
//   modifié. Absent, non publié ou illisible : rien n'est lancé, les dossiers gardent leur marque pour un passage suivant.
// - missionDepuisSavoir (lib/savoirs.ts), origine « planifie » : toutes les gardes de toute mission s'appliquent
//   (autorisation « Facturer le dossier », jamais la même opération deux fois, jamais deux factures, portails où
//   l'opticien facture lui-même), avec les choix de la vente quand ils sont plus prudents que le magasin (statut « à
//   valider », consignes pour l'envoi et la télétransmission, donnees.vente.autorisations lues par le robot) et la
//   consigne de vérifier d'abord qu'aucune facture n'existe dans le logiciel. L'accès est celui du magasin (son
//   logiciel), jamais celui de la créatrice.
// - « Jamais Miya » (ou « Je m'en occupe » pour cette vente) : aucune mission, aucune tâche, aucun message ; la marque
//   le garde, le dossier reste simplement « À facturer ».
// - Une seule fois par dossier : la marque passe à « faite » (avec l'identifiant de la future mission) AVANT l'appel,
//   seulement si le dossier n'a pas bougé depuis la lecture. Elle n'est jamais remise à « a_lancer ».
// - Chaque lecture et écriture est limitée au magasin du dossier (owner_id). Une lecture en échec : rien n'est conclu,
//   le dossier attend le passage suivant.
// - Borné : au plus LANCEMENTS_PAR_PASSAGE lancements et BUDGET_MS de travail par passage ; le reste est reporté au
//   passage suivant (la marque reste « a_lancer »), compté dans le bilan et écrit dans le journal du serveur.
import "server-only";
import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { CORRECTION_ETAPE, type CorrectionLue } from "./a-facturer-apres-accord";
import { venteDuDossier } from "./contexte-dossier";
import { PARCOURS } from "./departs";
import { colonneAbsente } from "./documents-rangement";
import {
  CLE_FACTURATION_AUTO, CONSIGNE_LANCEMENT_AUTO, bilanVide, champsAvecFacturationFaite, decisionLancement, decisionsFacturation, marqueFaite,
  noteFacturationLancee, noteFactureDejaFaite, venteAvecAutorisations,
  type BilanFacturation, type DocumentDuDossierLu, type MarqueFaite, type MissionDuDossierLue,
} from "./facturation-apres-classement";
import { chercherAcces } from "./missions";
import { missionDepuisSavoir } from "./savoirs";
import { messageAccesManquant } from "./versions-action";

/** Lancements (appels de missionDepuisSavoir) au plus par passage, et temps de travail au plus (millisecondes). */
export const LANCEMENTS_PAR_PASSAGE = 10;
export const BUDGET_MS = 60_000;
/** Dossiers en attente lus au plus par passage (les suivants le sont aux passages d'après). */
const ATTENTE_LUE = 1000;
/** Lignes lues au plus pour un dossier (factures, missions, corrections, documents) : au-delà, la lecture est dite incomplète. */
const LIGNES_DOSSIER = 1000;

type Ligne = Record<string, unknown>;
type Savoir = { id: string; titre: string; procedure: string; site: string | null };
type Magasin = { autonomie: string | null; parametres: Record<string, unknown> | null };
type Issue = "lancee" | "a_valider" | "jamais" | "sans" | "reporte";
/** L'issue d'un dossier, et si missionDepuisSavoir a été appelée (ce qui compte dans la limite du passage). */
type Traite = { issue: Issue; appel: boolean };

const objet = (v: unknown): Ligne => (v && typeof v === "object" && !Array.isArray(v) ? v as Ligne : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Une note de Miya dans la conversation du dossier (erreur d'écriture : ignorée, rien d'autre ne dépend d'elle). */
async function noter(db: SupabaseClient, ownerId: string, dossierId: string, note: string) {
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: note })
    .then(() => null, () => null);
}

/**
 * Écrit la marque « faite » si le dossier n'a pas bougé depuis sa lecture (même étape, même mise à jour). `toucher` :
 * la mise à jour du dossier avance (le lancement) ; sinon elle reste (une marque sans lancement ne remonte pas le dossier).
 */
async function ecrireMarque(db: SupabaseClient, ownerId: string, dossierId: string, lu: Ligne, marque: MarqueFaite, maintenant: Date, toucher: boolean) {
  let q = db.from("dossiers").update({
    champs: champsAvecFacturationFaite(lu.champs, marque), ...(toucher ? { updated_at: maintenant.toISOString() } : {}),
  }).eq("id", dossierId).eq("owner_id", ownerId).eq("updated_at", texte(lu.updated_at));
  q = lu.etape == null ? q.is("etape", null) : q.eq("etape", texte(lu.etape));
  const { data, error } = await q.select("id");
  return !error && Array.isArray(data) && data.length > 0;
}

/** Après le lancement : la marque complétée (mission déjà en cours, mission non créée), relue avant d'écrire ; une fois. */
async function completerMarque(db: SupabaseClient, ownerId: string, dossierId: string, ajout: Partial<MarqueFaite>, maintenant: Date) {
  const { data: lu, error } = await db.from("dossiers").select("etape, champs, updated_at").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (error || !lu) return;
  const avant = objet(objet((lu as Ligne).champs)[CLE_FACTURATION_AUTO]);
  if (texte(avant.etat) !== "faite") return;
  await ecrireMarque(db, ownerId, dossierId, lu as Ligne, { ...(avant as MarqueFaite), ...ajout }, maintenant, false);
}

/** Les documents du dossier, avec leur genre ; sans lui avant la migration du 23/12 (colonne absente). */
async function lireDocuments(db: SupabaseClient, ownerId: string, dossierId: string): Promise<{ data: unknown; error: unknown }> {
  const lire = (colonnes: string) => db.from("documents").select(colonnes).eq("owner_id", ownerId).eq("dossier_id", dossierId).limit(LIGNES_DOSSIER);
  const avec = await lire("id, owner_id, nom, type, genre");
  return avec.error && colonneAbsente(avec.error) ? await lire("id, owner_id, nom, type") : avec;
}

/** Les lignes lues pour un dossier, seulement de ce magasin ; null si la lecture échoue ou n'est pas complète. */
function completes<T>(r: { data: unknown; error: unknown }, ownerId: string): T[] | null {
  if (r.error || !Array.isArray(r.data) || r.data.length >= LIGNES_DOSSIER) return null;
  return (r.data as Ligne[]).filter((l) => l.owner_id === ownerId) as T[];
}

/** Un dossier en attente : décision, marque, lancement et note. */
async function traiter(db: SupabaseClient, ownerId: string, dossierId: string, sf: Savoir, magasin: Magasin, maintenant: Date): Promise<Traite> {
  const { data: d, error } = await db.from("dossiers").select("etape, champs, updated_at, supprime_le").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (error || !d) return { issue: "reporte", appel: false };
  const lu = d as Ligne;
  // Toutes les factures et toutes les missions du dossier, quel que soit leur statut ; les corrections d'étape faites à la
  // main ; les documents du dossier (un document « Facture » dit que la facture est faite)
  const [rf, rm, rc, rd] = await Promise.all([
    db.from("factures").select("id, owner_id, statut").eq("owner_id", ownerId).eq("dossier_id", dossierId).limit(LIGNES_DOSSIER),
    db.from("missions").select("id, owner_id, type, titre, statut, donnees").eq("owner_id", ownerId).eq("dossier_id", dossierId).limit(LIGNES_DOSSIER),
    db.from("observations").select("id, owner_id, texte, created_at").eq("owner_id", ownerId).eq("dossier_id", dossierId)
      .eq("auteur", "opticien").eq("genre", "correction").like("texte", `${CORRECTION_ETAPE}%`).limit(LIGNES_DOSSIER),
    lireDocuments(db, ownerId, dossierId),
  ]);
  const factures = completes<Ligne>(rf, ownerId), missions = completes<MissionDuDossierLue>(rm, ownerId), corrections = completes<CorrectionLue>(rc, ownerId);
  const documents = completes<DocumentDuDossierLu>(rd, ownerId);
  if (!factures || !missions || !corrections || !documents) return { issue: "reporte", appel: false };
  const decision = decisionLancement({ etape: texte(lu.etape), champs: lu.champs, supprime_le: lu.supprime_le as string | null, factures, missions, corrections, documents }, maintenant);
  if (!decision.lancer) {
    if (decision.finale && decision.raison !== "deja") {
      const ecrite = await ecrireMarque(db, ownerId, dossierId, lu, marqueFaite(lu.champs, maintenant, { raison: decision.raison }), maintenant, false);
      // Une facture devinée d'après la vente ou un document : dit une fois, l'opticienne vérifie et lance elle-même
      const note = ecrite ? noteFactureDejaFaite(decision.preuve, sf.titre) : null;
      if (note) await noter(db, ownerId, dossierId, note);
    }
    return { issue: "sans", appel: false };
  }

  // « Facturer le dossier » pour CE dossier : le magasin, rendu plus prudent par les choix de la vente (comme une vente
  // lancée depuis « À facturer ») ; la même décision que la garde de missionDepuisSavoir, qui reçoit ces choix
  const decisions = decisionsFacturation(lu.champs, magasin.parametres, magasin.autonomie);
  const autorisation = decisions.principale;
  // « Jamais Miya », ou « Je m'en occupe » pour cette vente : ni mission, ni tâche, ni message ; une seule fois
  if (autorisation === "jamais") {
    const raison = decisions.magasin === "jamais" ? "jamais" : "vente";
    if (!(await ecrireMarque(db, ownerId, dossierId, lu, marqueFaite(lu.champs, maintenant, { autorisation, raison }), maintenant, false))) {
      return { issue: "reporte", appel: false };
    }
    return { issue: "jamais", appel: false };
  }
  const choix = await chercherAcces(db, ownerId, { site: sf.site }, magasin.parametres);
  if (!choix.acces) {
    if (await ecrireMarque(db, ownerId, dossierId, lu, marqueFaite(lu.champs, maintenant, { autorisation, raison: "acces" }), maintenant, false)) {
      await noter(db, ownerId, dossierId, messageAccesManquant(sf.titre, sf.site, choix.motif));
    }
    return { issue: "sans", appel: false };
  }

  // La marque d'abord (une seule fois par dossier, même si la suite échoue), avec l'identifiant de la mission à créer
  const missionId = randomUUID();
  const marque = marqueFaite(lu.champs, maintenant, { autorisation, mission_id: missionId });
  // Le dossier a bougé entre la lecture et la marque (l'opticienne vient d'enregistrer) : il sera revu au prochain passage
  if (!(await ecrireMarque(db, ownerId, dossierId, lu, marque, maintenant, true))) return { issue: "reporte", appel: false };

  let id: string | null = null;
  try {
    // Les choix de la vente plus prudents que le magasin : imposés à la garde, et emportés dans donnees.vente (le robot
    // les applique avant chaque geste) ; sinon la mission emporte la vente du dossier, comme toute mission du dossier
    const vente = venteAvecAutorisations(venteDuDossier(lu.champs), decisions) ?? undefined;
    id = await missionDepuisSavoir(db, ownerId, { id: sf.id, titre: sf.titre, procedure: sf.procedure, acces_id: choix.acces.id },
      "planifie", dossierId, "", [], vente, { id: missionId, complement: CONSIGNE_LANCEMENT_AUTO, decisionsVente: decisions.plusPrudentes });
  } catch {
    id = null;
  }
  if (id && id !== missionId) {
    // Une mission de la même opération était déjà en cours : missionDepuisSavoir l'a dit dans la conversation
    await completerMarque(db, ownerId, dossierId, { mission_id: id, raison: "deja_en_cours" }, maintenant);
    return { issue: "sans", appel: true };
  }
  const { data: creee } = id
    ? await db.from("missions").select("statut, donnees").eq("id", id).eq("owner_id", ownerId).maybeSingle()
    : { data: null };
  if (!creee) {
    // Refusée par une garde (double facture, accès…) : elle a écrit son message ; rien de plus
    await completerMarque(db, ownerId, dossierId, { mission_id: undefined, raison: "non_creee" }, maintenant);
    return { issue: "sans", appel: true };
  }
  const m = creee as Ligne;
  const note = noteFacturationLancee({
    titre: sf.titre, statut: texte(m.statut), parametres: magasin.parametres, pourquoi: decisions.pourquoi,
    portail: texte(objet(objet(m.donnees).facturation_portail).plateforme) || null,
  });
  if (note) await noter(db, ownerId, dossierId, note);
  return { issue: texte(m.statut) === "a_valider" ? "a_valider" : "lancee", appel: true };
}

/**
 * Un passage : lit les dossiers dont la facturation est à lancer (les plus anciens d'abord), le parcours de facturation
 * publié, puis traite chaque dossier dans la limite du passage. `o` : limites (essais).
 */
export async function lancerFacturationsApresClassement(db: SupabaseClient, maintenant: Date = new Date(),
  o: { max?: number; budgetMs?: number; horloge?: () => number } = {}): Promise<BilanFacturation> {
  const bilan = bilanVide();
  const max = o.max ?? LANCEMENTS_PAR_PASSAGE, budget = o.budgetMs ?? BUDGET_MS, horloge = o.horloge ?? Date.now;
  const debut = horloge();
  const { data: lus, error } = await db.from("dossiers").select("id, owner_id, marque:champs->facturation_auto")
    .eq("champs->facturation_auto->>etat", "a_lancer").order("id").range(0, ATTENTE_LUE - 1);
  if (error || !Array.isArray(lus)) return bilan;
  const attente = (lus as Ligne[])
    .filter((l) => texte(l.id) && texte(l.owner_id))
    .sort((a, b) => texte(objet(a.marque).classe_le).localeCompare(texte(objet(b.marque).classe_le)));
  bilan.en_attente = attente.length;
  if (!attente.length) return bilan;

  const { data: sf, error: es } = await db.from("savoir_faire").select("id, titre, procedure, site, publie").eq("id", PARCOURS.facturer).maybeSingle();
  if (es || !sf || (sf as Ligne).publie !== true) {
    bilan.parcours = es ? "illisible" : "absent";
    bilan.reportees = attente.length;
    console.info(`Facturation après classement : parcours ${bilan.parcours}, ${attente.length} dossier(s) gardé(s) pour un passage suivant.`);
    return bilan;
  }
  bilan.parcours = "publie";
  const savoir: Savoir = {
    id: texte((sf as Ligne).id), titre: texte((sf as Ligne).titre), procedure: texte((sf as Ligne).procedure), site: texte((sf as Ligne).site) || null,
  };

  const magasins = new Map<string, Magasin | null>();
  const magasinDe = async (ownerId: string) => {
    if (!magasins.has(ownerId)) {
      const { data, error: em } = await db.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle();
      magasins.set(ownerId, em || !data ? null : { autonomie: ((data as Ligne).autonomie as string | null) ?? null, parametres: objet((data as Ligne).parametres) });
    }
    return magasins.get(ownerId) ?? null;
  };

  const reportes: string[] = [];
  let appels = 0;
  for (const l of attente) {
    const dossierId = texte(l.id), ownerId = texte(l.owner_id);
    if (appels >= max || horloge() - debut > budget) { reportes.push(dossierId); continue; }
    const magasin = await magasinDe(ownerId);
    if (!magasin) { reportes.push(dossierId); continue; }
    const { issue, appel } = await traiter(db, ownerId, dossierId, savoir, magasin, maintenant).catch((): Traite => ({ issue: "reporte", appel: false }));
    if (appel) appels++;
    if (issue === "lancee") bilan.lancees++;
    else if (issue === "a_valider") bilan.a_valider++;
    else if (issue === "jamais") bilan.jamais++;
    else if (issue === "sans") bilan.sans_lancement++;
    else reportes.push(dossierId);
  }
  bilan.reportees = reportes.length;
  if (reportes.length) console.info(`Facturation après classement : ${reportes.length} dossier(s) reporté(s) au passage suivant : ${reportes.join(", ")}`);
  return bilan;
}
