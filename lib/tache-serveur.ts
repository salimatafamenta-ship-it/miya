import "server-only";
// « Confier une tâche à Miya » côté serveur : l'état des parcours pour un magasin, la création de la mission (une
// seule écriture, déjà au bon statut : une mission prévue n'est jamais « en attente » avant sa date), et le
// passage des missions prévues. Toute lecture et toute écriture sont limitées au magasin (owner_id).
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { chargerDefautsPlateformes, chargerFacturationPortail } from "@/lib/cartes-plateformes";
import { donneesAvecReglePortail, instructionsAvecFacturationPortail, nommeLePortail, portailSansRobot, regleFacturationPortail, siteAApprendreDuPortail, type ReglePortail } from "@/lib/facturation-portail";
import { avecReglagesDeBase, demanderSiNouveau, type Connaissances } from "@/lib/connaissances-serveur";
import { sujetsDe } from "@/lib/connaissances";
import { bilanParcours, type ActionCatalogue, type LienVersion } from "@/lib/departs-createur";
import { PARCOURS } from "@/lib/departs";
import {
  STATUTS_EN_COURS, gardeMission, messageDejaEnCours, messagePecDejaEnvoyee, operationDuType, operationsConnues, operationsDuSavoir, pecDejaEnvoyee,
} from "@/lib/garde-mission";
import { donneesPecMixte, engageUnePec, instructionsAvecAttenteLunettes, instructionsAvecPecMixte, messageAttenteLunettes } from "@/lib/pec-mixte";
import { lireAttenteLunettes, pecMixteDeLaMission } from "@/lib/pec-mixte-lecture";
import { OPERATIONS } from "@/lib/inscription";
import { chercherAcces, missionEnCoursDuDossier } from "@/lib/missions";
import { accesPropresDuMagasin } from "@/lib/sites-mission";
import {
  autresSansPortail, dossierPourMission, missionQuiFacture, nomsDesSitesDeMission, prevenirAccesManquants, procedureComplete, repriseAvecFacturationPortail, sitesAApprendrePourMission,
  sitesDuDossierPourMission,
} from "@/lib/savoirs";
import { emporteSitesDuDossier, instructionsAvecSitesDuDossier, nomsAvecFormulaire } from "@/lib/sites-dossier";
import { sitesAJourALaReprise } from "@/lib/sites-reprise";
import { instructionsAvecSitesAApprendre, methodesSansSitesAApprendre } from "@/lib/robot-confirmation";
import { etapesDe } from "@/lib/taches-miya";
import { lignesRegles, messageAccesManquant, reponsesDesFiches } from "@/lib/versions-action";
import { estChoixVente } from "@/lib/vente";
import {
  CONSIGNE_A_FORMER, autresTachesDossier, decisionsDuMagasin, etatDuParcours, signatureDemande, type AutresTaches, type EtatTache, type TacheCatalogue,
} from "@/lib/tache-confier";
import { PROCEDURE_LIBRE, dossierDeDemande, ligneMissionTache, missionIdentique, remplacerAutorisations, type DemandeTache } from "@/lib/tache-mission";
import { concilierReponses } from "@/lib/tache-questions";
import { CLE_DOSSIER_QUESTIONS, fusionnerReponsesDossier } from "@/lib/formulaire-taches";
import { libellePrevue, lireLancement, maintenantParis, aLancer, prochainJour, type Lancement } from "@/lib/tache-lancement";
import { creerTache } from "@/lib/taches-ecriture";
import { ecrireSurChampsRelus } from "@/lib/champs-ecriture";
import { decisionDoubleFacture, refaitUneFacture, type FactureGardee } from "@/lib/double-facture";

type Db = SupabaseClient;

// La création des tâches « À faire » passe par une seule fonction (anti-doublon, remplacement de l'état d'une
// mission) : elle vit dans lib/taches-ecriture.ts (sans dépendance au serveur Next, le robot l'utilise aussi).
export { creerTache, fermerTachesDeMission, type NouvelleTache } from "@/lib/taches-ecriture";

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

/**
 * Les tâches proposées sur un dossier en plus des rubriques (autresTachesDossier) : toutes les tâches publiées, et
 * pour la créatrice ses tâches non publiées. Lu par le serveur (les actions de la créatrice ne sont pas toutes lisibles
 * par l'opticien) ; une tâche non publiée n'est lue que si elle appartient à ce compte, et seulement pour la créatrice.
 * Lecture impossible : rien de plus n'est proposé.
 */
