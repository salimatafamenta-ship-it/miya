// Le côté base des factures que Miya doit envoyer elle-même (lib/envoi-par-miya.ts, règle du 23/12) :
// - l'état de chaque facture laissée à Miya, lu pour la fiche du dossier et la page Factures ;
// - les tâches qui vont avec, sans doublon : « Ajouter l'accès X dans Sites & accès » (fermée quand l'accès existe),
//   « Vérifier sur X que la facture n° … est bien déposée » (fermée quand la facture est notée déposée ou pas déposée) ;
// - « Relancer l'envoi » : la mission de facturation arrêtée repart par le même chemin que « Reprendre »
//   (relancerMission, app/espace/actions.ts), avec la consigne de ne pas refaire la facture ; sans mission arrêtée,
//   une nouvelle mission de facturation part avec la consigne d'envoi seul (lib/double-facture.ts) ;
// - la relance automatique du passage horaire : une seule fois par facture, seulement après une panne passagère ;
// - la vérification de l'opticien : « C'est déposé » (envoi noté à la date donnée, le suivi du paiement démarre) ou
//   « Pas déposée » (la facture redevient à envoyer par Miya ; rien n'est redéposé d'office).
// Chaque lecture et chaque écriture restent limitées au magasin (owner_id), y compris avec la clé serveur. Des accès du
// magasin, seuls l'existence, le nom, le type et l'adresse sont lus (jamais un identifiant).
// Testé dans tests/envoi-par-miya-serveur.test.ts.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cartesCompletes, chargerDefautsPlateformes, chargerFacturationPortail } from "./cartes-plateformes";
import { chargerFichesCatalogue } from "./classement-portail-passage";
import { organismeDuDossier, STATUTS_A_DEPOSER, type FactureAClasser } from "./classement-portail";
import { nomsDuDossier, type PecMission } from "./contexte-dossier";
import { regleFacturationPortail, donneesAvecReglePortail, instructionsAvecFacturationPortail } from "./facturation-portail";
import { decisionPour } from "./autorisations";
import { marquerNonUtilises, messageAccesManquant, reponsesDesFiches, type AccesConnu } from "./versions-action";
import { avecReglagesDeBase, type Connaissances } from "./connaissances-serveur";
import { creerTache, fermerTachesDeMission } from "./taches-ecriture";
import { titreNormalise } from "./taches-priorite";
import { estUneReprise, instructionsDeReprise } from "./reprise-mission";
import { donneesSansReglee } from "./missions-reglees";
import { donneesSansMarquePause, resultatSansMarquePause } from "./mission-pause";
import { piecesALaReprise } from "./pieces-reprise";
import { PARCOURS } from "./departs";
import {
  accesPourPortail, donneesAvecRelance, etatEnvoi, factureLaisseeAMiya, instructionsAvecDepot, MISSION_A_RELANCER, noteRelanceAuto,
  notePasDeposee, noteRelanceOpticien, phraseDepot, relanceAutomatique, titreAccesManquant, titreVerification, traceEnvoi,
  type EtatEnvoi, type MissionEnvoi,
} from "./envoi-par-miya";

type Db = SupabaseClient;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Les colonnes lues d'une facture. */
const COLONNES_FACTURE = "id, owner_id, dossier_id, numero, statut, date_emission, echeance, part_mutuelle, details";
/**
 * Les colonnes lues d'une mission : celles du classement (lib/classement-portail-passage.ts), plus son compte rendu
 * d'arrêt, la trace d'une relance de l'envoi, « Envoyer » déjà cliqué, la reprise à vérifier et les gestes faits.
 */
