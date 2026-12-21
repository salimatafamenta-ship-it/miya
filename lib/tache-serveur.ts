import "server-only";
// « Confier une tâche à Miya » côté serveur : l'état des parcours pour un magasin, la création de la mission (une
// seule écriture, déjà au bon statut : une mission prévue n'est jamais « en attente » avant sa date), et le
// passage des missions prévues. Toute lecture et toute écriture sont limitées au magasin (owner_id).
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { chargerDefautsPlateformes } from "@/lib/cartes-plateformes";
import { avecReglagesDeBase, demanderSiNouveau, type Connaissances } from "@/lib/connaissances-serveur";
import { sujetsDe } from "@/lib/connaissances";
import { bilanParcours, type ActionCatalogue, type LienVersion } from "@/lib/departs-createur";
import { PARCOURS } from "@/lib/departs";
import {
  STATUTS_EN_COURS, gardeMission, instructionsSavoir, messageDejaEnCours, messagePecDejaEnvoyee, operationsDuSavoir, pecDejaEnvoyee,
} from "@/lib/garde-mission";
import { OPERATIONS } from "@/lib/inscription";
import { chercherAcces, missionEnCoursDuDossier, trouverAcces } from "@/lib/missions";
import { dossierPourMission, procedureComplete } from "@/lib/savoirs";
import { etapesDe } from "@/lib/taches-miya";
import { lignesRegles, messageAccesManquant, reponsesDesFiches } from "@/lib/versions-action";
import { MODE_SANS_ENVOI, estChoixVente } from "@/lib/vente";
import { blocDemande, enTete, etatDuParcours, signatureDemande, type EtatTache, type Perimetre, type Resultat } from "@/lib/tache-confier";
import { lignesReponses } from "@/lib/tache-questions";
import {
  consigneLancement, jourSuivant, libellePrevue, lireLancement, maintenantParis, momentAtteint, aLancer, repetitionEnClair, statutDeCreation, type Lancement,
} from "@/lib/tache-lancement";

type Db = SupabaseClient;

// ------------------------------------------------------------------ Prête ou à former, pour ce magasin

/**
 * L'état de chaque parcours publié pour ce magasin (comme « Prêt ou pas, par magasin » de la créatrice) : prête,
 * à former ou « vous vous en occupez ». Le catalogue de la créatrice est lu par le serveur (ses actions ne sont pas
 * lisibles par l'opticien) ; les accès et réglages sont ceux de ce seul magasin. Lecture seule.
 * Rend aussi les noms donnés par la créatrice et les autres tâches publiées « à la demande ».
 */
export async function etatsDesParcours(ownerId: string): Promise<{
  etats: Map<string, EtatTache | null>; titres: Map<string, string>; autres: { id: string; titre: string; site: string | null }[];
}> {
  const etats = new Map<string, EtatTache | null>();
  const titres = new Map<string, string>();
  try {
    const admin = createAdminClient();
    const ids = Object.values(PARCOURS) as string[];
    const [{ data: parcours }, { data: actions }, { data: liensBruts }, { data: mag }, { data: autres }, acces, defauts] = await Promise.all([
      admin.from("savoir_faire").select("id, titre, publie, etapes, procedure").in("id", ids),
      admin.from("savoir_faire").select("id, titre, site, etapes, procedure, regles, commun_valide_le").eq("declencheur", "etape"),
      admin.from("methodes_competences").select("competence_id, methode_id, magasin_id, plateforme, fiche"),
      admin.from("magasins").select("parametres, autonomie").eq("owner_id", ownerId).maybeSingle(),
      admin.from("savoir_faire").select("id, titre, site").eq("publie", true).eq("declencheur", "manuel").order("titre"),
      accesDuMagasin(ownerId),
      chargerDefautsPlateformes(admin),
    ]);
    const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
    const autonomie = (mag?.autonomie as string | null) ?? null;
    // Une action jamais essayée reste proposée à l'opticien : l'essai n'est pas lu ici
    const catalogue = new Map<string, ActionCatalogue>((actions ?? []).map((a) => [a.id as string, {
      id: a.id as string, titre: a.titre as string, site: (a.site as string | null) ?? null, etapes: etapesDe(a), essayee: true,
      regles: a.commun_valide_le ? lignesRegles(a.regles) : [],
    }]));
    const ctx = {
      magasin: ownerId, acces, logiciel: typeof parametres?.logiciel === "string" ? parametres.logiciel : "",
      reponses: reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, defauts)),
    };
    for (const p of parcours ?? []) {
      titres.set(p.id as string, String(p.titre ?? ""));
      const garde = gardeMission(operationsDuSavoir({ id: p.id as string }), parametres, autonomie, "manuel", String(p.titre ?? ""));
      const bilan = bilanParcours({ id: p.id as string, titre: String(p.titre ?? ""), publie: Boolean(p.publie), etapes: etapesDe(p) },
        catalogue, (liensBruts ?? []) as LienVersion[], ctx, garde.creer ? null : garde.message);
      etats.set(p.id as string, etatDuParcours(Boolean(p.publie), bilan.obstacle));
    }
    return { etats, titres, autres: (autres ?? []).map((t) => ({ id: t.id as string, titre: String(t.titre), site: (t.site as string | null) ?? null })) };
  } catch {
    // Lecture impossible : aucune tâche n'est présentée comme prête (rien n'est deviné)
    return { etats, titres, autres: [] };
  }
}