export async function autresTachesDuCatalogue(ownerId: string, createur: boolean): Promise<AutresTaches> {
  try {
    const admin = createAdminClient();
    const base = admin.from("savoir_faire").select("id, titre, publie, owner_id, statut");
    const [{ data: taches, error }, { data: liens }] = await Promise.all([
      createur ? base.or(`publie.eq.true,owner_id.eq.${ownerId}`) : base.eq("publie", true),
      admin.from("methodes_competences").select("methode_id"),
    ]);
    if (error) return { publiees: [], aFormer: [] };
    const versions = new Set((liens ?? []).map((l) => l.methode_id as string));
    return autresTachesDossier(((taches ?? []) as TacheCatalogue[]).map((t) => ({ ...t, titre: String(t.titre ?? ""), publie: Boolean(t.publie) })),
      { ownerId, createur, versions });
  } catch {
    return { publiees: [], aFormer: [] };
  }
}

// ------------------------------------------------------------------ La mission

export type { DemandeTache };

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
  return missionIdentique((data ?? []) as { id: string; statut: string; donnees: unknown }[], signature, suite);
}

/**
 * Crée la mission d'une tâche confiée par formulaire, en une seule écriture : instructions complètes (consignes
 * prioritaires en tête, procédure du parcours, dossier, autorisations du magasin, demande de l'opticien) et statut
 * final. Une mission prévue plus tard, ou « Enregistrer en attente », est créée « à valider » : le robot ne la
 * prend pas. Une tâche du magasin n'a jamais de dossier. « suite » : la suivante d'une tâche répétée.
 */