const COLONNES_MISSION = "id, owner_id, dossier_id, statut, type, titre, created_at, updated_at, sans_envoi:donnees->sans_envoi, "
  + "vente_mode:donnees->vente->>mode, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, "
  + "vente_point:donnees->vente->point->>id, regle_portail:donnees->facturation_portail, etat_envoi:resultat->>etat_envoi, "
  + "reglee:donnees->reglee, erreur:resultat->>erreur, raison:resultat->>raison, resume:resultat->>resume, motif:resultat->>motif, "
  + "relance_envoi:donnees->relance_envoi, envoi_accorde:donnees->envoi_accorde, reprise:donnees->reprise, gestes_faits:donnees->gestes_faits";
/** Au plus ce nombre de factures est suivi par magasin et par passage. */
export const LIMITE_SUIVI = 300;

/** Ce que l'écran montre d'une facture laissée à Miya ; `acces` : l'accès au portail lu (accesPourPortail). */
export type EtatAffiche = EtatEnvoi & { factureId: string; dossierId: string; numero: string; acces: boolean | null };
/**
 * Les états lus : une entrée par facture décidée (null : pas d'état, l'affichage d'avant reste). Une facture absente
 * n'a pas pu être lue (rien n'est affirmé : ni tâche fermée, ni relance).
 */
export type EtatsLus = Map<string, EtatAffiche | null>;

type PecLue = PecMission & { dossier_id?: string | null; created_at?: string | null };

/**
 * Les états des factures (toutes d'un même magasin), lus une fois. Une lecture impossible ne dit rien (map vide) :
 * l'affichage d'avant reste. Une facture qui n'est pas laissée à Miya a l'état null.
 */
export async function lireEtatsEnvoi(db: Db, ownerId: string, factures: readonly FactureAClasser[]): Promise<EtatsLus> {
  const sortie: EtatsLus = new Map();
  for (const f of factures) if (f.owner_id === ownerId && !factureLaisseeAMiya(f)) sortie.set(f.id, null);
  const siennes = factures.filter((f) => f.owner_id === ownerId && factureLaisseeAMiya(f));
  if (!siennes.length) return sortie;
  try {
    const ids = [...new Set(siennes.map((f) => f.dossier_id as string))];
    const [d, p, m, mag, ac, cartes, fiches, defauts] = await Promise.all([
      db.from("dossiers").select("id, owner_id, champs").eq("owner_id", ownerId).in("id", ids),
      db.from("prises_en_charge").select("dossier_id, organisme, plateforme, numero_pec, statut, created_at").eq("owner_id", ownerId).in("dossier_id", ids),
      db.from("missions").select(COLONNES_MISSION).eq("owner_id", ownerId).in("dossier_id", ids).order("updated_at", { ascending: false }).limit(1000),
      db.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle(),
      // L'existence des accès du magasin seulement : nom, type, adresse (jamais un identifiant)
      db.from("acces").select("id, nom, type, url").eq("owner_id", ownerId),
      chargerFacturationPortail(db), chargerFichesCatalogue(db), chargerDefautsPlateformes(db).catch(() => ({} as Record<string, string>)),
    ]);
    // Sans le dossier, les missions ou les règles de portail, rien n'est affirmé
    if (d.error || p.error || m.error || mag.error || !cartes || !fiches) return sortie;
    const dossiers = new Map(((d.data ?? []) as { id: string; owner_id: string; champs?: unknown }[]).filter((x) => x.owner_id === ownerId).map((x) => [x.id, x]));
    const pecs = (p.data ?? []) as PecLue[];
    const missions = ((m.data ?? []) as unknown as MissionEnvoi[]).filter((x) => !x.owner_id || x.owner_id === ownerId);
    const parametres = (mag.data?.parametres as Record<string, unknown> | null) ?? null;
    const envoiParOpticien = !!mag.data && decisionPour("auto.envoi_facture", parametres, mag.data.autonomie as string | null) === "jamais";
    const reponses = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, defauts));
    const liste = ac.error ? null : marquerNonUtilises((ac.data ?? []) as AccesConnu[], reponses);
    for (const f of siennes) {
      const dossier = dossiers.get(f.dossier_id as string);
      if (!dossier) continue;
      const pec = pecs.filter((x) => x.dossier_id === f.dossier_id).sort((a, b) => texte(b.created_at).localeCompare(texte(a.created_at)))[0] ?? null;
      const noms = nomsDuDossier(dossier.champs, pec);
      const organisme = organismeDuDossier(noms, fiches);
      // Fiches incomplètes : une règle peut manquer, rien n'est affirmé pour cette facture
      const regle = regleFacturationPortail(noms, cartes);
      if (!regle && !cartesCompletes(cartes)) continue;
      const acces = accesPourPortail(liste, organisme, reponses);
      const etat = etatEnvoi(f, { missions: missions.filter((x) => x.dossier_id === f.dossier_id), organisme, regle, envoiParOpticien, acces });
      sortie.set(f.id, etat ? { ...etat, factureId: f.id, dossierId: f.dossier_id as string, numero: f.numero, acces } : null);
    }
  } catch { /* lecture impossible : rien n'est affirmé */ }
  return sortie;
}