// ------------------------------------------------------------------ La mission

export type DemandeTache = {
  genre: "dossier" | "magasin";
  /** Le parcours ou la tâche publiée ; null pour une demande libre. */
  savoirFaireId: string | null;
  libre?: string;
  dossierId: string | null;
  /** Réponses retenues (reponsesRetenues), par identifiant de question. */
  reponses: Record<string, string>;
  perimetre?: Perimetre | null;
  resultat?: Resultat | null;
  /** « attente » : enregistrée sans départ ; « preparer » : rien n'est envoyé ; « confier » : Miya agit selon les autorisations. */
  mode: "attente" | "preparer" | "confier";
  priorite?: "normale" | "urgente";
  consigne?: string;
};

export type IssueTache =
  | { genre: "creee"; missionId: string; prevue: string | null }
  | { genre: "existante"; missionId: string; message: string }
  | { genre: "refus"; message: string };

/** Empreinte courte de la signature, gardée dans donnees.tache.signature et cherchée telle quelle. */
const empreinte = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);

const MESSAGE_IDENTIQUE = "Une demande identique est déjà en cours : je n’en crée pas une deuxième. Voici la mission existante.";

/** Le magasin a-t-il déjà une demande identique en cours (ou, pour la suivante d'une répétition, déjà prévue) ? */
async function demandeIdentique(db: Db, ownerId: string, signature: string, suite: boolean): Promise<string | null> {
  const { data } = await db.from("missions").select("id, statut, donnees").eq("owner_id", ownerId)
    .in("statut", [...STATUTS_EN_COURS]).eq("donnees->tache->>signature", signature).limit(20);
  const trouvee = (data ?? []).find((m) => !suite || (m.statut === "a_valider" && !!lireLancement(m.donnees) && !lireLancement(m.donnees)?.parti_le));
  return (trouvee?.id as string | undefined) ?? null;
}

/**
 * Crée la mission d'une tâche confiée par formulaire, en une seule écriture : instructions complètes (consignes
 * prioritaires en tête, procédure du parcours, dossier, autorisations du magasin, demande de l'opticien) et statut
 * final. Une mission prévue plus tard, ou « Enregistrer en attente », est créée « à valider » : le robot ne la
 * prend pas. Une tâche du magasin n'a jamais de dossier. « suite » : la suivante d'une tâche répétée.
 */