export async function creerMissionTache(
  db: Db, ownerId: string, demande: DemandeTache, lancement: Lancement | null,
  o: {
    suite?: boolean; maintenant?: Date;
    /**
     * Compte de la créatrice (rôle vérifié par l'appelant) : une de SES tâches non publiées peut être lancée sur un
     * dossier de son magasin, « à former » (Miya la fait seule, ses gestes deviennent une proposition). Jamais pour une tâche du magasin.
     */
    createur?: boolean;
  } = {},
): Promise<IssueTache> {
  const dossierId = dossierDeDemande(demande);
  if (demande.genre === "dossier" && !dossierId) return { genre: "refus", message: "Choisissez d’abord le dossier." };
  if (dossierId) {
    const { data: d } = await db.from("dossiers").select("id").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
    if (!d) return { genre: "refus", message: "Ce dossier est introuvable dans votre magasin." };
  }
  const lue = demande.savoirFaireId
    ? (await db.from("savoir_faire").select("id, titre, procedure, site, acces_id, declencheur, publie, owner_id").eq("id", demande.savoirFaireId).maybeSingle()).data
    : null;
  // Publiée : pour tous. Non publiée : seulement la créatrice, sa propre tâche, sur un dossier de son magasin
  const aFormer = !!lue && !lue.publie && !!o.createur && !!dossierId && lue.owner_id === ownerId;
  const sf = lue && (lue.publie || aFormer) ? lue : null;
  if (demande.savoirFaireId && !sf) return { genre: "refus", message: "Cette tâche n’est plus disponible." };
  // Une tâche « à former » ne se répète pas : les suivantes seraient refusées sans bruit (elle n'est pas publiée)
  if (aFormer && lancement?.frequence) {
    return { genre: "refus", message: "Une tâche à former ne se répète pas encore : confiez-la une fois. Vous pourrez la répéter une fois publiée." };
  }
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
  // Une réponse du formulaire ne donne jamais à Miya plus que ce que le magasin a autorisé
  const conciliees = concilierReponses(demande.reponses, decisionsDuMagasin(parametres, autonomie));
  if (conciliees.refus) return { genre: "refus", message: conciliees.refus };
  const choix = await chercherAcces(db, ownerId, { site: (sf?.site as string | null) ?? null }, parametres);
  if (!choix.acces) return { genre: "refus", message: messageAccesManquant(titre, (sf?.site as string | null) ?? null, choix.motif) };

  const duDossier = dossierId ? await dossierPourMission(db, ownerId, dossierId) : null;
  const { data: accesMagasin } = await db.from("acces").select("nom, type").eq("owner_id", ownerId);
  const reponsesFiches = reponsesDesFiches(avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, await chargerDefautsPlateformes(db)));
  // La plateforme et la mutuelle du dossier ET celles choisies dans le formulaire, avec ou sans dossier, relues avec le
  // catalogue (« ALMERYS » tapé comme mutuelle est une plateforme) et les réponses du magasin
  const { plateformes, mutuelles } = await nomsDesSitesDeMission(db, nomsAvecFormulaire(duDossier?.noms, demande.perimetre), reponsesFiches);
  // Les accès du magasin à ces sites, lus une fois : une mutuelle dont le magasin a l'accès, sans plateforme nommée, est
  // traitée comme une plateforme (version du site, ou site à apprendre ; aucune question)
  const lus = plateformes.length || mutuelles.length
    ? await sitesDuDossierPourMission(db, ownerId, { noms: { plateformes, mutuelles }, parametres, dejaPris: [], reponses: reponsesFiches }) : null;
  const complete = sf ? await procedureComplete(db, sf.id as string, {
    magasin: ownerId, plateformes, mutuelles, reponses: reponsesFiches,
    acces: (accesMagasin ?? []).map((a) => a.nom as string), logiciels: (accesMagasin ?? []).filter((a) => a.type === "logiciel").map((a) => a.nom as string),
    vente: estChoixVente(duDossier?.vente) ? duDossier!.vente as never : null, accessibles: lus?.trouves,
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
  // Lunettes et lentilles d'un même client (lib/pec-mixte.ts) : un dossier lentilles qui attend la facturation des
  // lunettes ne lance aucune demande de prise en charge ; sinon la règle de la plateforme (La norme), si elle en a une,
  // passe en tête des instructions. Sans règle : rien ne change.
  const engage = engageUnePec({ operations: sf ? operationsConnues({ id: sf.id as string, declencheur: complete?.declencheur ?? (sf.declencheur as string | null) }) : null,
    titre: sf ? titre : libre });
  const pecMixte = dossierId ? await pecMixteDeLaMission(db, ownerId, dossierId, { plateformes, mutuelles }, { regle: engage }) : null;
  if (pecMixte?.attente && engage) return { genre: "refus", message: messageAttenteLunettes(pecMixte.attente) };
  // Jamais deux factures pour un dossier (lib/double-facture.ts) : refus si une facture est déjà émise, sauf pour reprendre
  // l'envoi d'une facture déjà faite dans le logiciel (consigne en tête des instructions : pas de nouvelle facture)
  let consigneFactureFaite = "";
  if (dossierId && refaitUneFacture({ principale: operations.principale, titre })) {
    const { data: fs, error: erreurFactures } = await db.from("factures").select("numero, statut, details").eq("owner_id", ownerId).eq("dossier_id", dossierId);
    const decision = decisionDoubleFacture(erreurFactures ? null : (fs ?? []) as FactureGardee[]);
    if (decision.genre === "refus") return { genre: "refus", message: decision.message };
    if (decision.genre === "envoi_seul") {
      // L'état de l'envoi relu (lib/envoi-par-miya-serveur.ts) : jamais de double dépôt ; « À envoyer par Miya » : le dépôt
      const envoi = await gardeFactureFaite(db, ownerId, dossierId, decision.numero);
      if (envoi.genre === "refus") return { genre: "refus", message: envoi.message };
      consigneFactureFaite = envoi.consigne || decision.consigne;
    }
  }
  // Les autorisations du magasin, un seul bloc (gardeMission) : « Je m'en occupe » sur l'opération principale = pas de mission
  const garde = gardeMission(operations, parametres, autonomie, lancement?.frequence ? "planifie" : "manuel", titre);
  if (!garde.creer) {
    await creerTache(db, ownerId, { type: "autre", source: "agent", dossier_id: dossierId, titre: `${titre} : à faire par vous`, detail: garde.message ?? "" });
    if (dossierId) await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: garde.message ?? "" });
    return { genre: "refus", message: garde.message ?? "" };
  }

  await demanderSiNouveau(db, ownerId, sujetsDe({ typeMission: "executer_savoir_faire" }));
  // Sites des actions et sites complémentaires : toujours les accès de CE magasin (le même accès s'il est à lui, sinon
  // le sien du même nom) ; un accès d'un autre magasin n'est jamais donné à la mission
  const autres = new Set<string>(await accesPropresDuMagasin(db, ownerId,
    { ids: complete?.accesIds ?? [], noms: complete?.sites ?? [], principal: choix.acces.id, parametres }));
  // Les accès du magasin reliés à la plateforme et à la mutuelle (dossier et formulaire), quand la tâche peut en avoir besoin
  const dejaPris = [choix.acces.id, ...autres];
  const sitesDossier = lus && emporteSitesDuDossier({ savoirId: (sf?.id as string | undefined) ?? null, operations, versionsParSite: complete?.versionsParSite })
    ? { ...lus, ids: lus.ids.filter((id) => !dejaPris.includes(id)) }
    : null;
  for (const id of sitesDossier?.ids ?? []) autres.add(id);
  // Site du dossier qu'aucune version n'a appris, dont le magasin a l'accès : « suivez sa fiche », Miya fait l'opération elle-même
  const apprendre = sitesDossier ? await sitesAApprendrePourMission(db, complete?.nonAppris, sitesDossier.trouves, reponsesFiches) : null;
  const instant = (o.maintenant ?? new Date()).toISOString();
  const { ligne, prevue, lancement: lancementEcrit } = ligneMissionTache({
    ownerId, demande, titre, signature, accesId: choix.acces.id, autresAcces: [...autres], documentIds: duDossier?.documentIds ?? [],
    savoirFaireId: (sf?.id as string | undefined) ?? null, procedure: sf ? (complete?.procedure || String(sf.procedure ?? "")) : PROCEDURE_LIBRE,
    contexteDossier: duDossier?.contexte, autorisations: garde.consignes, methodes: methodesSansSitesAApprendre(complete?.methodes, apprendre?.sites ?? []),
    vente: estChoixVente(duDossier?.vente) ? duDossier!.vente! : null, versions: complete?.versions,
    statutGarde: garde.statut, lancement, maintenant: maintenantParis(o.maintenant), instant, reponsesEcrites: conciliees.reponses,
  });
  // Facturation d'un dossier sur une plateforme où l'opticien facture lui-même (« Qui facture sur le portail », La norme) :
  // la consigne en tête des instructions et la règle dans les données, comme pour une vente (lecture impossible : rien ne change)
  let ligneEcrite: typeof ligne | (Omit<typeof ligne, "donnees"> & { donnees: Record<string, unknown> }) = ligne;
  let reglePortail: ReglePortail | null = null;
  // Le site du dossier (plateforme, ou mutuelle en direct) : où aller, sans rien demander à l'opticien
  if (sitesDossier?.consigne) ligneEcrite = { ...ligneEcrite, instructions: instructionsAvecSitesDuDossier(ligneEcrite.instructions, sitesDossier.consigne) };
  if (dossierId && missionQuiFacture(ligne)) {
    const cartes = await chargerFacturationPortail(db);
    const regle = cartes ? regleFacturationPortail({ plateformes, mutuelles }, cartes) : null;
    // Sur la ligne déjà écrite : le bloc du site du dossier posé juste avant est gardé
    if (regle) {
      reglePortail = regle;
      ligneEcrite = { ...ligneEcrite, instructions: instructionsAvecFacturationPortail(ligneEcrite.instructions, regle),
        donnees: donneesAvecReglePortail(ligneEcrite.donnees, regle) ?? ligneEcrite.donnees };
    }
  }
  // Portail d'une mutuelle qui n'accepte pas les robots (Ociane Matmut) : ni parmi les sites de la mission, ni parmi
  // les sites à apprendre, ni réclamé à l'opticien ; la consigne dit de ne jamais l'ouvrir
  if (portailSansRobot(reglePortail)) {
    const autresMission = await autresSansPortail(db, ownerId, ligneEcrite.autres_acces_ids ?? [], reglePortail);
    if (autresMission.join() !== (ligneEcrite.autres_acces_ids ?? []).join()) ligneEcrite = { ...ligneEcrite, autres_acces_ids: autresMission };
  }
  const sitesAApprendre = (apprendre?.sites ?? []).filter((s) => !siteAApprendreDuPortail(s, reglePortail));
  const manquants = (sitesDossier?.manquants ?? []).filter((n) => !portailSansRobot(reglePortail) || !nommeLePortail(n, reglePortail));
  if (sitesAApprendre.length) {
    ligneEcrite = { ...ligneEcrite, instructions: instructionsAvecSitesAApprendre(ligneEcrite.instructions, sitesAApprendre, apprendre?.fiches),
      donnees: { ...ligneEcrite.donnees, sites_a_apprendre: sitesAApprendre } };
  }
  // Tâche à former (créatrice seule) : la consigne d'apprentissage passe en tête, et la mission le garde dans ses données
  if (aFormer) {
    ligneEcrite = { ...ligneEcrite, instructions: `${CONSIGNE_A_FORMER}\n\n${ligneEcrite.instructions}`, donnees: { ...ligneEcrite.donnees, a_former: true } };
  }
  if (consigneFactureFaite) ligneEcrite = { ...ligneEcrite, instructions: `${consigneFactureFaite}\n\n${ligneEcrite.instructions}` };
  // Lunettes et lentilles : le rappel de l'attente (mission qui ne fait pas de demande), ou la règle de la plateforme
  if (pecMixte?.attente) ligneEcrite = { ...ligneEcrite, instructions: instructionsAvecAttenteLunettes(ligneEcrite.instructions, pecMixte.attente) };
  else if (engage && pecMixte?.regle) {
    ligneEcrite = { ...ligneEcrite, instructions: instructionsAvecPecMixte(ligneEcrite.instructions, pecMixte.regle, pecMixte.situation, o.maintenant ?? new Date()),
      donnees: { ...ligneEcrite.donnees, pec_mixte: donneesPecMixte(pecMixte.regle, pecMixte.situation) } };
  }
  const enAttente = demande.mode === "attente";
  const { data, error } = await db.from("missions").insert(ligneEcrite).select("id").single();
  if (error || !data) return { genre: "refus", message: "La mission n’a pas pu être enregistrée. Réessayez dans un instant." };
  // Tâche répétée qui part dès aujourd'hui : la suivante est préparée tout de suite
  const suivant = lancementEcrit?.parti_le ? prochainJour(lancementEcrit, maintenantParis(o.maintenant)) : null;
  if (suivant) {
    await creerMissionTache(db, ownerId, demande, { le: suivant, frequence: lancement!.frequence, jour_semaine: lancement!.jour_semaine, jour_mois: lancement!.jour_mois, heure: lancement!.heure },
      { suite: true, maintenant: o.maintenant });
  }
  if (dossierId) {
    const quand = enAttente ? " Elle est enregistrée en attente : lancez-la depuis « Missions de Miya » quand vous voulez."
      : prevue ? ` ${libellePrevue(prevue)}.` : "";
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "opticien", texte: `Tâche confiée à Miya : ${titre}.${quand}` });
    // Le site du dossier que le magasin n'a pas : dit une seule fois dans la conversation
    if (manquants.length) await prevenirAccesManquants(db, ownerId, dossierId, manquants);
    await retenirReponses(db, ownerId, dossierId, demande, titre, (o.maintenant ?? new Date()).toISOString().slice(0, 10));
  }
  return { genre: "creee", missionId: data.id as string, prevue: prevue ? libellePrevue(prevue) : null };
}