/** Les factures « envoi à faire » d'un magasin (éventuellement d'un dossier), les plus récentes d'abord. */
async function facturesAEnvoyer(db: Db, ownerId: string, dossierId?: string | null): Promise<FactureAClasser[] | null> {
  let q = db.from("factures").select(COLONNES_FACTURE).eq("owner_id", ownerId).eq("details->>envoi_mutuelle", "a_faire")
    .in("statut", STATUTS_A_DEPOSER).not("dossier_id", "is", null);
  if (dossierId) q = q.eq("dossier_id", dossierId);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(LIMITE_SUIVI);
  if (error || !Array.isArray(data)) return null;
  return (data as FactureAClasser[]).filter((f) => f.owner_id === ownerId);
}

// ---------------------------------------------------------------- Tâches

/** Les deux tâches de ce suivi, reconnues par `lien.envoi_miya`. */
type GenreTache = "acces" | "verification";
type TacheLue = { id: string; titre: string; type: string; source: string; lien?: unknown; facture_id?: string | null; dossier_id?: string | null; statut?: string | null; detail?: string | null; created_at?: string | null };

const pageDossier = (dossierId: string) => `/espace/dossiers/${dossierId}?onglet=facturation`;

/** La tâche que l'état demande (une au plus par facture), ou null. */
function tacheDeLEtat(e: EtatAffiche): { genre: GenreTache; titre: string; detail: string; page: string } | null {
  if (e.cas === "acces_manquant" && e.portail) {
    return { genre: "acces", titre: titreAccesManquant(e.portail), page: "/espace/acces",
      detail: `Miya doit envoyer la facture n° ${e.numero} sur ${e.portail}, mais votre magasin n'a pas encore d'accès à ce site. `
        + "Ajoutez-le dans « Sites & accès » : Miya enverra ensuite la facture elle-même." };
  }
  if (e.cas === "a_verifier") {
    return { genre: "verification", titre: titreVerification(e.numero, e.portail), page: pageDossier(e.dossierId),
      detail: `Miya dit avoir déposé la facture n° ${e.numero}${e.portail ? ` sur ${e.portail}` : ""}, sans preuve. Vérifiez sur le portail, `
        + "puis dans le dossier cliquez sur « C'est déposé » ou « Pas déposée ». Miya ne la redépose jamais d'elle-même." };
  }
  return null;
}

/**
 * Crée les tâches demandées par les états (sans doublon) et ferme celles de ce suivi qui n'ont plus lieu d'être
 * (accès ajouté, facture déposée ou vérifiée). `factureIds` : les factures suivies (les autres tâches ne sont pas
 * touchées). Rend le nombre de tâches créées et fermées.
 */
