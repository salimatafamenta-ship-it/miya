// Le côté base des factures que Miya doit envoyer elle-même (lib/envoi-par-miya.ts, règle du 23/12) :
// - l'état de chaque facture laissée à Miya, lu pour la fiche du dossier et la page Factures ;
// - les tâches qui vont avec, sans doublon : « Ajouter l'accès X dans Sites & accès » (une seule par portail pour le
//   magasin, fermée quand l'accès existe), « Vérifier sur X que la facture n° … est bien déposée » (fermée quand la
//   facture est notée déposée ou pas déposée) ; une tâche que l'opticien a marquée faite n'est pas recréée tant que
//   rien n'a changé (même mission, mêmes factures) ;
// - « Relancer l'envoi » : la mission de facturation arrêtée repart par le même chemin que « Reprendre »
//   (relancerMission, app/espace/actions.ts), avec la consigne de ne pas refaire la facture ; sans mission arrêtée,
//   une nouvelle mission de facturation part pour l'envoi seulement (opération principale « Envoyer la facture »,
//   consigne d'envoi seul en tête) ;
// - la relance automatique du passage horaire : une seule fois par facture, une seule exécution, seulement après une
//   panne passagère ;
// - la vérification de l'opticien : « C'est déposé » (envoi noté à la date donnée, le suivi du paiement démarre) ou
//   « Pas déposée » (la facture redevient à envoyer par Miya ; rien n'est redéposé d'office) ;
// - une mission de facturation qui repart (« Reprendre » et les autres chemins de reprise) : la même garde des doubles
//   factures qu'une nouvelle mission, puis la même consigne d'envoi seul que « Relancer l'envoi », ou un refus qui laisse
//   la mission telle quelle (Miya dit l'avoir déposée, accès manquant, une autre mission s'en occupe, facture déjà
//   envoyée ; depuis un formulaire, Miya dit pourquoi dans la conversation du dossier) ;
// - une NOUVELLE mission de facturation sur une facture déjà faite (gardeEnvoiSeul) : la même décision, d'après l'état
//   de l'envoi (jamais de double dépôt).
// Chaque lecture et chaque écriture restent limitées au magasin (owner_id), y compris avec la clé serveur. Des accès du
// magasin, seuls l'existence, le nom, le type et l'adresse sont lus (jamais un identifiant).
// Testé dans tests/envoi-par-miya-serveur.test.ts, tests/envoi-miya-fin.test.ts et tests/envoi-miya-reprises.test.ts.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cartesCompletes, chargerDefautsPlateformes, chargerFacturationPortail } from "./cartes-plateformes";
import { chargerFichesCatalogue } from "./classement-portail-passage";
import { missionDeLaFacture, MISSION_EN_ROUTE, organismeDuDossier, STATUTS_A_DEPOSER, type FactureAClasser } from "./classement-portail";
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
import { nomsPourLesSites } from "./sites-dossier";
import {
  accesDuPortail, detailsAvecPasDeposee, donneesAvecRelance, etatEnvoi, factureHorsPortail, factureLaisseeAMiya, instructionsAvecDepot,
  MISSION_A_RELANCER, noteRelanceAuto, PAS_DE_DEPART, PAS_REPRISE, notePasDeposee, noteRelanceOpticien, phraseDepot, relanceAutomatique, repriseEnvoi, titreAccesManquant,
  titreAccesNonUtilise, titreVerification, traceEnvoi, venteGardeLEnvoi, type EtatEnvoi, type MissionEnvoi, type MotifAcces, type RepriseEnvoi,
} from "./envoi-par-miya";
import { estMissionFacturation, type MissionAFacturer } from "./facture-logiciel";
import { decisionDoubleFacture, FIN_DOUBLE_FACTURE, MESSAGE_FACTURES_ILLISIBLES } from "./double-facture";

type Db = SupabaseClient;
const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Les colonnes lues d'une facture. */
const COLONNES_FACTURE = "id, owner_id, dossier_id, numero, statut, date_emission, echeance, part_mutuelle, details";
/**
 * Les colonnes lues d'une mission : celles du classement (lib/classement-portail-passage.ts), plus son compte rendu
 * d'arrêt, la trace d'une relance de l'envoi, « Envoyer » déjà cliqué, la reprise à vérifier, les gestes faits et les
 * choix de la vente (« Transmission à la mutuelle : Je m'en occupe »).
 */