/**
 * Les réponses données sont gardées dans le dossier (champs.reponses_taches), pour ne plus être redemandées, et les
 * réponses aux questions ajoutées par la créatrice sous leur clé à part (CLE_DOSSIER_QUESTIONS) : fusion, jamais de
 * remplacement des autres champs ni des autres réponses.
 */
async function retenirReponses(db: Db, ownerId: string, dossierId: string, demande: DemandeTache, titre: string, date: string) {
  const reponses = demande.reponses;
  const ajoutees = demande.questionsAjoutees ?? [];
  if (!Object.keys(reponses).length && !ajoutees.length) return;
  // Relu juste avant d'écrire, écrit seulement si le dossier n'a pas bougé (ecrireSurChampsRelus) : une saisie de
  // l'opticien ou une note de Miya faite entre-temps n'est pas effacée, et ces réponses ne sont pas perdues
  await ecrireSurChampsRelus(db, ownerId, dossierId, (lus) => {
    const champs = (lus && typeof lus === "object" ? lus : {}) as Record<string, unknown>;
    const suite: Record<string, unknown> = { ...champs };
    if (Object.keys(reponses).length) {
      const avant = (champs.reponses_taches && typeof champs.reponses_taches === "object" ? champs.reponses_taches : {}) as Record<string, unknown>;
      suite.reponses_taches = { ...avant, ...Object.fromEntries(Object.entries(reponses).map(([k, valeur]) => [k, { valeur, date }])) };
    }
    if (ajoutees.length) suite[CLE_DOSSIER_QUESTIONS] = fusionnerReponsesDossier(champs[CLE_DOSSIER_QUESTIONS], ajoutees, titre, date);
    return { maj: { champs: suite }, resultat: null };
  });
}