async function suivreTaches(db: Db, ownerId: string, etats: EtatsLus, factureIds: readonly string[], quand: Date): Promise<{ creees: number; fermees: number }> {
  const bilan = { creees: 0, fermees: 0 };
  // Seulement les factures décidées (lues) : une facture illisible garde ses tâches
  const decidees = factureIds.filter((id) => etats.has(id));
  if (!decidees.length) return bilan;
  const voulues = new Map<string, NonNullable<ReturnType<typeof tacheDeLEtat>> & { e: EtatAffiche }>();
  for (const e of etats.values()) {
    const t = e ? tacheDeLEtat(e) : null;
    if (e && t) voulues.set(e.factureId, { ...t, e });
  }
  // Les tâches ouvertes de ce suivi pour ces factures
  const { data, error } = await db.from("taches").select("id, titre, type, source, lien, facture_id, dossier_id, statut, detail, created_at")
    .eq("owner_id", ownerId).eq("statut", "a_faire").in("facture_id", decidees).limit(500);
  if (error) return bilan;
  const ouvertes = ((data ?? []) as TacheLue[]).filter((t) => t.source !== "opticien" && ["acces", "verification"].includes(texte(objet(t.lien).envoi_miya)));
  const aFermer = ouvertes.filter((t) => {
    const v = voulues.get(t.facture_id ?? "");
    return !v || v.genre !== objet(t.lien).envoi_miya || titreNormalise(v.titre) !== titreNormalise(t.titre);
  });
  if (aFermer.length) {
    const instant = quand.toISOString();
    for (const t of aFermer) {
      const raison = objet(t.lien).envoi_miya === "acces" ? "L'accès au site est dans « Sites & accès », ou la facture n'est plus à envoyer par Miya."
        : "La facture a été vérifiée, ou n'est plus à envoyer par Miya.";
      const { data: faite } = await db.from("taches").update({ statut: "fait", lien: { ...objet(t.lien), ferme_auto: true, raison, ferme_le: instant } })
        .eq("id", t.id).eq("owner_id", ownerId).eq("statut", "a_faire").neq("source", "opticien").select("id");
      if (faite?.length) bilan.fermees++;
    }
  }
  for (const [factureId, v] of voulues) {
    if (ouvertes.some((t) => t.facture_id === factureId && objet(t.lien).envoi_miya === v.genre && titreNormalise(t.titre) === titreNormalise(v.titre))) continue;
    const r = await creerTache(db, ownerId, {
      titre: v.titre, type: "autre", source: "agent", dossier_id: v.e.dossierId, facture_id: factureId, detail: v.detail,
      lien: { envoi_miya: v.genre, facture_id: factureId, page: v.page },
    }, { garder: true }).catch(() => ({ id: null, existante: true }));
    if (r.id && !r.existante) bilan.creees++;
  }
  return bilan;
}

/** Écrit la note dans la conversation du dossier, sauf si la même y est déjà. */
async function noterUneFois(db: Db, ownerId: string, dossierId: string, note: string): Promise<void> {
  const { data: deja, error } = await db.from("observations").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId).eq("texte", note).limit(1);
  if (!error && Array.isArray(deja) && deja.length) return;
  await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: note });
}

// ---------------------------------------------------------------- Relance d'une mission arrêtée

/**
 * La mission de facturation arrêtée (échec, ou arrêtée par l'opticien) repart, par le même chemin que « Reprendre »
 * (relancerMission) : sites, pièces et règle du portail relus, reprise prudente, plus de « réglée » ni de marque de
 * pause, tâches de la mission fermées ; avec en tête la consigne « la facture n° … existe déjà, il reste à la déposer
 * sur X » et la trace de la relance. Écriture conditionnelle (statut lu, magasin) : deux relances n'en font qu'une.
 * Rend vrai si la mission est repartie.
 */