const COLONNES_MISSION = "id, owner_id, dossier_id, statut, type, titre, created_at, updated_at, sans_envoi:donnees->sans_envoi, "
  + "vente_mode:donnees->vente->>mode, savoir_faire_id:donnees->>savoir_faire_id, vente_choix:donnees->vente->>choix, "
  + "vente_point:donnees->vente->point->>id, regle_portail:donnees->facturation_portail, etat_envoi:resultat->>etat_envoi, "
  + "reglee:donnees->reglee, erreur:resultat->>erreur, raison:resultat->>raison, resume:resultat->>resume, motif:resultat->>motif, "
  + "relance_envoi:donnees->relance_envoi, envoi_accorde:donnees->envoi_accorde, reprise:donnees->reprise, gestes_faits:donnees->gestes_faits, "
  + "vente_autorisations:donnees->vente->autorisations";
/** Au plus ce nombre de factures est suivi par magasin et par passage. */
export const LIMITE_SUIVI = 300;

/** Ce que l'écran montre d'une facture laissée à Miya ; `acces` : l'accès au portail lu (accesDuPortail), et son motif. */
export type EtatAffiche = EtatEnvoi & { factureId: string; dossierId: string; numero: string; acces: boolean | null; accesMotif?: MotifAcces | null };
/**
 * Les états lus : une entrée par facture décidée (null : pas d'état, l'affichage d'avant reste). Une facture absente
 * n'a pas pu être lue (rien n'est affirmé : ni tâche fermée, ni relance).
 */
export type EtatsLus = Map<string, EtatAffiche | null>;

type PecLue = PecMission & { dossier_id?: string | null; created_at?: string | null };

/**
 * Les états des factures (toutes d'un même magasin), lus une fois. Une lecture impossible ne dit rien (map vide) :
 * l'affichage d'avant reste. Une facture qui n'est pas laissée à Miya a l'état null. `reprise` : la mission que
 * l'opticien reprend (« Reprendre ») compte comme arrêtée, pour lire l'état tel qu'il serait à sa reprise. `verifiee` :
 * la mission dont l'opticien vient de vérifier le dernier geste (« J'ai vérifié, reprendre ») : ce qu'elle disait de
 * l'envoi (« peut-être déposée ») ne compte plus, l'opticien y a répondu.
 */