// ------------------------------------------------------------------ Le départ des missions prévues

type MissionPrevue = {
  id: string; owner_id: string; donnees: unknown; instructions?: unknown; dossier_id?: unknown; titre?: unknown; type?: unknown;
  /** Les sites de la mission ; absents, ils sont relus (ce magasin seulement) pour être mis à jour au départ. */
  acces_id?: unknown; autres_acces_ids?: unknown;
};

/**
 * Ce qui est revérifié au départ d'une mission prévue par formulaire (donnees.tache), comme à sa création : les
 * autorisations du magasin du jour (elles ont pu changer depuis), pour une demande de prise en charge, qu'aucune
 * n'a été envoyée entre-temps, et pour une facturation, qu'aucune facture n'a été faite (ou, faite, l'état de son
 * envoi). Rend la raison d'un arrêt, « attendre » (rien de lisible), ou le statut, le bloc d'autorisations du jour et
 * la décision pour une facture déjà faite.
 */
async function revoirAuDepart(db: Db, m: MissionPrevue, l: Lancement): Promise<{ arret: string } | { attendre: string } | { statut: "en_attente" | "a_valider"; consignes: string[]; envoi?: RepriseEnvoi }> {
  const donnees = (m.donnees ?? {}) as Record<string, unknown>;
  const sfId = typeof donnees.savoir_faire_id === "string" ? donnees.savoir_faire_id : null;
  const [{ data: mag }, sf] = await Promise.all([
    db.from("magasins").select("autonomie, parametres").eq("owner_id", m.owner_id).maybeSingle(),
    sfId ? db.from("savoir_faire").select("declencheur").eq("id", sfId).maybeSingle().then((r) => r.data) : Promise.resolve(null),
  ]);
  const operations = sfId ? operationsDuSavoir({ id: sfId, declencheur: (sf?.declencheur as string | null) ?? null })
    : { principale: null, autres: OPERATIONS.map((x) => x.id) };
  const titre = typeof m.titre === "string" ? m.titre : "";
  const garde = gardeMission(operations, (mag?.parametres as Record<string, unknown> | null) ?? null, (mag?.autonomie as string | null) ?? null,
    l.frequence ? "planifie" : "manuel", titre);
  if (!garde.creer) return { arret: garde.message ?? "" };
  const demande = ((donnees.tache ?? {}) as { demande?: DemandeTache }).demande;
  if (demande) {
    const c = concilierReponses(demande.reponses ?? {}, decisionsDuMagasin((mag?.parametres as Record<string, unknown> | null) ?? null, (mag?.autonomie as string | null) ?? null));
    if (c.refus) return { arret: c.refus };
  }
  const dossierId = typeof m.dossier_id === "string" ? m.dossier_id : null;
  if (dossierId && operations.principale === "auto.pec") {
    const { data: pecs } = await db.from("prises_en_charge").select("statut, numero_pec, organisme")
      .eq("owner_id", m.owner_id).eq("dossier_id", dossierId).order("created_at", { ascending: false });
    const envoyee = pecDejaEnvoyee(pecs ?? []);
    if (envoyee) return { arret: messagePecDejaEnvoyee(envoyee) };
  }
  // Jamais deux factures pour un dossier, relu au départ comme à la création (creerMissionTache) : une facture faite
  // depuis arrête la mission ; une facture déjà faite à envoyer met la consigne d'envoi seul en tête (avec le dépôt, ou
  // sans), d'après l'état de l'envoi du jour (jamais de double dépôt). Lecture impossible : elle ne part pas maintenant
  // et reste prévue (le passage suivant réessaie), jamais à l'aveugle ni arrêtée pour une panne.
  if (dossierId && refaitUneFacture({ principale: operations.principale, titre })) {
    const { data: fs, error: erreurFactures } = await db.from("factures").select("numero, statut, details").eq("owner_id", m.owner_id).eq("dossier_id", dossierId);
    if (erreurFactures) return { attendre: "factures illisibles" };
    const decision = decisionDoubleFacture((fs ?? []) as FactureGardee[]);
    if (decision.genre === "refus") return { arret: decision.message };
    if (decision.genre === "envoi_seul") {
      const faite = await gardeFactureFaite(db, m.owner_id, dossierId, decision.numero, m.id);
      if (faite.genre === "refus") return faite.illisible ? { attendre: faite.message } : { arret: faite.message };
      return { statut: garde.statut, consignes: garde.consignes, envoi: faite.envoi };
    }
  }
  return { statut: garde.statut, consignes: garde.consignes };
}