export async function relancerMissionEnvoi(db: Db, ownerId: string, missionId: string, o: {
  numero: string; portail: string | null; factureId: string; par: "opticien" | "miya"; quand?: Date;
}): Promise<boolean> {
  const quand = o.quand ?? new Date();
  const { data: m } = await db.from("missions")
    .select("id, owner_id, statut, instructions, journal, donnees, resultat, dossier_id, titre, type, acces_id, autres_acces_ids, document_ids")
    .eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (!m || m.owner_id !== ownerId || !MISSION_A_RELANCER.includes(m.statut as string)) return false;
  // Les mêmes relectures que relancerMission (import tardif : ces modules lisent le catalogue et les sites)
  const { autresALaReprise, facturationPortailALaRelance, instructionsSitesALaReprise } = await import("./savoirs");
  const autresAvant = ((m.autres_acces_ids ?? []) as string[]);
  const autres = await autresALaReprise(db, ownerId, { type: m.type as string, titre: m.titre as string, donnees: m.donnees,
    dossier_id: (m.dossier_id as string | null) ?? null, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant });
  const pieces = await piecesALaReprise(db, ownerId, m);
  const regle = await facturationPortailALaRelance(db, ownerId, m);
  const lues = estUneReprise(m) ? instructionsDeReprise(m.instructions as string | null) : (m.instructions as string | null);
  const avecSites = await instructionsSitesALaReprise(db, ownerId, m, lues);
  const avecPortail = regle ? instructionsAvecFacturationPortail(avecSites, regle.regle) : avecSites;
  const instructions = instructionsAvecDepot(avecPortail, o.numero, o.portail);
  const donneesLues = objet(m.donnees);
  const avecRegle = (regle ? donneesAvecReglePortail(donneesLues, regle.regle) : null) ?? donneesLues;
  const sansReglee = donneesSansReglee(avecRegle) ?? avecRegle;
  const donnees = donneesAvecRelance(donneesSansMarquePause(sansReglee), { le: quand.toISOString(), par: o.par, facture: o.factureId, portail: o.portail });
  const resultat = resultatSansMarquePause(m.resultat);
  const { data: relancee } = await db.from("missions").update({
    statut: "en_attente", tentatives: 0, updated_at: quand.toISOString(), instructions, donnees,
    ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
    ...(pieces ? { document_ids: pieces } : {}),
    ...(resultat !== m.resultat ? { resultat } : {}),
  }).eq("id", missionId).eq("owner_id", ownerId).eq("statut", m.statut).in("statut", MISSION_A_RELANCER).select("id");
  if (!relancee?.length) return false;
  await db.from("commandes_mission").update({ traite: true }).eq("mission_id", missionId).eq("type", "pause").eq("traite", false);
  await fermerTachesDeMission(db, ownerId, missionId, "La mission a été relancée.");
  return true;
}

// ---------------------------------------------------------------- « Relancer l'envoi » (opticien)

export type Retour = { ok: boolean; message: string; missionId?: string | null; dossierId?: string | null };

/** L'état du moment d'une facture du magasin (relu). null : facture introuvable ; état undefined : illisible. */
export async function etatDeLaFacture(db: Db, ownerId: string, factureId: string): Promise<{ f: FactureAClasser; etat: EtatAffiche | null | undefined } | null> {
  const { data } = await db.from("factures").select(COLONNES_FACTURE).eq("id", factureId).eq("owner_id", ownerId).maybeSingle();
  const f = data as FactureAClasser | null;
  if (!f || f.owner_id !== ownerId) return null;
  const etats = await lireEtatsEnvoi(db, ownerId, [f]);
  return { f, etat: etats.get(f.id) };
}

/**
 * « Relancer l'envoi » : seulement pour une facture « À envoyer par Miya ». Une mission déjà en route : rien n'est
 * lancé (« Miya s'en occupe »). Sa mission arrêtée repart (relancerMissionEnvoi) ; sans mission arrêtée, une nouvelle
 * mission de facturation part avec la consigne d'envoi seul (missionDepuisSavoir : jamais deux missions, jamais une
 * nouvelle facture). Lancée par le magasin connecté (`ownerId`).
 */