export async function creerMissionTache(
  db: Db, ownerId: string, demande: DemandeTache, lancement: Lancement | null, o: { suite?: boolean; maintenant?: Date } = {},
): Promise<IssueTache> {
  const dossierId = demande.genre === "dossier" ? demande.dossierId : null;
  if (demande.genre === "dossier" && !dossierId) return { genre: "refus", message: "Choisissez d’abord le dossier." };
  if (dossierId) {
    const { data: d } = await db.from("dossiers").select("id").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    if (!d) return { genre: "refus", message: "Ce dossier est introuvable dans votre magasin." };
  }
  const sf = demande.savoirFaireId
    ? (await db.from("savoir_faire").select("id, titre, procedure, site, acces_id, declencheur").eq("id", demande.savoirFaireId).eq("publie", true).maybeSingle()).data
    : null;
  if (demande.savoirFaireId && !sf) return { genre: "refus", message: "Cette tâche n’est plus disponible." };
  const libre = (demande.libre ?? "").trim();
  if (!sf && !libre) return { genre: "refus", message: "Écrivez ce que Miya doit faire." };
  const titre = sf ? String(sf.titre) : `Demande libre : ${libre.length > 60 ? `${libre.slice(0, 57)}…` : libre}`;

  // Jamais deux fois la même demande : la mission déjà engagée est rendue
  const signature = empreinte(signatureDemande({ savoirFaireId: sf?.id ?? null, texteLibre: libre, dossierId, perimetre: demande.perimetre, resultat: demande.resultat, frequence: lancement?.frequence ?? null }));
  const identique = await demandeIdentique(db, ownerId, signature, !!o.suite);
  if (identique) return { genre: "existante", missionId: identique, message: MESSAGE_IDENTIQUE };
  if (dossierId && sf) {
    const deja = await missionEnCoursDuDossier(db, ownerId, dossierId, { type: "executer_savoir_faire", savoirFaireId: sf.id as string });
    if (deja) return { genre: "existante", missionId: deja, message: messageDejaEnCours(titre) };
  }
  // Une tâche répétée déjà programmée dans les automatisations du magasin n'est pas programmée une seconde fois
  if (lancement?.frequence && sf && !o.suite) {
    const { data: plan } = await db.from("planifications").select("id").eq("owner_id", ownerId).eq("savoir_faire_id", sf.id).eq("actif", true).limit(1);
    if (plan?.length) return { genre: "refus", message: `« ${titre} » est déjà programmée dans les automatisations du magasin : je n’en crée pas une seconde.` };
  }

  const { data: mag } = await db.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle();
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  const autonomie = (mag?.autonomie as string | null) ?? null;
  const choix = await chercherAcces(db, ownerId, { site: (sf?.site as string | null) ?? null }, parametres);
  if (!choix.acces) return { genre: "refus", message: messageAccesManquant(titre, (sf?.site as string | null) ?? null, choix.motif) };

  const duDossier = dossierId ? await dossierPourMission(db, ownerId, dossierId) : null;
  const { data: accesMagasin } = await db.from("acces").select("nom, type").eq("owner_id", ownerId);
  const plateformes = [...(duDossier?.noms.plateformes ?? []), ...(demande.perimetre?.plateforme ? [demande.perimetre.plateforme] : [])];
  const mutuelles = [...(duDossier?.noms.mutuelles ?? []), ...(demande.perimetre?.mutuelle ? [demande.perimetre.mutuelle] : [])];
  const reponsesFiches = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, await chargerDefautsPlateformes(db)));
  const complete = sf ? await procedureComplete(db, sf.id as string, {
    magasin: ownerId, plateformes, mutuelles, reponses: reponsesFiches,
    acces: (accesMagasin ?? []).map((a) => a.nom as string), logiciels: (accesMagasin ?? []).filter((a) => a.type === "logiciel").map((a) => a.nom as string),
    vente: estChoixVente(duDossier?.vente) ? duDossier!.vente as never : null,
  }) : null;
  const operations = sf ? operationsDuSavoir({ id: sf.id as string, declencheur: complete?.declencheur ?? (sf.declencheur as string | null) })
    : { principale: null, autres: OPERATIONS.map((x) => x.id) };
  // Une demande de prise en charge déjà envoyée ou accordée sur ce dossier : pas de nouvelle demande
  if (dossierId && operations.principale === "auto.pec") {
    const { data: pecs } = await db.from("prises_en_charge").select("statut, numero_pec, organisme")
      .eq("owner_id", ownerId).eq("dossier_id", dossierId).order("created_at", { ascending: false });
    const envoyee = pecDejaEnvoyee(pecs ?? []);
    if (envoyee) return { genre: "refus", message: messagePecDejaEnvoyee(envoyee) };
  }
  // Les autorisations du magasin, un seul bloc (gardeMission) : « Je m'en occupe » sur l'opération principale = pas de mission
  const garde = gardeMission(operations, parametres, autonomie, lancement?.frequence ? "planifie" : "manuel", titre);
  if (!garde.creer) {
    await db.from("taches").insert({ owner_id: ownerId, type: "autre", source: "agent", dossier_id: dossierId, titre: `${titre} : à faire par vous`, detail: garde.message ?? "" });
    if (dossierId) await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: garde.message ?? "" });
    return { genre: "refus", message: garde.message ?? "" };
  }

  const maintenant = maintenantParis(o.maintenant);
  const enAttente = demande.mode === "attente";
  const statut = enAttente ? "a_valider" : statutDeCreation(garde.statut, lancement, maintenant);
  // Prévue : le moment n'est pas atteint, la mission attend « à valider » ; sinon elle part tout de suite (marquée partie)
  const prevue = !enAttente && lancement && !momentAtteint(lancement, maintenant) ? lancement : null;
  const lancementEcrit = enAttente || !lancement ? null
    : { ...lancement, apres: garde.statut, ...(prevue ? {} : { parti_le: (o.maintenant ?? new Date()).toISOString() }) };
  const sansEnvoi = demande.mode === "preparer" || demande.resultat === "analyser" || demande.resultat === "preparer";
  const tete = enTete({ sansEnvoi, lancement: lancementEcrit && !lancementEcrit.parti_le ? consigneLancement(lancementEcrit) : null });
  const reponses = lignesReponses(demande.reponses);
  const procedure = sf ? (complete?.procedure || String(sf.procedure ?? ""))
    : "1. Lis la demande de l'opticien ci-dessous et fais seulement ce qu'elle demande, dans les limites des autorisations du magasin.\n" +
      "2. Si la demande est ambiguë ou demande une action non autorisée, arrête-toi et demande à l'opticien (demander_prise_en_main).";
  const instructions = (tete ? `${tete}\n\n` : "") + instructionsSavoir({
    titre, procedure, contexte: duDossier?.contexte, source: "dossier", autorisations: garde.consignes, methodes: complete?.methodes,
  }) + blocDemande({
    genre: demande.genre, libre: libre || undefined, perimetre: demande.perimetre, resultat: demande.resultat ?? null, reponses,
    consigne: demande.consigne, priorite: demande.priorite, repetition: lancement?.frequence ? repetitionEnClair(lancement) : undefined,
  });

  await demanderSiNouveau(db, ownerId, sujetsDe({ typeMission: "executer_savoir_faire" }));
  const autres = new Set<string>((complete?.accesIds ?? []).filter((id) => id && id !== choix.acces!.id));
  for (const site of complete?.sites ?? []) {
    const a = await trouverAcces(db, ownerId, null, site, parametres);
    if (a && a.id !== choix.acces.id) autres.add(a.id);
  }
  const { data, error } = await db.from("missions").insert({
    owner_id: ownerId, acces_id: choix.acces.id, autres_acces_ids: [...autres], type: "executer_savoir_faire", dossier_id: dossierId,
    document_ids: duDossier?.documentIds ?? [], titre, instructions,
    donnees: {
      ...(sf ? { savoir_faire_id: sf.id } : {}), origine: lancement?.frequence ? "planifie" : "manuel",
      ...(estChoixVente(duDossier?.vente) ? { vente: duDossier!.vente } : {}), ...(complete?.versions.length ? { versions: complete.versions } : {}),
      ...(sansEnvoi ? { sans_envoi: true, mode: MODE_SANS_ENVOI } : {}),
      ...(lancementEcrit ? { lancement: lancementEcrit } : {}),
      tache: { signature, demande, en_attente: enAttente },
    },
    statut,
  }).select("id").single();
  if (error || !data) return { genre: "refus", message: "La mission n’a pas pu être enregistrée. Réessayez dans un instant." };
  // Tâche répétée qui part dès aujourd'hui : la suivante est préparée tout de suite
  const suivant = lancementEcrit?.parti_le ? jourSuivant(lancementEcrit) : null;
  if (suivant) {
    await creerMissionTache(db, ownerId, demande, { le: suivant, frequence: lancement!.frequence, jour_semaine: lancement!.jour_semaine, jour_mois: lancement!.jour_mois, heure: lancement!.heure },
      { suite: true, maintenant: o.maintenant });
  }
  if (dossierId) {
    const quand = enAttente ? " Elle est enregistrée en attente : lancez-la depuis « Missions de Miya » quand vous voulez."
      : prevue ? ` ${libellePrevue(prevue)}.` : "";
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "opticien", texte: `Tâche confiée à Miya : ${titre}.${quand}` });
    await retenirReponses(db, ownerId, dossierId, demande.reponses, (o.maintenant ?? new Date()).toISOString().slice(0, 10));
  }
  return { genre: "creee", missionId: data.id as string, prevue: prevue ? libellePrevue(prevue) : null };
}