type RepriseEnvoi = import("@/lib/envoi-par-miya").RepriseEnvoi;

/**
 * Facture déjà faite (decisionDoubleFacture : envoi seul) : l'état de son envoi décide (gardeEnvoiSeul,
 * lib/envoi-par-miya-serveur.ts ; `depart` : la mission prévue qui part, pas une autre mission). Refus (Miya dit l'avoir
 * déposée, une de ses missions s'en occupe, accès manquant…), ou la décision et la consigne à mettre en tête (avec le
 * dépôt pour une facture « À envoyer par Miya »).
 */
async function gardeFactureFaite(db: Db, ownerId: string, dossierId: string, numero: string, depart?: string): Promise<{ genre: "refus"; message: string; illisible?: true } | { genre: "envoi"; envoi: RepriseEnvoi; consigne: string }> {
  const { gardeEnvoiSeul } = await import("@/lib/envoi-par-miya-serveur");
  const { consigneFactureFaite } = await import("@/lib/envoi-par-miya");
  const envoi = await gardeEnvoiSeul(db, ownerId, dossierId, numero, { depart });
  if (envoi.genre === "refus") return envoi;
  return { genre: "envoi", envoi, consigne: consigneFactureFaite(envoi) };
}

/**
 * Fait partir une mission prévue : « en attente » (ou « à valider » si le magasin veut valider d'abord), marquée
 * partie, puis la suivante d'une tâche répétée est préparée, à un jour à venir. Pour une mission créée par
 * formulaire, les autorisations et l'état du dossier sont relus ce jour-là : le bloc d'autorisations des
 * instructions est réécrit, et si le magasin ne permet plus la tâche, elle est arrêtée (tâche « à faire par vous »).
 * « feuVert » : l'opticien la lance lui-même (« Lancer maintenant »). Le statut lu est revérifié : deux passages
 * simultanés n'en font qu'un. Rend vrai si la mission est partie.
 */