export async function relancerEnvoiFacture(db: Db, ownerId: string, factureId: string, quand = new Date()): Promise<Retour> {
  const lu = await etatDeLaFacture(db, ownerId, factureId);
  if (!lu) return { ok: false, message: "Cette facture est introuvable dans votre magasin." };
  const { f, etat } = lu;
  const dossierId = f.dossier_id;
  if (etat === undefined) return { ok: false, message: "Impossible de lire l'état de cette facture pour l'instant : réessayez dans un instant.", dossierId };
  if (!etat) return { ok: false, message: "Cette facture n'est plus à envoyer par Miya : rechargez la page pour voir son état.", dossierId };
  if (etat.cas === "en_route") return { ok: true, message: "Miya s'en occupe déjà : sa mission est en route.", missionId: etat.mission?.id ?? null, dossierId };
  if (etat.cas === "attend_opticien") return { ok: false, message: "Miya attend votre réponse sur le dossier : ouvrez sa mission pour lui répondre.", missionId: etat.mission?.id ?? null, dossierId };
  if (etat.cas === "a_verifier") return { ok: false, message: "Miya dit l'avoir déjà déposée : vérifiez d'abord sur le portail (« C'est déposé » ou « Pas déposée »).", dossierId };
  if (etat.cas === "acces_manquant") return { ok: false, message: `Ajoutez d'abord l'accès ${etat.portail} dans « Sites & accès ».`, dossierId };
  if (etat.cas === "preparee") return { ok: false, message: "Cette facture est préparée : cliquez sur « Envoyer ».", missionId: etat.mission?.id ?? null, dossierId };
  const m = etat.mission;
  const note = noteRelanceOpticien(f.numero, etat.portail);
  if (m && MISSION_A_RELANCER.includes(m.statut)) {
    const ok = await relancerMissionEnvoi(db, ownerId, m.id, { numero: f.numero, portail: etat.portail, factureId: f.id, par: "opticien", quand });
    if (!ok) return { ok: false, message: "Sa mission a changé entre-temps : rechargez la page.", dossierId };
    await noterUneFois(db, ownerId, dossierId as string, note);
    return { ok: true, message: "C'est relancé : Miya dépose la facture, sans la refaire.", missionId: m.id, dossierId };
  }
  // Pas de mission arrêtée à reprendre : une nouvelle mission de facturation, pour l'envoi seulement
  const { data: sf } = await db.from("savoir_faire").select("id, titre, procedure, site, acces_id").eq("id", PARCOURS.facturer).maybeSingle();
  if (!sf) return { ok: false, message: "Le parcours de facturation n'est pas disponible : écrivez à Miya dans la conversation du dossier.", dossierId };
  const { chercherAcces } = await import("./missions");
  const choix = await chercherAcces(db, ownerId, { site: (sf.site as string | null) ?? null });
  if (!choix.acces) return { ok: false, message: messageAccesManquant(sf.titre as string, (sf.site as string | null) ?? null, choix.motif), dossierId };
  const { missionDepuisSavoir } = await import("./savoirs");
  const missionId = await missionDepuisSavoir(db, ownerId,
    { id: sf.id as string, titre: sf.titre as string, procedure: (sf.procedure as string | null) ?? "", acces_id: choix.acces.id },
    "manuel", dossierId, "", [], undefined, { complement: phraseDepot(f.numero, etat.portail) });
  if (!missionId) return { ok: false, message: "Miya n'a pas lancé l'envoi : le motif est écrit dans la conversation du dossier.", dossierId };
  // La trace de la relance sur la nouvelle mission (sans toucher à ses autres données)
  const { data: nouvelle } = await db.from("missions").select("donnees").eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (nouvelle) {
    await db.from("missions").update({ donnees: donneesAvecRelance(nouvelle.donnees, { le: quand.toISOString(), par: "opticien", facture: f.id, portail: etat.portail }) })
      .eq("id", missionId).eq("owner_id", ownerId);
  }
  await noterUneFois(db, ownerId, dossierId as string, note);
  return { ok: true, message: "C'est lancé : Miya dépose la facture, sans la refaire.", missionId, dossierId };
}