/**
 * Les réponses données sont gardées dans le dossier (champs.reponses_taches), pour ne plus être redemandées :
 * fusion, jamais de remplacement des autres champs ni des autres réponses.
 */
async function retenirReponses(db: Db, ownerId: string, dossierId: string, reponses: Record<string, string>, date: string) {
  if (!Object.keys(reponses).length) return;
  const { data: d } = await db.from("dossiers").select("champs").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  if (!d) return;
  const champs = (d.champs && typeof d.champs === "object" ? d.champs : {}) as Record<string, unknown>;
  const avant = (champs.reponses_taches && typeof champs.reponses_taches === "object" ? champs.reponses_taches : {}) as Record<string, unknown>;
  const ajout = Object.fromEntries(Object.entries(reponses).map(([k, valeur]) => [k, { valeur, date }]));
  await db.from("dossiers").update({ champs: { ...champs, reponses_taches: { ...avant, ...ajout } } }).eq("id", dossierId).eq("owner_id", ownerId);
}

// ------------------------------------------------------------------ Le départ des missions prévues

/**
 * Fait partir une mission prévue : « en attente » (ou « à valider » si le magasin veut valider d'abord), marquée
 * partie, puis la suivante d'une tâche répétée est préparée. Le statut lu est revérifié : deux passages simultanés
 * n'en font qu'un. Rend vrai si la mission est partie.
 */