export async function demarrerPrevue(db: Db, m: MissionPrevue, quand = new Date(), o: { feuVert?: boolean } = {}): Promise<boolean> {
  const l = lireLancement(m.donnees);
  if (!l || l.parti_le) return false;
  const base = (m.donnees ?? {}) as Record<string, unknown>;
  // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : une demande de prise en charge ne part
  // pas, même au feu vert de l'opticien ; elle reste prévue et partira au premier passage après le déblocage
  if (typeof m.dossier_id === "string" && await demandeEnAttenteDesLunettes(db, m)) return false;
  const parFormulaire = !!(base.tache && typeof base.tache === "object");
  const revue = parFormulaire ? await revoirAuDepart(db, m, l) : null;
  // Rien n'a pu être vérifié (factures illisibles) : elle reste prévue, rien n'est écrit, le passage suivant réessaie
  if (revue && "attendre" in revue) return false;
  if (revue && "arret" in revue) {
    // Le magasin ne permet plus cette tâche (ou la demande est déjà partie) : rien ne part, l'opticien est prévenu
    const { data: arretee } = await db.from("missions").update({
      statut: "annulee", resultat: { raison: revue.arret }, updated_at: quand.toISOString(),
    }).eq("id", m.id).eq("owner_id", m.owner_id).eq("statut", "a_valider").select("id").maybeSingle();
    if (arretee) {
      const dossierId = typeof m.dossier_id === "string" ? m.dossier_id : null;
      const titre = typeof m.titre === "string" && m.titre ? m.titre : "Tâche prévue";
      await creerTache(db, m.owner_id, { type: "autre", source: "agent", dossier_id: dossierId, titre: `${titre} : à faire par vous`, detail: revue.arret });
      if (dossierId) await db.from("observations").insert({ owner_id: m.owner_id, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: revue.arret });
    }
    return false;
  }
  const valider = !o.feuVert && (l.apres === "a_valider" || revue?.statut === "a_valider");
  const lancement = { ...l, ...(o.feuVert ? { apres: "en_attente" as const } : {}), parti_le: quand.toISOString() };
  // Facturation d'un dossier sur une plateforme où l'opticien facture lui-même : le réglage du jour est relu au départ
  // (sans effet s'il l'a déjà été, ou si la lecture échoue)
  const lues = typeof m.instructions === "string" ? m.instructions : null;
  const portail = typeof m.dossier_id === "string" && typeof m.type === "string"
    ? await repriseAvecFacturationPortail(db, m.owner_id, {
      type: m.type, titre: typeof m.titre === "string" ? m.titre : null, donnees: m.donnees, instructions: lues, dossier_id: m.dossier_id,
    }, lues)
    : null;
  const donnees: Record<string, unknown> = { ...(portail?.donnees ?? base), lancement };
  const instructionsDuJour = portail ? portail.instructions : lues;
  const instructionsRevues = revue && typeof instructionsDuJour === "string" ? remplacerAutorisations(instructionsDuJour, revue.consignes)
    : instructionsDuJour !== lues ? instructionsDuJour : null;
  // Facture déjà faite (revoirAuDepart) : la consigne d'envoi seul en tête, une seule fois (jamais une nouvelle facture)
  const { instructionsALaReprise } = await import("@/lib/envoi-par-miya");
  const instructions = revue?.envoi ? instructionsALaReprise(revue.envoi, instructionsRevues ?? lues) : instructionsRevues;
  // Les sites que sa tâche donne au magasin le jour du départ la rejoignent (comme relancerMission) ; rien n'est retiré,
  // lecture impossible : ils restent tels quels
  const sitesLus = m.autres_acces_ids !== undefined ? m
    : (await db.from("missions").select("type, titre, acces_id, autres_acces_ids").eq("id", m.id).eq("owner_id", m.owner_id).maybeSingle()).data;
  const sites = sitesLus ? await sitesAJourALaReprise(db, m.owner_id, {
    type: m.type ?? sitesLus.type, titre: m.titre ?? sitesLus.titre, donnees, dossier_id: m.dossier_id,
    acces_id: sitesLus.acces_id, autres_acces_ids: sitesLus.autres_acces_ids,
  }) : {};
  const { data: partie } = await db.from("missions").update({
    statut: valider ? "a_valider" : "en_attente", donnees, ...(instructions !== null ? { instructions } : {}), ...sites, updated_at: quand.toISOString(),
  }).eq("id", m.id).eq("owner_id", m.owner_id).eq("statut", "a_valider").select("id").maybeSingle();
  if (!partie) return false;
  const suivant = prochainJour(l, maintenantParis(quand));
  const demande = ((donnees.tache ?? {}) as { demande?: DemandeTache }).demande;
  if (suivant && demande) {
    await creerMissionTache(db, m.owner_id, demande, { le: suivant, frequence: l.frequence, jour_semaine: l.jour_semaine, jour_mois: l.jour_mois, heure: l.heure },
      { suite: true, maintenant: quand });
  }
  return true;
}