// ---------------------------------------------------------------- Vérification par l'opticien

/**
 * « Pas déposée » : l'opticien a vérifié sur le portail que la facture n'y est pas. La mission qui disait l'avoir
 * déposée ne compte plus (`details.envoi_miya.verification`), la facture redevient « À envoyer par Miya » ; rien
 * n'est redéposé d'office : « Relancer l'envoi » la fait partir.
 */
export async function noterPasDeposee(db: Db, ownerId: string, factureId: string, quand = new Date()): Promise<Retour> {
  const lu = await etatDeLaFacture(db, ownerId, factureId);
  if (!lu) return { ok: false, message: "Cette facture est introuvable dans votre magasin." };
  const { f, etat } = lu;
  if (etat === undefined) return { ok: false, message: "Impossible de lire l'état de cette facture pour l'instant : réessayez dans un instant.", dossierId: f.dossier_id };
  if (!etat || etat.cas !== "a_verifier" || !etat.mission) return { ok: false, message: "Cette facture n'est plus à vérifier : rechargez la page.", dossierId: f.dossier_id };
  const details = objet(f.details);
  const trace = traceEnvoi(details);
  const { data: faite } = await db.from("factures").update({
    details: { ...details, envoi_miya: { ...trace, verification: { resultat: "pas_deposee", le: quand.toISOString(), mission: etat.mission.id } } },
  }).eq("id", f.id).eq("owner_id", ownerId).eq("details->>envoi_mutuelle", "a_faire").eq("statut", f.statut).select("id");
  if (!faite?.length) return { ok: false, message: "La facture a changé entre-temps : rechargez la page.", dossierId: f.dossier_id };
  await noterUneFois(db, ownerId, f.dossier_id as string, notePasDeposee(f.numero, etat.portail));
  await suivreEnvoisMiya(db, ownerId, { dossierId: f.dossier_id, quand });
  return { ok: true, message: "Noté : la facture est de nouveau à envoyer par Miya. Cliquez sur « Relancer l'envoi » pour qu'elle la dépose.", dossierId: f.dossier_id };
}

// ---------------------------------------------------------------- Le suivi (pages et passage horaire)

export type BilanSuivi = { etats: EtatsLus; taches: { creees: number; fermees: number }; relancees: { id: string; numero: string; portail: string | null }[] };

/**
 * Le suivi des factures laissées à Miya d'un magasin (éventuellement d'un dossier) : leurs états, les tâches (accès à
 * ajouter, dépôt à vérifier) créées sans doublon ou fermées, et, au passage horaire seulement (`relancer`), la relance
 * automatique une seule fois après une panne passagère. Ne lève jamais d'erreur.
 */
export async function suivreEnvoisMiya(db: Db, ownerId: string, o: { dossierId?: string | null; relancer?: boolean; quand?: Date } = {}): Promise<BilanSuivi> {
  const bilan: BilanSuivi = { etats: new Map(), taches: { creees: 0, fermees: 0 }, relancees: [] };
  const quand = o.quand ?? new Date();
  try {
    const factures = await facturesAEnvoyer(db, ownerId, o.dossierId);
    if (!factures) return bilan;
    const suivies = factures.map((f) => f.id);
    const etats = await lireEtatsEnvoi(db, ownerId, factures);
    bilan.etats = etats;
    if (o.relancer) {
      for (const f of factures) {
        const e = etats.get(f.id);
        if (!e) continue;
        const d = relanceAutomatique(f, e, { acces: e.acces });
        if (!d.relancer) continue;
        if (await relanceAuto(db, ownerId, f, e, d.mission, quand)) {
          bilan.relancees.push({ id: f.id, numero: f.numero, portail: e.portail });
          etats.set(f.id, { ...e, cas: "en_route", bouton: null, detail: "Miya s'en occupe : sa mission est en route.",
            action: `Miya doit envoyer la facture n° ${f.numero}${e.portail ? ` sur ${e.portail}` : ""} : elle s'en occupe.` });
        }
      }
    }
    // Les factures sorties du suivi depuis (déposées, annulées, classées pour l'opticien) : leurs tâches se ferment
    const horsSuivi = await fermeturesHorsSuivi(db, ownerId, suivies, o.dossierId);
    for (const id of horsSuivi) etats.set(id, null);
    bilan.taches = await suivreTaches(db, ownerId, etats, [...suivies, ...horsSuivi], quand);
  } catch { /* rien n'est affirmé ; le prochain passage reprendra */ }
  return bilan;
}