export async function lireEtatsEnvoi(db: Db, ownerId: string, factures: readonly FactureAClasser[], o: { reprise?: string | null; verifiee?: string | null } = {}): Promise<EtatsLus> {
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
    const missions = ((m.data ?? []) as unknown as MissionEnvoi[]).filter((x) => !x.owner_id || x.owner_id === ownerId)
      .map((x) => (x.id === o.reprise && MISSION_EN_ROUTE.includes(x.statut) ? { ...x, statut: "echec" } : x))
      .map((x) => (o.verifiee && x.id === o.verifiee ? { ...x, etat_envoi: null } : x));
    const parametres = (mag.data?.parametres as Record<string, unknown> | null) ?? null;
    const envoiParOpticien = !!mag.data && decisionPour("auto.envoi_facture", parametres, mag.data.autonomie as string | null) === "jamais";
    const reponses = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, defauts));
    const liste = ac.error ? null : marquerNonUtilises((ac.data ?? []) as AccesConnu[], reponses);
    // Le catalogue commun (des noms seulement) : un nom tapé comme mutuelle qui est une plateforme compte comme plateforme
    const catalogue = { plateformes: fiches.filter((x) => x.genre === "plateforme").map((x) => x.nom), mutuelles: fiches.filter((x) => x.genre === "mutuelle").map((x) => x.nom) };
    for (const f of siennes) {
      const dossier = dossiers.get(f.dossier_id as string);
      if (!dossier) continue;
      const pec = pecs.filter((x) => x.dossier_id === f.dossier_id).sort((a, b) => texte(b.created_at).localeCompare(texte(a.created_at)))[0] ?? null;
      const noms = nomsDuDossier(dossier.champs, pec);
      // Où Miya dépose : les noms relus avec le catalogue et les réponses du magasin (« Par où passe une demande pour
      // <mutuelle> ? » : « Par une plateforme » amène sa plateforme), comme les sites que la mission reçoit
      const resolus = nomsPourLesSites(noms, { catalogue, reponses });
      const organisme = organismeDuDossier(resolus, fiches);
      // Fiches incomplètes : une règle peut manquer, rien n'est affirmé pour cette facture (la règle se lit comme le
      // classement ; la plateforme répondue par le magasin compte aussi : jamais « À envoyer par Miya » sur un portail où
      // l'opticien facture lui-même)
      const regle = regleFacturationPortail(noms, cartes) ?? regleFacturationPortail(resolus, cartes);
      if (!regle && !cartesCompletes(cartes)) continue;
      const duDossier = missions.filter((x) => x.dossier_id === f.dossier_id);
      const { acces, motif } = accesDuPortail(liste, organisme, reponses);
      // « Je m'en occupe » pour l'envoi : pour le magasin, ou pour cette vente (« Transmission à la mutuelle »)
      const parOpticien = envoiParOpticien || venteGardeLEnvoi(objet(objet(dossier.champs).vente), duDossier);
      const etat = etatEnvoi(f, { missions: duDossier, organisme, regle, envoiParOpticien: parOpticien, horsPortail: factureHorsPortail(organisme, reponses), acces, accesMotif: motif });
      sortie.set(f.id, etat ? { ...etat, factureId: f.id, dossierId: f.dossier_id as string, numero: f.numero, acces, accesMotif: motif } : null);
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
type TacheLue = { id: string; titre: string; type: string; source: string; lien?: unknown; facture_id?: string | null; dossier_id?: string | null; statut?: string | null; detail?: string | null; created_at?: string | null };

/** La facture dans l'onglet « Facturation » du dossier (les onglets du dossier suivent le #). */
const pageDossier = (dossierId: string) => `/espace/dossiers/${dossierId}#facturation`;
const plat = (x: unknown) => texte(x).toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Ce que dit la mission qui a déposé : elle, à sa dernière exécution (une nouvelle exécution est un nouvel état). */
const cleVerification = (e: EtatAffiche) => `${e.mission?.id ?? ""}@${e.mission?.updated_at ?? e.mission?.created_at ?? ""}`;
/** Fermée par l'opticien (« Marquer comme fait ») : faite, sans la marque d'une fermeture automatique. */
const fermeeParVous = (t: TacheLue) => t.statut === "fait" && !objet(t.lien).ferme_auto;

/** La tâche de vérification que l'état demande (une au plus par facture), ou null. */
function tacheVerification(e: EtatAffiche): { titre: string; detail: string; page: string; cle: string } | null {
  if (e.cas !== "a_verifier") return null;
  return { titre: titreVerification(e.numero, e.portail), page: pageDossier(e.dossierId), cle: cleVerification(e),
    detail: `Miya dit avoir déposé la facture n° ${e.numero}${e.portail ? ` sur ${e.portail}` : ""}, sans preuve. Vérifiez sur le portail, `
      + "puis cliquez ci-dessous (ou dans le dossier, onglet Facturation) sur « C'est déposé » ou « Pas déposée ». Miya ne la redépose jamais d'elle-même." };
}

type TacheAcces = { titre: string; detail: string; portail: string; factures: string[] };

/**
 * Les tâches « accès » que les états demandent : UNE par portail pour le magasin (l'accès manque pour tout le magasin),
 * qui liste les factures en attente. « Je ne l'utilise pas » : la réponse à changer, pas un accès à ajouter.
 */
function tachesAcces(etats: EtatsLus): Map<string, TacheAcces> {
  const groupes = new Map<string, { portail: string; motif: MotifAcces; factures: { id: string; numero: string }[] }>();
  for (const e of etats.values()) {
    if (!e || e.cas !== "acces_manquant" || !e.portail) continue;
    const motif: MotifAcces = e.accesMotif === "non_utilise" ? "non_utilise" : "absent";
    const titre = motif === "non_utilise" ? titreAccesNonUtilise(e.portail) : titreAccesManquant(e.portail);
    const g = groupes.get(titreNormalise(titre)) ?? { portail: e.portail, motif, factures: [] };
    if (!g.factures.some((x) => x.id === e.factureId)) g.factures.push({ id: e.factureId, numero: e.numero });
    groupes.set(titreNormalise(titre), g);
  }
  const sortie = new Map<string, TacheAcces>();
  for (const [cle, g] of groupes) {
    const nums = g.factures.map((x) => x.numero);
    const quelles = nums.length > 1 ? `les factures n° ${nums.slice(0, 5).join(", ")}${nums.length > 5 ? "…" : ""}` : `la facture n° ${nums[0]}`;
    const ensuite = `Miya enverra ensuite ${nums.length > 1 ? "les factures" : "la facture"} elle-même.`;
    sortie.set(cle, {
      portail: g.portail, factures: g.factures.map((x) => x.id),
      titre: g.motif === "non_utilise" ? titreAccesNonUtilise(g.portail) : titreAccesManquant(g.portail),
      detail: g.motif === "non_utilise"
        ? `Miya doit envoyer ${quelles} sur ${g.portail}, mais votre accès à ce site est indiqué « Je ne l'utilise pas ». `
          + `Changez cette réponse dans « Mes outils » (ou vérifiez l'accès dans « Sites & accès ») : ${ensuite}`
        : `Miya doit envoyer ${quelles} sur ${g.portail}, mais votre magasin n'a pas encore d'accès à ce site. `
          + `Ajoutez-le dans « Sites & accès » : ${ensuite}`,
    });
  }
  return sortie;
}

/** Ferme une tâche de ce suivi (jamais une tâche de l'opticien), avec la raison en clair. Rend vrai si elle l'est. */
async function fermer(db: Db, ownerId: string, t: TacheLue, raison: string, instant: string): Promise<boolean> {
  const { data: faite } = await db.from("taches").update({ statut: "fait", lien: { ...objet(t.lien), ferme_auto: true, raison, ferme_le: instant } })
    .eq("id", t.id).eq("owner_id", ownerId).eq("statut", "a_faire").neq("source", "opticien").select("id");
  return !!faite?.length;
}

/**
 * Les tâches de vérification (une par facture « à vérifier ») : créées sans doublon, fermées quand la facture n'est
 * plus à vérifier. `factureIds` : les factures suivies (les autres tâches ne sont pas touchées). Une tâche que
 * l'opticien a marquée faite n'est pas recréée tant que la même mission, à la même exécution, dit avoir déposé.
 */
async function suivreTachesVerification(db: Db, ownerId: string, etats: EtatsLus, factureIds: readonly string[], instant: string): Promise<{ creees: number; fermees: number }> {
  const bilan = { creees: 0, fermees: 0 };
  // Seulement les factures décidées (lues) : une facture illisible garde ses tâches
  const decidees = factureIds.filter((id) => etats.has(id));
  if (!decidees.length) return bilan;
  const voulues = new Map<string, NonNullable<ReturnType<typeof tacheVerification>> & { e: EtatAffiche }>();
  for (const id of decidees) {
    const e = etats.get(id);
    const t = e ? tacheVerification(e) : null;
    if (e && t) voulues.set(id, { ...t, e });
  }
  const { data, error } = await db.from("taches").select("id, titre, type, source, lien, facture_id, dossier_id, statut, detail, created_at")
    .eq("owner_id", ownerId).in("statut", ["a_faire", "fait"]).in("facture_id", decidees).limit(1000);
  if (error) return bilan;
  const lues = ((data ?? []) as TacheLue[]).filter((t) => t.source !== "opticien" && texte(objet(t.lien).envoi_miya) === "verification");
  const ouvertes = lues.filter((t) => t.statut === "a_faire");
  for (const t of ouvertes) {
    const v = voulues.get(t.facture_id ?? "");
    if (v && titreNormalise(v.titre) === titreNormalise(t.titre)) continue;
    if (await fermer(db, ownerId, t, "La facture a été vérifiée, ou n'est plus à envoyer par Miya.", instant)) bilan.fermees++;
  }
  for (const [factureId, v] of voulues) {
    if (ouvertes.some((t) => t.facture_id === factureId && titreNormalise(t.titre) === titreNormalise(v.titre))) continue;
    // Marquée faite par l'opticien pour ce même dépôt annoncé : pas recréée
    if (lues.some((t) => fermeeParVous(t) && t.facture_id === factureId && texte(objet(t.lien).cle) === v.cle)) continue;
    const r = await creerTache(db, ownerId, {
      titre: v.titre, type: "autre", source: "agent", dossier_id: v.e.dossierId, facture_id: factureId, detail: v.detail,
      lien: { envoi_miya: "verification", facture_id: factureId, page: v.page, cle: v.cle },
    }, { garder: true }).catch(() => ({ id: null, existante: true }));
    if (r.id && !r.existante) bilan.creees++;
  }
  return bilan;
}

/**
 * Les tâches « accès » du magasin (une par portail, sans dossier) : créées sans doublon ; fermées quand plus aucune
 * facture n'en a besoin (`complet` : toutes les factures du magasin ont été lues), ou dès que ce portail a un accès
 * utilisable (lu sur une facture). Une tâche que l'opticien a marquée faite n'est pas recréée pour les mêmes factures.
 * `complet` faux (un dossier seulement) : le détail d'une tâche ouverte n'est pas réécrit avec une liste partielle.
 */
async function suivreTachesAcces(db: Db, ownerId: string, etats: EtatsLus, complet: boolean, instant: string): Promise<{ creees: number; fermees: number }> {
  const bilan = { creees: 0, fermees: 0 };
  const voulues = tachesAcces(etats);
  const accessibles = new Set([...etats.values()].filter((e) => !!e?.portail && e.acces === true).map((e) => plat(e!.portail)));
  const { data, error } = await db.from("taches").select("id, titre, type, source, lien, facture_id, dossier_id, statut, detail, created_at")
    .eq("owner_id", ownerId).in("statut", ["a_faire", "fait"]).eq("lien->>envoi_miya", "acces").limit(1000);
  if (error) return bilan;
  const lues = ((data ?? []) as TacheLue[]).filter((t) => t.source !== "opticien");
  for (const t of lues.filter((x) => x.statut === "a_faire")) {
    if (voulues.has(titreNormalise(t.titre))) continue;
    if (!complet && !accessibles.has(plat(objet(t.lien).portail))) continue;
    if (await fermer(db, ownerId, t, "L'accès au site est dans « Sites & accès », ou plus aucune facture n'est à envoyer par Miya sur ce site.", instant)) bilan.fermees++;
  }
  for (const [cle, v] of voulues) {
    const ouverte = lues.some((t) => t.statut === "a_faire" && titreNormalise(t.titre) === cle);
    // Marquée faite par l'opticien alors que ces mêmes factures attendaient déjà : pas recréée
    if (!ouverte && lues.some((t) => fermeeParVous(t) && titreNormalise(t.titre) === cle
      && v.factures.every((id) => (Array.isArray(objet(t.lien).factures) ? objet(t.lien).factures as unknown[] : []).includes(id)))) continue;
    if (ouverte && !complet) continue;
    const r = await creerTache(db, ownerId, {
      titre: v.titre, type: "autre", source: "agent", dossier_id: null, detail: v.detail,
      lien: { envoi_miya: "acces", portail: v.portail, factures: v.factures, page: "/espace/acces" },
    }).catch(() => ({ id: null, existante: true }));
    if (r.id && !r.existante) bilan.creees++;
  }
  return bilan;
}

/**
 * Crée les tâches demandées par les états (sans doublon) et ferme celles de ce suivi qui n'ont plus lieu d'être
 * (accès ajouté, facture déposée ou vérifiée). Rend le nombre de tâches créées et fermées.
 */
async function suivreTaches(db: Db, ownerId: string, etats: EtatsLus, factureIds: readonly string[], quand: Date, complet: boolean): Promise<{ creees: number; fermees: number }> {
  const instant = quand.toISOString();
  const v = await suivreTachesVerification(db, ownerId, etats, factureIds, instant);
  const a = await suivreTachesAcces(db, ownerId, etats, complet, instant);
  return { creees: v.creees + a.creees, fermees: v.fermees + a.fermees };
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
 * Relance automatique (`par` = « miya ») : une seule exécution (le robot ne la remet pas dans la file après une
 * erreur technique : `tentatives` à 1, il la passe à 2 en la prenant) ; relance de l'opticien : comme « Reprendre ».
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
    statut: "en_attente", tentatives: o.par === "miya" ? 1 : 0, updated_at: quand.toISOString(), instructions, donnees,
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

/** Les opérations d'une mission lancée pour déposer une facture déjà faite : l'envoi, pas la facture ni la vente. */
const OPERATIONS_ENVOI_SEUL = { principale: "auto.envoi_facture", autres: ["auto.teletransmission"] };

/**
 * « Relancer l'envoi » : seulement pour une facture « À envoyer par Miya ». Une mission déjà en route : rien n'est
 * lancé (« Miya s'en occupe »). Sa mission arrêtée repart (relancerMissionEnvoi) ; sans mission arrêtée, une nouvelle
 * mission du parcours de facturation part pour l'envoi seulement (missionDepuisSavoir : jamais deux missions ; les
 * autorisations lues sont celles de l'envoi, pas de « Faire la facture » ; la consigne d'envoi seul en tête : jamais
 * une nouvelle facture, même payée en partie par le client). Lancée par le magasin connecté (`ownerId`).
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
  if (etat.cas === "preparee") return { ok: false, message: "Cette facture est préparée : cliquez sur « C’est bon, envoyer ».", missionId: etat.mission?.id ?? null, dossierId };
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
  // Les missions du dossier avant : une mission déjà là rendue par missionDepuisSavoir (« déjà en cours ») n'est pas touchée
  const { data: avant, error: erreurAvant } = await db.from("missions").select("id").eq("owner_id", ownerId).eq("dossier_id", dossierId as string);
  if (erreurAvant) return { ok: false, message: "Impossible de lire les missions du dossier pour l'instant : réessayez dans un instant.", dossierId };
  const deja = new Set(((avant ?? []) as { id: string }[]).map((x) => x.id));
  const { missionDepuisSavoir } = await import("./savoirs");
  const missionId = await missionDepuisSavoir(db, ownerId,
    { id: sf.id as string, titre: sf.titre as string, procedure: (sf.procedure as string | null) ?? "", acces_id: choix.acces.id },
    "manuel", dossierId, "", [], undefined, { complement: phraseDepot(f.numero, etat.portail), operations: OPERATIONS_ENVOI_SEUL });
  if (!missionId) return { ok: false, message: "Miya n'a pas lancé l'envoi : le motif est écrit dans la conversation du dossier.", dossierId };
  if (deja.has(missionId)) return { ok: true, message: "Miya s'en occupe déjà : sa mission est en route.", missionId, dossierId };
  // La consigne d'envoi seul en tête et la trace de la relance, tant que le robot ne l'a pas prise (jamais sur une
  // mission au travail : ses données changent pendant qu'elle tourne)
  const { data: nouvelle } = await db.from("missions").select("instructions, donnees").eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (nouvelle) {
    await db.from("missions").update({
      instructions: instructionsAvecDepot(nouvelle.instructions as string | null, f.numero, etat.portail),
      donnees: donneesAvecRelance(nouvelle.donnees, { le: quand.toISOString(), par: "opticien", facture: f.id, portail: etat.portail }),
    }).eq("id", missionId).eq("owner_id", ownerId).in("statut", ["en_attente", "a_valider"]);
  }
  await noterUneFois(db, ownerId, dossierId as string, note);
  return { ok: true, message: "C'est lancé : Miya dépose la facture, sans la refaire.", missionId, dossierId };
}

// ---------------------------------------------------------------- « Reprendre » une mission de facturation

/** Toutes les factures d'un dossier du magasin (la garde des doubles factures les lit toutes), les plus récentes d'abord. */
async function facturesDuDossier(db: Db, ownerId: string, dossierId: string): Promise<FactureAClasser[] | null> {
  const { data, error } = await db.from("factures").select(COLONNES_FACTURE).eq("owner_id", ownerId).eq("dossier_id", dossierId)
    .order("created_at", { ascending: false });
  if (error || !Array.isArray(data)) return null;
  return (data as FactureAClasser[]).filter((f) => f.owner_id === ownerId);
}

/**
 * Facture déjà faite, envoi seul : l'état d'envoi de chaque facture laissée à Miya (relu comme si la mission reprise
 * était arrêtée ; `missionId` null : une nouvelle mission), puis repriseEnvoi (dépôt ou refus). Aucune facture à Miya
 * avec un état (portail où l'opticien facture lui-même pas encore classé, « Je m'en occupe », télétransmission) : la
 * consigne d'envoi seul sans dépôt, sur la facture `numero` (Miya ne la dépose pas, elle ne la refait jamais).
 */
async function decisionEnvoiSeul(db: Db, ownerId: string, factures: readonly FactureAClasser[], numero: string, missionId: string | null,
  o: { fin?: string; verifiee?: boolean } = {}): Promise<RepriseEnvoi> {
  const laissees = factures.filter((f) => factureLaisseeAMiya(f));
  const etats: EtatsLus = laissees.length ? await lireEtatsEnvoi(db, ownerId, laissees, { reprise: missionId, verifiee: o.verifiee ? missionId : null }) : new Map();
  const r = repriseEnvoi(laissees.map((f) => ({ factureId: f.id, numero: f.numero, etat: etats.get(f.id) })), missionId, { fin: o.fin });
  return r.genre === "libre" ? { genre: "envoi_seul", numero } : r;
}

/** Le refus d'une nouvelle mission (decisionDoubleFacture), dit pour une reprise. */
const refusDeReprise = (message: string) => `${message.replace(` ${FIN_DOUBLE_FACTURE}`, "")} ${PAS_REPRISE}`;

/**
 * Ce que devient une mission qui repart (« Reprendre », « J'ai vérifié, reprendre », Nouvelle vente, la conversation du
 * dossier, une étape relancée depuis la fiche, « Valider » une ancienne demande « Je valide ? »). Lectures seulement,
 * limitées au magasin.
 * - Mission de facturation : la même garde qu'une nouvelle mission de facturation (decisionDoubleFacture sur toutes les
 *   factures du dossier : jamais de double facture). Refus (facture déjà envoyée, ou à facturer par l'opticien sur son
 *   portail) : la mission n'est pas reprise. Facture déjà faite : l'état de son envoi décide (decisionEnvoiSeul : dépôt,
 *   refus, ou consigne d'envoi seul sans dépôt). Lecture impossible : refus (jamais à l'aveugle).
 * - Mission qui a fait une facture laissée à Miya (pas une mission « Facturation ») : la même décision d'envoi, sans
 *   refus pour une autre facture.
 * - Autre mission, mission sans dossier : rien de plus.
 * `verifiee` (« J'ai vérifié, reprendre ») : l'opticien a vérifié le dernier geste de CETTE mission ; ce qu'elle disait
 * de l'envoi ne bloque plus (le dépôt repart avec « vérifie d'abord sur le portail qu'elle n'y est pas déjà ») ; une
 * autre mission qui dit l'avoir déposée bloque toujours.
 */
export async function repriseEnvoiFacture(db: Db, ownerId: string, m: MissionAFacturer & { id: string; dossier_id?: string | null }, o: { verifiee?: boolean } = {}): Promise<RepriseEnvoi> {
  if (!m.dossier_id) return { genre: "libre" };
  const facturation = estMissionFacturation(m);
  const factures = await facturesDuDossier(db, ownerId, m.dossier_id).catch(() => null);
  if (!factures) {
    return facturation ? { genre: "refus", illisible: true, message: `Je n'ai pas pu vérifier la facture de ce dossier : réessayez dans un instant. ${PAS_REPRISE}` } : { genre: "libre" };
  }
  if (facturation) {
    const decision = decisionDoubleFacture(factures);
    if (decision.genre === "libre") return decision;
    if (decision.genre === "refus") return { genre: "refus", message: refusDeReprise(decision.message) };
    return decisionEnvoiSeul(db, ownerId, factures, decision.numero, m.id, o);
  }
  // La mission qui a fait la facture compte aussi, même si elle n'est pas une mission « Facturation »
  const elle = { ...m, dossier_id: m.dossier_id, statut: "" };
  const sienne = factures.find((f) => factureLaisseeAMiya(f) && missionDeLaFacture(f, [elle]));
  return sienne ? decisionEnvoiSeul(db, ownerId, factures, sienne.numero, m.id, o) : { genre: "libre" };
}

/**
 * Une NOUVELLE mission de facturation sur un dossier dont la facture est déjà faite (decisionDoubleFacture : envoi seul ;
 * « Confier une tâche », la conversation, la Nouvelle vente, une étape lancée depuis la fiche), ou le départ d'une
 * mission prévue (`depart` : son identifiant, elle ne compte pas comme une autre mission) : l'état de l'envoi décide,
 * comme pour « Relancer l'envoi ». Refus : Miya dit l'avoir déjà déposée (« à vérifier »), une (autre) de ses missions
 * est en route ou attend l'opticien, facture préparée, accès au portail manquant, état ou factures illisibles. « À
 * envoyer par Miya » : la consigne d'envoi seul avec le dépôt (et « vérifie d'abord qu'elle n'y est pas déjà ») ; sinon
 * la consigne d'envoi seul sans dépôt. Lectures seulement.
 */
export async function gardeEnvoiSeul(db: Db, ownerId: string, dossierId: string, numero: string, o: { depart?: string } = {}): Promise<RepriseEnvoi> {
  const factures = await facturesDuDossier(db, ownerId, dossierId).catch(() => null);
  if (!factures) {
    return { genre: "refus", illisible: true, message: o.depart ? `Je n’ai pas pu vérifier la facture de ce dossier : réessayez dans un instant. ${PAS_DE_DEPART}` : MESSAGE_FACTURES_ILLISIBLES };
  }
  return decisionEnvoiSeul(db, ownerId, factures, numero, o.depart ?? null, { fin: o.depart ? PAS_DE_DEPART : undefined });
}

/**
 * Une reprise refusée depuis un formulaire (« Reprendre », « J'ai vérifié, reprendre » : aucun message ne revient à
 * l'écran) : Miya dit pourquoi dans la conversation du dossier, une seule fois. Rien d'autre n'est écrit.
 */
export async function noterRefusReprise(db: Db, ownerId: string, dossierId: string, message: string): Promise<void> {
  await noterUneFois(db, ownerId, dossierId, message).catch(() => undefined);
}

/** Après « Reprendre » avec la consigne d'envoi seul : la note dans la conversation du dossier, une seule fois. */
export async function noterRepriseEnvoi(db: Db, ownerId: string, dossierId: string, r: Extract<RepriseEnvoi, { genre: "depot" }>): Promise<void> {
  await noterUneFois(db, ownerId, dossierId, noteRelanceOpticien(r.numero, r.portail)).catch(() => undefined);
}

// ---------------------------------------------------------------- Vérification par l'opticien

/**
 * « Pas déposée » : l'opticien a vérifié sur le portail que la facture n'y est pas. Ce que la mission disait ne compte
 * plus jusqu'à sa prochaine exécution (`details.envoi_miya.pas_deposee[<mission>]`, daté), la facture redevient « À
 * envoyer par Miya » ; rien n'est redéposé d'office, même après une panne : « Relancer l'envoi » la fait partir.
 * Écriture conditionnelle : la trace de relance automatique lue n'a pas changé entre-temps (jamais perdue).
 */
export async function noterPasDeposee(db: Db, ownerId: string, factureId: string, quand = new Date()): Promise<Retour> {
  const lu = await etatDeLaFacture(db, ownerId, factureId);
  if (!lu) return { ok: false, message: "Cette facture est introuvable dans votre magasin." };
  const { f, etat } = lu;
  if (etat === undefined) return { ok: false, message: "Impossible de lire l'état de cette facture pour l'instant : réessayez dans un instant.", dossierId: f.dossier_id };
  if (!etat || etat.cas !== "a_verifier" || !etat.mission) return { ok: false, message: "Cette facture n'est plus à vérifier : rechargez la page.", dossierId: f.dossier_id };
  const relanceLue = traceEnvoi(f.details).relance_auto;
  let maj = db.from("factures").update({ details: detailsAvecPasDeposee(f.details, etat.mission.id, quand.toISOString()) })
    .eq("id", f.id).eq("owner_id", ownerId).eq("details->>envoi_mutuelle", "a_faire").eq("statut", f.statut);
  maj = relanceLue?.le ? maj.eq("details->envoi_miya->relance_auto->>le", relanceLue.le) : maj.is("details->envoi_miya->relance_auto", null);
  const { data: faite } = await maj.select("id");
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
    // Toutes les factures du magasin lues et décidées (pas un seul dossier, pas de liste coupée) : une tâche « accès »
    // qu'aucune facture n'attend plus peut se fermer
    const complet = !o.dossierId && factures.length < LIMITE_SUIVI && suivies.every((id) => etats.has(id));
    // Les factures sorties du suivi depuis (déposées, annulées, classées pour l'opticien) : leurs tâches se ferment
    const horsSuivi = await fermeturesHorsSuivi(db, ownerId, suivies, o.dossierId);
    for (const id of horsSuivi) etats.set(id, null);
    bilan.taches = await suivreTaches(db, ownerId, etats, [...suivies, ...horsSuivi], quand, complet);
  } catch { /* rien n'est affirmé ; le prochain passage reprendra */ }
  return bilan;
}

/**
 * Les factures dont une tâche de vérification est encore ouverte mais qui ne sont plus « envoi à faire » laissées à
 * Miya (déposées, annulées, classées pour l'opticien). Chacune est relue : une facture seulement au-delà des
 * LIMITE_SUIVI plus récentes n'en fait pas partie (sa tâche reste) ; une lecture impossible ne ferme rien.
 */
async function fermeturesHorsSuivi(db: Db, ownerId: string, suivies: readonly string[], dossierId?: string | null): Promise<string[]> {
  let q = db.from("taches").select("facture_id, lien").eq("owner_id", ownerId).eq("statut", "a_faire").not("facture_id", "is", null);
  if (dossierId) q = q.eq("dossier_id", dossierId);
  const { data, error } = await q.limit(500);
  if (error || !Array.isArray(data)) return [];
  const ids = [...new Set((data as { facture_id: string; lien?: unknown }[])
    .filter((t) => ["acces", "verification"].includes(texte(objet(t.lien).envoi_miya)) && !suivies.includes(t.facture_id)).map((t) => t.facture_id))];
  if (!ids.length) return [];
  const { data: fs, error: erreur } = await db.from("factures").select(COLONNES_FACTURE).eq("owner_id", ownerId).in("id", ids);
  if (erreur || !Array.isArray(fs)) return [];
  const encore = new Set((fs as FactureAClasser[]).filter((f) => f.owner_id === ownerId && factureLaisseeAMiya(f)).map((f) => f.id));
  return ids.filter((id) => !encore.has(id));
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
  // Ni relance automatique ni « Pas déposée » noté entre-temps (une vérification de l'opticien n'est jamais écrasée)
  const { data: marquee } = await db.from("factures").update({
    details: { ...details, envoi_miya: { ...trace, relance_auto: { le: quand.toISOString(), mission: m.id } } },
  }).eq("id", f.id).eq("owner_id", ownerId).eq("statut", f.statut).eq("details->>envoi_mutuelle", "a_faire")
    .is("details->>transmission", null).is("details->envoi_miya->relance_auto", null)
    .is("details->envoi_miya->verification", null).is("details->envoi_miya->pas_deposee", null).select("id");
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