/** La mission prévue peut-elle demander une prise en charge, sur un dossier lentilles qui attend les lunettes ? */
async function demandeEnAttenteDesLunettes(db: Db, m: MissionPrevue): Promise<boolean> {
  const donnees = (m.donnees ?? {}) as Record<string, unknown>;
  const sfId = typeof donnees.savoir_faire_id === "string" ? donnees.savoir_faire_id : null;
  const parType = typeof m.type === "string" ? operationDuType(m.type) : null;
  const operations = sfId ? operationsConnues({ id: sfId }) : parType ? { principale: parType, autres: [] } : null;
  if (!engageUnePec({ operations, titre: typeof m.titre === "string" ? m.titre : "" })) return false;
  return !!(await lireAttenteLunettes(db, m.owner_id, m.dossier_id as string));
}

/** Passage horaire : les missions prévues dont le jour est venu partent. Rend le nombre de missions parties. */
export async function lancerMissionsPrevues(admin: Db, quand = new Date()): Promise<number> {
  const maintenant = maintenantParis(quand);
  const { data } = await admin.from("missions").select("id, owner_id, statut, type, donnees, journal, instructions, dossier_id, titre, acces_id, autres_acces_ids")
    .eq("statut", "a_valider").not("donnees->lancement", "is", null).order("created_at").limit(500);
  let parties = 0;
  for (const m of data ?? []) {
    if (!aLancer(m, maintenant)) continue;
    if (await demarrerPrevue(admin, { id: m.id as string, owner_id: m.owner_id as string, donnees: m.donnees, instructions: m.instructions,
      dossier_id: m.dossier_id, titre: m.titre, type: m.type, acces_id: m.acces_id, autres_acces_ids: m.autres_acces_ids ?? [] }, quand)) parties++;
  }
  return parties;
}