export async function demarrerPrevue(db: Db, m: { id: string; owner_id: string; donnees: unknown }, quand = new Date()): Promise<boolean> {
  const l = lireLancement(m.donnees);
  if (!l || l.parti_le) return false;
  const donnees: Record<string, unknown> = { ...((m.donnees ?? {}) as Record<string, unknown>), lancement: { ...l, parti_le: quand.toISOString() } };
  const { data: partie } = await db.from("missions").update({ statut: l.apres === "a_valider" ? "a_valider" : "en_attente", donnees, updated_at: quand.toISOString() })
    .eq("id", m.id).eq("owner_id", m.owner_id).eq("statut", "a_valider").select("id").maybeSingle();
  if (!partie) return false;
  const suivant = jourSuivant(l);
  const demande = ((donnees.tache ?? {}) as { demande?: DemandeTache }).demande;
  if (suivant && demande) {
    await creerMissionTache(db, m.owner_id, demande, { le: suivant, frequence: l.frequence, jour_semaine: l.jour_semaine, jour_mois: l.jour_mois, heure: l.heure },
      { suite: true, maintenant: quand });
  }
  return true;
}

/** Passage horaire : les missions prévues dont le jour est venu partent. Rend le nombre de missions parties. */
export async function lancerMissionsPrevues(admin: Db, quand = new Date()): Promise<number> {
  const maintenant = maintenantParis(quand);
  const { data } = await admin.from("missions").select("id, owner_id, statut, donnees, journal")
    .eq("statut", "a_valider").not("donnees->lancement", "is", null).order("created_at").limit(500);
  let parties = 0;
  for (const m of data ?? []) {
    if (!aLancer(m, maintenant)) continue;
    if (await demarrerPrevue(admin, { id: m.id as string, owner_id: m.owner_id as string, donnees: m.donnees }, quand)) parties++;
  }
  return parties;
}