/** Les factures dont une tâche de ce suivi est encore ouverte mais qui ne sont plus « envoi à faire » (déposées, annulées…). */
async function fermeturesHorsSuivi(db: Db, ownerId: string, suivies: readonly string[], dossierId?: string | null): Promise<string[]> {
  let q = db.from("taches").select("facture_id, lien").eq("owner_id", ownerId).eq("statut", "a_faire").not("facture_id", "is", null);
  if (dossierId) q = q.eq("dossier_id", dossierId);
  const { data, error } = await q.limit(500);
  if (error || !Array.isArray(data)) return [];
  return [...new Set((data as { facture_id: string; lien?: unknown }[])
    .filter((t) => ["acces", "verification"].includes(texte(objet(t.lien).envoi_miya)) && !suivies.includes(t.facture_id)).map((t) => t.facture_id))];
}

/**
 * La relance automatique d'une facture : la trace est écrite d'abord sur la facture (une seule fois : seulement si
 * aucune relance automatique n'y est notée et qu'elle est toujours « envoi à faire »), puis la mission repart, puis la
 * note du dossier. Une mission qui a changé entre-temps ne repart pas ; la trace reste (jamais deux relances d'office).
 */
async function relanceAuto(db: Db, ownerId: string, f: FactureAClasser, e: EtatAffiche, m: MissionEnvoi, quand: Date): Promise<boolean> {
  const details = objet(f.details);
  const trace = traceEnvoi(details);
  if (trace.relance_auto) return false;
  const { data: marquee } = await db.from("factures").update({
    details: { ...details, envoi_miya: { ...trace, relance_auto: { le: quand.toISOString(), mission: m.id } } },
  }).eq("id", f.id).eq("owner_id", ownerId).eq("statut", f.statut).eq("details->>envoi_mutuelle", "a_faire")
    .is("details->>transmission", null).is("details->envoi_miya->relance_auto", null).select("id");
  if (!marquee?.length) return false;
  const ok = await relancerMissionEnvoi(db, ownerId, m.id, { numero: f.numero, portail: e.portail, factureId: f.id, par: "miya", quand });
  if (ok) await noterUneFois(db, ownerId, e.dossierId, noteRelanceAuto(f.numero, e.portail));
  return ok;
}

/**
 * Le passage horaire (app/api/cron) : chaque magasin qui a des factures « envoi à faire » laissées à Miya est suivi
 * à part (tâches, relance automatique une fois). Rend le nombre de factures relancées. Ne lève jamais d'erreur.
 */
export async function passageEnvoisMiya(db: Db, quand = new Date()): Promise<number> {
  try {
    const { data, error } = await db.from("factures").select("owner_id").eq("details->>envoi_mutuelle", "a_faire")
      .in("statut", STATUTS_A_DEPOSER).not("dossier_id", "is", null).is("details->>transmission", null).limit(2000);
    if (error || !Array.isArray(data)) return 0;
    const magasins = [...new Set((data as { owner_id: string | null }[]).map((x) => x.owner_id).filter((x): x is string => !!x))];
    let n = 0;
    for (const ownerId of magasins) n += (await suivreEnvoisMiya(db, ownerId, { relancer: true, quand })).relancees.length;
    return n;
  } catch {
    return 0;
  }
}
