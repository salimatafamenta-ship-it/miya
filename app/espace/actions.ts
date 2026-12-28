"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { appelerClaude, executerAgent, fichierDepuisFile, traiterDepot, type Resultat } from "@/lib/agents/run";
import { z as zod } from "zod";
import { getAgent } from "@/lib/agents/definitions";
import { reagirAuCommentaire } from "@/lib/agents/commentaire";
import { chiffrer, dechiffrer } from "@/lib/crypto";
import { envoyerEmail, releverEmails, testerImap } from "@/lib/mail";
import { missionDepuisSavoir, procedureComplete } from "@/lib/savoirs";
import { chercherAcces, missionEnCoursDuDossier, rangerDocumentDetail } from "@/lib/missions";
import { equipementIndique, sujetDuDepot } from "@/lib/nom-document";
import { messageAccesManquant, siteNomme } from "@/lib/versions-action";
import { detailsApresEnvoi } from "@/lib/envoi-pec";
import { etapeCommandee, ligneAccord } from "@/lib/accord-pec";
import { estUneReprise, instructionsDeReprise } from "@/lib/reprise-mission";
import { identiteDansParametres } from "@/lib/identite-magasin";
import { reglagesEnClair, reponsesDepuis } from "@/lib/inscription";
import { catalogueInscription } from "@/lib/inscription-serveur";
import { verifierOperationVente } from "@/lib/vente-garde";
import { valideFactureSansTiersPayant } from "@/lib/vente-suivi";
import { reprendreSiDocument } from "@/lib/attente";
import { CONDITIONS_VENTE, CONSIGNE_SANS_ENVOI, COUVERTURES, consigneDebut, ficheSansEnvoi, MODE_SANS_ENVOI, RESPONSABLES_VERRES, TYPES_OPTIQUES, champsDepuisFiche, consigneCommande, ligneCorrection, lignesFiche, lireFiche, lireVente, modeDeVente, pieceRangee, sansVides, suiteDeVente, titreDeVente, TYPES_PIECE_VENTE } from "@/lib/vente";
import { autorisationsDuChoix, autorisationsSansEnvoi, blocAutorisationsVente, brouillonPourMagasin, choixPourMagasin, consigneApresAccord, consignesDuDepart, etapeDuChoix, etapeDuDepart, lireChoix, lireDepart, nomDuChoix, optionsMissionVente, refusAcces, type CibleDepart, type LigneBrouillon, type LignePoint } from "@/lib/departs";
import { operationsDuSavoir } from "@/lib/garde-mission";
import { lignesDeparts } from "@/lib/departs-serveur";
import { libelleOperation } from "@/lib/autorisations";
import { ecartsHabitudes, habitudesVente } from "@/lib/vente-habitudes";
import { lireLigneLot, type ResultatLigne } from "@/lib/vente-lot";
import { lignesQuestionsAjoutees, lireReponsesAjoutees, pagesDeLaVente } from "@/lib/formulaire-vente";
import { nomsDuDossier } from "@/lib/contexte-dossier";
import { attenteLunettes, identiteDuDossier, messageAttenteLunettes, naissanceDuDossier } from "@/lib/pec-mixte";
import { planVenteMixte, type PlanVenteMixte } from "@/lib/pec-mixte-lecture";
import { departVenteEnClair, lancementDeDebut, libellePrevue, maintenantParis } from "@/lib/tache-lancement";
import { venteRegleePubliee } from "@/lib/formulaire-vente-serveur";
import { cleExigence, combinerPlans, conditionsManquantes, departDansParcours, DOCS_DEPART, exigencesPoints, facultativesPoints, INFOS_DEPART, instantaneProcessus, pointSchema, type Methode, type PointDepart, type TacheProcessus } from "@/lib/points-depart";
import { conditionInformation, lectureTolerante, reglagesSchema, repartirReglages } from "@/lib/departs-createur";
import { DEPART_VENTE, ETAPES, ETAPE_LIBELLE, TYPES_DOSSIER, entreeAgentVente } from "@/lib/dossiers";
import { questionDuRobot } from "@/lib/question-robot";
import { estTypeAcces, type TypeAcces } from "@/lib/categories-acces";
import { depuisQuestionnaire, trouverSujet, type Connaissances } from "@/lib/connaissances-serveur";
import { chargerDefautsPlateformes } from "@/lib/cartes-plateformes";
import type { Question } from "@/lib/questionnaire";
import { DECLENCHEURS, etapesAEnregistrer, etapesDe, procedureDepuisEtapes, sitesComplementairesDe, type Etape } from "@/lib/taches-miya";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { configurationEntrainement, creerPlanRecherche, entrainementAutorise, lireEntrainement, planifierTestTache, sessionEntrainement } from "@/lib/procedures/entrainement";
import { messageGardeFou, parentsDe, verifierEtapes, type Noeud } from "@/lib/taches-graphe";
import { accesAUtiliser, accesDeLaFiche } from "@/lib/versions-action";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { creerTache, fermerTachesDeMission } from "@/lib/taches-ecriture";
import { regleeDite } from "@/lib/fiche-dossier";
import { champsAvecEtapeChangee, completerFormulaire, lireDelaiDepart, MESSAGE_MIYA_AU_TRAVAIL, messageMissionsEnAttente, pasAvantDe, MISSIONS_NON_COMMENCEES, noteChangement, pieceDejaLa, raisonRemplacement, repartirMissions, tacheAConfirmer, MESSAGE_TACHE_A_CONFIRMER, titreApresChangement } from "@/lib/changer-tache";
import { lireDossierAChanger, refusOperationSurDossier, type DossierLu } from "@/lib/changer-tache-serveur";
import { champsAvecFaitsDuMoment } from "@/lib/etape-manuelle";
import { faitsPourEtapeManuelle } from "@/lib/etape-manuelle-serveur";
import { champsPourDuplicata, texteDossierDuplique } from "@/lib/dossier-duplique";
import { pagesVisibles } from "@/lib/vente-formulaire";
import { CLE_SAISIES, appliquerSaisies, saisiesDeLaVente, valeurAffichee, venteAuFormat, type ChampDossier } from "@/lib/champs-dossier";
import { lireChampsDossier } from "@/lib/champs-dossier-serveur";
import { CLE_DATE_DEPOT } from "@/lib/date-depot";
import { reporterDateDepotTapee } from "@/lib/facturer-chaine-serveur";
import { valeursReprises } from "@/lib/detail-dossier";
import { reprendreDocumentsAPart } from "@/lib/envoi-direct-serveur";

export type EtatAgent = Resultat | null;
const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

// ---------------------------------------------------------------- Agents
export async function lancerAgent(_: EtatAgent, form: FormData): Promise<EtatAgent> {
  const { supabase, user } = await requireUser();
  const agent = getAgent(txt(form, "agent_id"));
  if (!agent) return { ok: false, agentId: "", error: "Assistant inconnu." };
  const input = Object.fromEntries(agent.champs.map((c) => [c.name, txt(form, c.name)]));
  return executerAgent(supabase, user.id, agent.id, input, await fichiersDuFormulaire(form));
}

/** Dépôt libre sur le tableau de bord : Claude choisit l'assistant. */
export async function deposer(_: EtatAgent, form: FormData): Promise<EtatAgent> {
  const { supabase, user } = await requireUser();
  const fichiers = await fichiersDuFormulaire(form);
  const texte = txt(form, "texte");
  if (!fichiers.length && !texte) return { ok: false, agentId: "", error: "Déposez un document ou écrivez votre demande." };
  const res = await traiterDepot(supabase, user.id, texte, fichiers);
  revalidatePath("/espace");
  return res;
}

/** Tous les documents envoyés d'un coup (ordonnance + carte mutuelle + devis…). */
async function fichiersDuFormulaire(form: FormData) {
  const tous = await Promise.all(form.getAll("fichier").map((f) => fichierDepuisFile(f as File)));
  return tous.filter((f): f is NonNullable<typeof f> => !!f);
}

/** Pièces jointes du formulaire avec leur type choisi par l'opticien (même ordre que les fichiers). */
function piecesDuFormulaire(form: FormData, champ: string) {
  const types = form.getAll(`${champ}_type`).map(String);
  return form.getAll(champ).flatMap((f, i) =>
    typeof f === "string" || f.size === 0 ? [] : [{ fichier: f as File, type: types[i] || "Autre" }]);
}

/**
 * Range toutes les pièces dans le dossier. L'ordonnance est temporaire : supprimée une fois scannée
 * dans le logiciel du magasin, sinon gardée 5 jours avec une alerte (voir ordonnancesTemporaires).
 */
async function rangerPieces(supabase: Db, ownerId: string, dossierId: string, pieces: ReturnType<typeof piecesDuFormulaire>) {
  const ids: string[] = [], noms: string[] = [];
  let traitees = 0;
  for (const p of pieces) {
    // Nom clair d'après le type choisi (« MARTIN SOPHIE ORDOS LUNETTES 2026.jpg ») ; le nom du fichier reste dans nom_origine.
    // « Autre » : ce que le nom du fichier affirme (« Facture_5409.pdf » reste une facture), sinon DOCUMENT.
    // Un fichier identique déjà dans le dossier n'est pas recréé : le message le dit (« déjà dans le dossier ») ; redéposé
    // sous un autre type choisi, il prend ce type (« type corrigé »).
    const doc = await rangerDocumentDetail(supabase, ownerId, dossierId,
      { nom: p.fichier.name, type: p.fichier.type || "application/octet-stream", contenu: Buffer.from(await p.fichier.arrayBuffer()) },
      "scan", p.type === "Ordonnance", { sujet: sujetDuDepot(p.type, p.fichier.name), equipement: equipementIndique(p.type, p.fichier.name), corriger: p.type !== "Autre" });
    if (!doc) continue;
    traitees++;
    if (ids.includes(doc.id)) continue;
    ids.push(doc.id); noms.push(doc.corrige ? `${doc.nom} (déjà dans le dossier, type corrigé)` : doc.existant ? `${doc.nom} (déjà dans le dossier)` : doc.nom);
  }
  return { ids, noms, echecs: pieces.length - traitees };
}

async function lireRun(runId: string) {
  const { supabase, user } = await requireUser();
  const { data: run } = await supabase.from("agent_runs").select("agent_id, output, dossier_id").eq("id", runId).single();
  if (!run?.output) throw new Error("Résultat introuvable.");
  return { supabase, user, output: run.output as Record<string, unknown>, dossierId: run.dossier_id as string | null };
}

/** Trace dans le journal du dossier une action validée par l'opticien. */
async function noter(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], dossierId: string | null, texte: string, auteur: "ia" | "opticien" = "opticien") {
  if (!dossierId) return;
  await supabase.from("observations").insert({ dossier_id: dossierId, auteur, texte });
  await supabase.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", dossierId);
}

// ---------------------------------------------------------------- Dossiers
export type EtatVente = { erreur?: string; ligne?: ResultatLigne } | null;

/**
 * Nouvelle vente : crée le dossier (+ sous-dossier lentilles si coché), joint les pièces, enregistre chaque champ
 * des six rubriques et, selon le bouton choisi, confie la suite à Miya. Le contrat des champs et des boutons est
 * écrit dans docs/nouvelle-vente-processus.md. L'ordonnance n'est jamais conservée : l'agent la lit puis l'oublie.
 * Mode « Plusieurs dossiers » (champs lot et lot_ligne) : aucune redirection, la réponse dit ce qui est arrivé à la ligne.
 * « Changer de tâche » (champ dossier_id) : les mêmes contrôles et la même suite, sur ce dossier du magasin au lieu
 * d'un nouveau dossier (voir changerTacheDuDossier).
 */
export async function lancerVente(_: EtatVente, form: FormData): Promise<EtatVente> {
  const { supabase, user } = await requireUser();
  // Documents trop lourds pour l'hébergeur, déposés à part par le navigateur : repris à leur place avant tout le reste
  const aPart = await reprendreDocumentsAPart(supabase, user.id, form);
  if (aPart.erreur) return { erreur: aPart.erreur };
  const lot = lireLigneLot(form);
  if (lot && "erreur" in lot) return { erreur: lot.erreur };
  // Tâche choisie par Miya d'après la conversation : rien ne part tant que l'opticien ne l'a pas confirmée
  if (tacheAConfirmer(form, modeDeVente(form))) return { erreur: MESSAGE_TACHE_A_CONFIRMER };
  let changement: DossierLu | null = null;
  if (txt(form, "dossier_id")) {
    if (lot) return { erreur: "Un changement de tâche se fait dossier par dossier." };
    changement = await lireDossierAChanger(supabase, user.id, txt(form, "dossier_id"));
    if (!changement) return { erreur: "Ce dossier n’existe plus, n’est pas à votre magasin ou est à la corbeille." };
    if (changement.auTravail.length) return { erreur: MESSAGE_MIYA_AU_TRAVAIL };
    // Une mission qui attend une réponse, un document, une validation ou du budget reprendrait avec l'ancienne tâche
    if (changement.enAttente.length) return { erreur: messageMissionsEnAttente(changement.enAttente.map((m) => m.titre)) };
    // Ce que le dossier sait et que l'écran n'a pas présenté pour ce départ est gardé (rien ne se perd)
    completerFormulaire(form, changement.valeurs, pagesVisibles({ choix: txt(form, "choix") }));
  }
  const fin = await creerVente(supabase, user.id, form, lot, changement);
  if (lot) {
    const venteId = txt(form, "vente_id");
    return { ligne: "erreur" in fin ? { numero: lot.ligne, venteId, etat: "erreur", message: fin.erreur }
      : { numero: lot.ligne, venteId, etat: fin.deja ? "deja_cree" : "cree", dossierId: fin.dossierId, missionId: fin.missionId, message: fin.message, ...(fin.incomplet ? { incomplet: true } : {}) } };
  }
  if ("erreur" in fin) return { erreur: fin.erreur };
  redirect(fin.aller);
}

type FinVente = { erreur: string } | { dossierId: string; missionId?: string; message: string; aller: string; deja?: boolean; incomplet?: boolean };

async function creerVente(supabase: Db, ownerId: string, form: FormData, lot: { lot: string; ligne: number } | null, changement: DossierLu | null = null): Promise<FinVente> {
  const mode = modeDeVente(form);
  if (!mode) return { erreur: "Choisissez comment enregistrer la vente." };
  const lueFiche = lireFiche(form);
  if (!lueFiche.fiche) return { erreur: lueFiche.erreur };
  const fiche = lueFiche.fiche;
  // Changement de tâche : le dossier garde son nom, sauf si l'opticien a corrigé le nom ou le prénom du client
  const titre = changement ? titreApresChangement(changement.dossier.titre, changement.valeurs, fiche.client, titreDeVente(txt(form, "titre"), fiche))
    : titreDeVente(txt(form, "titre"), fiche);
  if (!titre) return { erreur: "Indiquez le nom du client." };
  const lue = lireVente(form);
  if (!lue.vente) return { erreur: lue.erreur };
  const vente = lue.vente;
  // Questions ajoutées par la créatrice (« Nouvelle vente » publiée) : réponses nettoyées, une question requise
  // affichée pour cette vente bloque l'envoi. Sans version publiée : aucune, rien ne change.
  const ajouts = lireReponsesAjoutees(form, await venteRegleePubliee({ pourOpticien: false }), pagesDeLaVente(txt(form, "choix")));
  if ("erreur" in ajouts) return { erreur: ajouts.erreur };
  const questionsAjoutees = ajouts.reponses;
  const type = vente.typeOptique === TYPES_OPTIQUES[2] ? "Renouvellement adapté (RA)"
    : vente.typeOptique === TYPES_OPTIQUES[1] ? "Dérogation" : vente.equipement;
  // « Où en est le dossier ? » : la même liste que l'écran (choixPourMagasin), lignes de la créatrice comprises.
  // Un départ publié par la créatrice arrive comme « point:<id> » ; l'ancien champ « points » reste accepté.
  const lignesPoints = await lignesDeparts();
  const proposes = choixPourMagasin(lignesPoints, ownerId);
  const saisi = lireChoix(txt(form, "choix"));
  const identifiants = [...new Set([...form.getAll("points").map(String), ...(saisi.point ? [saisi.point] : [])])].sort();
  if (identifiants.length > 10) return { erreur: "Sélectionnez au plus dix points de départ." };
  // Seulement les départs publiés que la liste propose à ce magasin (actifs, visibles, pour une nouvelle vente)
  const points = proposes.flatMap((c) => (c.point && identifiants.includes(c.point) ? lignesPoints.filter((l) => l.id === c.point) : [])) as unknown as PointDepart[];
  const parcours = points.length > 0;
  if (identifiants.length !== points.length) return { erreur: "Vérifiez les points de départ sélectionnés." };
  // Un des sept choix, ou les anciens champs (depart, points) toujours acceptés
  const lu = lireDepart({ choix: saisi.choix, depart: txt(form, "depart"), points: points.length, commandePartie: txt(form, "commande_partie") },
    { equipement: vente.equipement, ra: vente.typeOptique === TYPES_OPTIQUES[2], derogation: vente.typeOptique === TYPES_OPTIQUES[1], sansMutuelle: vente.couverture === COUVERTURES[3] });
  if ("erreur" in lu) return { erreur: lu.erreur };
  const choisi = "choix" in lu ? lu : null;
  const cible = choisi?.cible ?? null;
  const propose = choisi ? proposes.find((c) => c.id === choisi.choix.id) : undefined;
  // Un choix retiré, réservé à « Dossier existant » ou à d'autres magasins n'est plus proposé : il n'est pas accepté non plus
  const reponse = choisi?.commandePartie === false ? "non" : "oui";
  if (choisi && (!propose?.disponible || (propose.commandePartie && !propose.commandePartie[reponse]))) {
    return { erreur: "Ce point de départ n’est plus proposé pour votre magasin : rechargez « Nouvelle vente » et choisissez-en un autre." };
  }
  const depart = cible?.depart ? DEPART_VENTE.find((d) => d.id === cible.depart) ?? null : null;
  // La ligne reliée au choix (choix 3, 4, 5 et 7), telle que la créatrice l'a réglée dans « Points de départ »
  const brouillon: LignePoint | null = cible?.point ? lignesPoints.find((l) => l.id === cible.point && brouillonPourMagasin(l, ownerId)) ?? null : null;
  // Étape du dossier : celle réglée sur le départ, sinon celle du choix (ou « Processus en cours » pour un départ publié)
  const etapeEntree = parcours ? etapeDuDepart(points.find((p) => etapeDuDepart(p, "") !== ""), "processus")
    : choisi ? etapeDuDepart(brouillon, etapeDuChoix(choisi.choix.id, { commandePartie: choisi.commandePartie })) : "processus";
  const nomDepart = parcours ? points.map((p) => p.nom).join(" · ")
    : choisi?.origine === "ancien" && depart ? depart.label
    : nomDuChoix(propose?.label ?? choisi?.choix.label ?? "", { ra: cible?.depart === "ra", commandePartie: choisi?.commandePartie });
  const v = Object.fromEntries(["telephone", "mutuelle", "plateforme", "od", "og", "transition", "couleur", "notes"]
    .map((k) => [k, txt(form, k)]));
  // Lunettes et lentilles d'un même client (lib/pec-mixte.ts), selon la fiche de la plateforme dans La norme : une seule
  // demande mixte (un seul dossier), un sous-dossier lentilles qui attend la facturation des lunettes, ou des lentilles
  // liées au dossier lunettes du client dont la demande n'est pas encore facturée. Sans règle de la plateforme, ou
  // « À confirmer » : exactement comme avant. Changement de tâche : comme avant, sauf un dossier déjà mixte (sans
  // sous-dossier lentilles), qui suit la règle du jour au lieu de recevoir un sous-dossier d'office.
  const dejaMixte = !!changement && (changement.dossier.champs?.vente as { mixte?: unknown } | undefined)?.mixte === true && !changement.sousLentilles;
  const planLu: PlanVenteMixte = changement && !dejaMixte ? { decision: "comme_avant", regle: null }
    : await planVenteMixte(supabase, ownerId, {
      noms: nomsDuDossier({ mutuelle: v.mutuelle, vente: { plateforme: v.plateforme, fiche } }), equipement: vente.equipement,
      avecLentilles: !!vente.avecLentilles, titre, naissance: naissanceDuDossier({ vente: { fiche } }) || undefined, maintenant: new Date(),
      // Fiche client du logiciel et téléphone : distinguent deux clients du même nom
      identite: identiteDuDossier({ vente: { fiche } }),
    });
  const planMixte: PlanVenteMixte = changement && planLu.decision === "lentilles_en_attente" ? { decision: "comme_avant", regle: planLu.regle } : planLu;
  const mixte = planMixte.decision === "mixte";
  const pieces = piecesDuFormulaire(form, "pieces");
  const lentilles = vente.avecLentilles ? piecesDuFormulaire(form, "ordonnance_lentilles").map((p) => ({ ...p, type: mixte ? "Ordonnance lentilles" : "Ordonnance" })) : [];
  if (vente.avecLentilles) pieces.push(...piecesDuFormulaire(form, "ordonnance_lunettes").map((p) => ({ ...p, type: mixte ? "Ordonnance lunettes" : "Ordonnance" })));
  // Équipement mixte : l'ordonnance lentilles est rangée dans le même dossier que celle des lunettes
  if (mixte) pieces.push(...lentilles.splice(0));
  // Toute ordonnance (lunettes, lentilles, d'origine) est rangée comme ordonnance temporaire, sa précision devant le nom
  for (const p of pieces) {
    if (![...TYPES_PIECE_VENTE, ...DOCS_DEPART].some((t) => t === p.type)) p.type = "Autre"; // une pièce non reconnue reste à classer
    const r = pieceRangee(p.type);
    if (r.type === "Ordonnance" && r.prefixe) p.fichier = new File([p.fichier], `${r.prefixe} - ${p.fichier.name}`, { type: p.fichier.type });
    p.type = r.type;
  }
  // Ce que demande le départ : les départs publiés choisis, ou la ligne reliée au choix (niveaux réglés par la créatrice)
  const departsExigences = parcours ? points : brouillon ? [brouillon] : [];
  const exigences = exigencesPoints(departsExigences, vente);
  const facultatives = facultativesPoints(departsExigences, vente);
  for (const nom of [...exigences.documents, ...facultatives.documents]) {
    const fichier = form.get(cleExigence("document", nom));
    if (fichier instanceof File && fichier.size > 0) pieces.push({ type: nom, fichier });
  }
  const valeurInfo = (nom: string) => (INFOS_DEPART.some((cle) => cle === nom) ? v[nom] : txt(form, cleExigence("information", nom)).slice(0, 1000));
  const informations = Object.fromEntries([
    ...exigences.informations.map((nom) => [nom, valeurInfo(nom)]),
    ...facultatives.informations.flatMap((nom) => (valeurInfo(nom) ? [[nom, valeurInfo(nom)]] : [])),
  ]);
  const manqueInfos = exigences.informations.filter((nom) => !informations[nom] || (nom === "plateforme" && informations[nom] === "Je ne sais pas"));
  // Changement de tâche : une pièce déjà rangée dans le dossier compte (rien n'est à redéposer)
  const manqueDocs = exigences.documents.filter((nom) => !pieces.some((piece) => piece.type === nom) && !(changement && pieceDejaLa(nom, changement.typesPieces)));
  if (manqueInfos.length || manqueDocs.length) return { erreur: `Éléments nécessaires : ${[...manqueInfos, ...manqueDocs].join(", ")}.` };
  const incompatible = conditionsManquantes(departsExigences as Pick<PointDepart, "nom" | "condition_information">[], informations);
  if (incompatible.length) return { erreur: `Conditions de départ non remplies : ${incompatible.join(", ")}.` };
  let processus = null;
  if (parcours) {
    const [{ data: catalogue, error: erreurCatalogue }, { data: methodes, error: erreurMethodes }, { data: acces, error: erreurAcces }] = await Promise.all([
      supabase.from("savoir_faire").select("id, titre, site, declencheur, procedure, etapes, updated_at, owner_id, publie").eq("statut", "valide"),
      supabase.from("methodes_competences").select("*"),
      supabase.from("acces").select("nom").eq("owner_id", ownerId),
    ]);
    if (erreurCatalogue || erreurMethodes || erreurAcces) return { erreur: "Impossible de vérifier le processus et les accès du magasin." };
    const plans = [];
    for (const point of points) {
      const tache = catalogue?.find((t) => t.id === point.processus_id && (t.owner_id === ownerId || t.publie));
      if (!tache) return { erreur: "Un processus associé aux points de départ n’est plus disponible." };
      plans.push(instantaneProcessus(tache as TacheProcessus, catalogue as TacheProcessus[], (methodes ?? []) as Methode[],
        (acces ?? []).map((a) => a.nom as string), ownerId, vente, informations, point.deja_realise ?? ""));
    }
    processus = { plan: combinerPlans(plans.map((p) => p.plan), nomDepart), indisponibles: [...new Set(plans.flatMap((p) => p.indisponibles))] };
  }

  // Réglages du magasin : habitudes reprises (exceptions de cette vente) et autorisations opération par opération
  const { data: magasin } = await supabase.from("magasins").select("parametres, autonomie").eq("owner_id", ownerId).maybeSingle();
  const parametres = (magasin?.parametres ?? {}) as Record<string, unknown>;
  const habitudes = habitudesVente(parametres);
  const exceptions = ecartsHabitudes(habitudes, vente, fiche, { responsable: !!txt(form, "responsable_verres") });
  const responsable = vente.commande?.responsable;
  const autorisations = choisi ? autorisationsDuChoix(choisi.choix.id, {
    equipement: vente.equipement, commande: responsable === RESPONSABLES_VERRES[0] ? "miya" : responsable ? "opticien" : null,
    commandePartie: choisi.commandePartie, derogation: vente.typeOptique === TYPES_OPTIQUES[1],
    suites: fiche.apresAccord.suites, validerAvantEnvoi: fiche.exceptions.validerAvantEnvoi,
    // Parcours relié par la créatrice à la ligne du choix : ses opérations, s'il n'est pas celui prévu pour ce choix
    parcoursLance: cible?.point && brouillon?.processus_id
      ? { id: brouillon.processus_id, operations: operationsDuSavoir({ id: brouillon.processus_id }) } : null,
  }, parametres, magasin?.autonomie as string | null | undefined) : null;
  const lancer = mode !== "brouillon";
  // « Préparer sans envoyer », ou opération principale réglée sur « Je m'en occupe » : rien ne part
  const sansEnvoi = lancer && (mode === "preparer" || !!autorisations?.preparerSeulement);
  // Sans envoi, aucune ligne ne dit « Miya le fait seule » : ni dans la mission, ni dans le dossier
  const lignesAut = autorisations ? autorisationsSansEnvoi(autorisations.lignes, sansEnvoi) : null;

  // Avant de créer quoi que ce soit : le parcours à suivre existe-t-il pour ce magasin, avec son accès ?
  let regle: RegleVente | null = null;
  if (lancer && cible && suiteDeVente(vente, { lancer, parcours, echecsDocuments: 0 }).suite === "mission") {
    const r = await regleDuDepart(supabase, ownerId, cible, brouillon);
    if (r.erreur) return { erreur: r.erreur };
    regle = r.regle;
  }

  const id = txt(form, "vente_id");
  if (!zod.string().uuid().safeParse(id).success) return { erreur: "Rechargez Nouvelle vente avant de créer le dossier." };
  // Changement de tâche, avant toute écriture : pas de seconde facture, pas de nouvelle demande si un dépôt est à vérifier
  if (changement && lancer && !sansEnvoi) {
    const operation = autorisations?.principale?.operation
      ?? (regle ? operationsDuSavoir({ id: regle.id }).principale : depart ? operationsDuSavoir({ declencheur: depart.id }).principale : null);
    const refus = await refusOperationSurDossier(supabase, ownerId, changement.dossier.id, operation);
    if (refus) return { erreur: refus };
  }
  const instantane = {
    ...vente, etapeEntree, mode: sansEnvoi ? MODE_SANS_ENVOI : mode,
    ...(choisi ? { choix: choisi.choix.id, commandePartie: choisi.commandePartie } : {}),
    point: { id: points[0]?.id ?? cible?.point ?? depart?.id ?? cible?.parcours, nom: nomDepart, dejaRealise: points[0]?.deja_realise ?? brouillon?.deja_realise ?? undefined },
    points: points.map((p) => ({ id: p.id, nom: p.nom, dejaRealise: p.deja_realise })), informations,
    processus, plateforme: v.plateforme, fiche: sansVides(fiche) ?? {}, exceptions,
    // La correction saisie, là où la fiche du dossier la lit (onglet Équipements : vente.od / vente.og)
    ...(fiche.correction.od ? { od: fiche.correction.od } : {}), ...(fiche.correction.og ? { og: fiche.correction.og } : {}),
    ...(lignesAut ? { autorisations: lignesAut.map(({ operation, decision, exception }) => ({ operation, decision, ...(exception ? { exception } : {}) })) } : {}),
    ...(lot ? { lot } : {}),
    // Équipement mixte : lunettes et lentilles dans ce seul dossier, une seule demande (lib/pec-mixte.ts)
    ...(mixte ? { mixte: true } : {}),
    // Réponses aux questions ajoutées, à part des champs d'origine, avec leur libellé et la consigne de la créatrice
    ...(questionsAjoutees.length ? { questionsAjoutees } : {}),
    // Changement de tâche : son identifiant (un second envoi ne refait rien) et la tâche remplacée
    ...(changement ? { changement: { id, le: new Date().toISOString(), depuis: changement.tacheActuelle } } : {}),
  };
  const verificationDocuments = processus !== null && exigences.documents.length > 0;
  // Ce que l'opticien tape ici (mutuelle, n° PEC, monture, prix, verres…) est SA saisie, marquée comme dans la fiche,
  // et écrite comme Miya l'écrit (« 189,90 » et non « 189.90 ») : la même valeur relue n'est pas une autre valeur
  const listeChamps = (await lireChampsDossier(supabase)).champs;
  const valeursTapees: Record<string, string> = venteAuFormat({}, {
    ...Object.fromEntries(Object.entries({ mutuelle: v.mutuelle, transition: v.transition, couleur: v.transition === "Oui" ? v.couleur : "" }).filter(([, x]) => x)),
    ...champsDepuisFiche(fiche),
  }, listeChamps);
  const saisiesVente = saisiesDeLaVente({}, valeursTapees, new Date(), listeChamps);
  const champs = {
    ...valeursTapees,
    ...(Object.keys(saisiesVente).length ? { [CLE_SAISIES]: saisiesVente } : {}),
    vente: verificationDocuments ? { ...instantane, processus: null } : instantane,
  };
  let data: { id: string; updated_at: string } | null = null;
  let erreurDossier: { code?: string } | null = null;
  // Le contenu écrit dans le dossier (un changement de tâche garde les autres champs du dossier)
  let champsEcrits: Record<string, unknown> = champs;
  let remplacement: { annulees: string[]; parties: string[] } | null = null;
  if (changement) {
    const r = await changerTacheDuDossier(supabase, ownerId, changement.dossier.id, { id, titre, type, etape: etapeEntree, champs, nom: nomDepart, liste: listeChamps });
    if ("erreur" in r) return { erreur: r.erreur };
    if ("deja" in r) return { dossierId: changement.dossier.id, deja: true, aller: `/espace/dossiers/${changement.dossier.id}`, message: "Ce changement de tâche était déjà enregistré : rien n’a été refait." };
    data = r.dossier;
    champsEcrits = r.champs;
    remplacement = r;
  } else {
    // Lentilles d'un client dont la demande lunettes, faite à part, n'est pas encore facturée : le dossier est lié au
    // dossier lunettes et attend (aucune demande ne part tant que l'attente est là)
    const lie = planMixte.decision === "lentilles_en_attente" ? { parent_id: planMixte.lunettes.id,
      attente: attenteLunettes({ regle: planMixte.regle, dossierLunettes: planMixte.lunettes.id, source: "lentilles", maintenant: new Date() }) } : {};
    ({ data, error: erreurDossier } = await supabase.from("dossiers").insert({ id, titre, type, etape: etapeEntree, champs, ...lie }).select("id, updated_at").single());
  }
  if (erreurDossier?.code === "23505") {
    // Double clic, retour arrière ou coupure juste après l'envoi : le dossier existe déjà, rien n'est recréé ni relancé
    const { data: deja } = await supabase.from("dossiers").select("id").eq("id", id).eq("owner_id", ownerId).maybeSingle();
    if (deja) {
      // L'envoi précédent a pu s'arrêter entre la création du dossier et celle de la mission : on le dit, sans rien relancer
      const [{ data: mission }, { data: tache }] = await Promise.all([
        supabase.from("missions").select("id").eq("dossier_id", deja.id).eq("owner_id", ownerId).limit(1).maybeSingle(),
        supabase.from("taches").select("id").eq("dossier_id", deja.id).eq("titre", "Préparer la suite de la vente").limit(1).maybeSingle(),
      ]);
      const incomplet = mode !== "brouillon" && !mission && !tache;
      if (incomplet) await noter(supabase, deja.id as string, "Vente envoyée à nouveau : le dossier existait déjà, mais aucune mission n’y est attachée. Si rien n’apparaît d’ici quelques instants, confiez la suite à Miya depuis ce dossier.");
      return { dossierId: deja.id as string, missionId: (mission?.id as string) ?? undefined, deja: true, incomplet, aller: `/espace/dossiers/${deja.id}`,
        message: incomplet ? "Ce dossier existait déjà, mais rien n’a encore été confié à Miya : ouvrez le dossier et confiez-lui la suite si rien n’apparaît d’ici quelques instants."
          : "Ce dossier avait déjà été créé : rien n’a été recréé ni relancé." };
    }
  }
  if (!data) return { erreur: "Le dossier n'a pas pu être créé." };
  const vers = (missionId?: string) => mode === "confier_suivant" ? `/espace/vente?suivant=${data.id}`
    : missionId ? `/espace/missions/${missionId}` : `/espace/dossiers/${data.id}`;
  const dossierFait = data.id;
  const missionDejaLa = async (missionId: string): Promise<FinVente> => {
    await noter(supabase, dossierFait, "La nouvelle tâche n’a pas été confiée à Miya : une mission de ce dossier, commencée avant le changement, est encore ouverte. Terminez-la ou supprimez-la depuis « Missions », puis confiez la nouvelle tâche depuis le dossier.", "ia");
    return { dossierId: dossierFait, missionId, incomplet: true, aller: `/espace/dossiers/${dossierFait}`,
      message: "Rien n’a été confié à Miya : une mission commencée avant le changement est encore ouverte sur ce dossier. Terminez-la ou supprimez-la, puis confiez la nouvelle tâche." };
  };
  await supabase.from("observations").insert({
    dossier_id: data.id, auteur: "opticien",
    texte: remplacement
      ? `${noteChangement(changement?.tacheActuelle ?? "", instantane.point.nom)}${remplacement.annulees.length
        ? ` Annulée(s) avant d’avoir commencé, rien n’avait été fait : ${remplacement.annulees.map((t) => `« ${t} »`).join(", ")}.` : ""}`
      : `Nouvelle vente : ${type}, départ « ${instantane.point.nom} ».${v.telephone ? ` Tél. ${v.telephone}.` : ""}${v.notes ? ` ${v.notes}` : ""}`,
  });
  const docs = await rangerPieces(supabase, ownerId, data.id, pieces);
  // Changement de tâche : les pièces déjà rangées dans le dossier partent aussi avec la mission
  const piecesMission = changement ? { ids: [...changement.documents.map((x) => x.id), ...docs.ids], noms: [...changement.documents.map((x) => x.nom), ...docs.noms] } : docs;
  if (verificationDocuments && !docs.echecs) {
    const { data: lie } = await supabase.from("dossiers").update({ champs: { ...champsEcrits, vente: instantane } })
      .eq("id", data.id).eq("owner_id", ownerId).eq("updated_at", data.updated_at).select("id").maybeSingle();
    if (!lie) await noter(supabase, data.id, "Le dossier a changé pendant l’ajout des pièces. Ouvrez Démarrer un processus pour valider les éléments requis.");
  }
  // Après la mise à jour ci-dessus : noter() change la date du dossier, qui sert de garde à cette mise à jour
  if (exceptions.length) {
    await noter(supabase, data.id, `Exceptions pour cette vente (les réglages du magasin ne changent pas) : ${exceptions.map((e) => `${e.label} : ${e.vente} au lieu de ${e.habitude}`).join(" ; ")}.`);
  }
  if (pieces.length) {
    await noter(supabase, data.id, `Documents joints : ${docs.noms.join(", ") || "aucun"}.` +
      (docs.echecs ? ` ${docs.echecs} document(s) n'ont pas pu être enregistrés : ajoutez-les depuis le dossier.` : ""));
  }
  if (vente.avecLentilles && changement?.sousLentilles && lentilles.length) {
    // Changement de tâche : le sous-dossier lentilles existe déjà, la nouvelle ordonnance lentilles y est rangée
    const joints = await rangerPieces(supabase, ownerId, changement.sousLentilles, lentilles);
    await noter(supabase, data.id, joints.echecs ? "L’ordonnance lentilles n’a pas pu être rangée : ajoutez-la depuis le sous-dossier lentilles."
      : "Ordonnance lentilles rangée dans le sous-dossier lentilles.");
  }
  if (mixte) {
    await noter(supabase, data.id, `Équipement mixte lunettes et lentilles : ${planMixte.regle.plateforme} accepte une seule demande de prise en charge ` +
      "pour les deux (réglage de la plateforme). Tout est dans ce dossier : pas de sous-dossier lentilles.", "ia");
  }
  if (vente.avecLentilles && !changement?.sousLentilles && !mixte) {
    // La correction, la monture et les verres des lunettes ne sont pas recopiés dans le sous-dossier lentilles
    const ficheLentilles = sansVides({ ...fiche, correction: null, monture: null, verres: null, transition: "", couleur: "" }) ?? {};
    // Plateforme qui n'accepte ni demande mixte ni deux demandes en même temps : le sous-dossier attend la facturation
    // des lunettes de ce dossier (il partira tout seul ensuite) ; sans règle, il est créé comme avant
    const attente = planMixte.decision === "enfant_en_attente"
      ? attenteLunettes({ regle: planMixte.regle, dossierLunettes: data.id, source: "vente", maintenant: new Date() }) : null;
    const { data: enfant } = await supabase.from("dossiers").insert({
      titre, type: "Lentilles", etape: etapeEntree, parent_id: data.id,
      champs: { mutuelle: v.mutuelle, vente: { ...instantane, equipement: "Lentilles", typeOptique: null, commande: null, avecLentilles: false, processus: null, fiche: ficheLentilles, od: undefined, og: undefined } },
      ...(attente ? { attente } : {}),
    }).select("id").single();
    if (!enfant) await noter(supabase, data.id, "Le sous-dossier lentilles n’a pas pu être créé.");
    else if (lentilles.length) {
      const joints = await rangerPieces(supabase, ownerId, enfant.id, lentilles);
      if (joints.echecs) await noter(supabase, enfant.id, "Ajoutez à nouveau l’ordonnance lentilles depuis ce sous-dossier.");
    }
    if (enfant && attente) {
      await noter(supabase, enfant.id, messageAttenteLunettes(attente), "ia");
      await noter(supabase, data.id, `Sous-dossier lentilles créé en attente : sur ${attente.plateforme}, la demande lentilles part après la facturation des lunettes.`, "ia");
    }
  }

  // Changement de tâche : une mission a démarré pendant le changement, Miya y travaille avec l'ancienne tâche.
  // Rien n'est lancé en plus (jamais deux missions à la fois sur ce dossier) ; le dossier le dit.
  if (remplacement?.parties.length) {
    await noter(supabase, data.id, `La mission ${remplacement.parties.map((t) => `« ${t} »`).join(", ")} a démarré pendant le changement de tâche : rien d’autre n’a été lancé. Arrêtez-la depuis la vue en direct si elle ne doit pas continuer, puis confiez la nouvelle tâche.`);
    return { dossierId: data.id, incomplet: true, message: MESSAGE_MIYA_AU_TRAVAIL, aller: `/espace/dossiers/${data.id}` };
  }
  // Lentilles liées au dossier lunettes du client : rien ne part, le dossier attend la facturation des lunettes
  if (planMixte.decision === "lentilles_en_attente") {
    const attente = attenteLunettes({ regle: planMixte.regle, dossierLunettes: planMixte.lunettes.id, source: "lentilles", maintenant: new Date() });
    await noter(supabase, data.id, `Dossier lié aux lunettes « ${planMixte.lunettes.titre} ». ${messageAttenteLunettes(attente)}`, "ia");
    return { dossierId: data.id, aller: `/espace/dossiers/${data.id}`,
      message: `Dossier lentilles créé et lié aux lunettes du même client : sa demande de prise en charge attend la facturation des lunettes sur ${attente.plateforme}. Rien n’est lancé pour l’instant.` };
  }
  // Le responsable de la commande des verres ne retient plus la demande : elle part vers le robot avec ce choix
  const suite = suiteDeVente(vente, { lancer, parcours, echecsDocuments: docs.echecs });
  if (suite.suite === "aucune") {
    await noter(supabase, data.id, "Vente enregistrée en brouillon : rien n’est lancé. Confiez la suite à Miya depuis le dossier quand vous le souhaitez.");
    return { dossierId: data.id, message: "Dossier enregistré en brouillon : rien n’est lancé.", aller: `/espace/dossiers/${data.id}` };
  }
  const commandeVerres = consigneCommande(vente);
  const preparer = async (motifs: string[]) => {
    const synthese = [
      `Rien n’est envoyé : Miya prépare seulement la suite (${motifs.join(", ")}).`,
      processus?.indisponibles.length && `Compétences à former ou accès à vérifier : ${processus.indisponibles.join(", ")}.`,
      vente.garanties && (vente.garanties.apres === "directe"
        ? "Rechercher les garanties et confirmer les remboursements et le reste à charge avant facturation."
        : "Rechercher les garanties, communiquer le résultat et attendre l’accord de l’opticien avant facturation."),
      vente.commande?.responsable === RESPONSABLES_VERRES[0] && `${vente.commande.paires.length} paire(s) à traiter selon les corrections enregistrées.`,
      "Instructions enregistrées dans la vente. Vérifiez le dossier avant de lancer une action métier.",
    ].filter(Boolean).join(" ");
    await creerTache(supabase, ownerId, { dossier_id: data.id, titre: "Préparer la suite de la vente", detail: synthese, type: "autre", source: "opticien" });
    await noter(supabase, data.id, synthese);
    return { dossierId: data.id, message: synthese, aller: vers() };
  };
  if (suite.suite === "preparation") return preparer(suite.motifs);

  const choix = choisi?.choix;
  const principale = autorisations?.principale;
  const debut = consigneDebut(fiche.debut);
  // Choix relié à un brouillon : l'action du parcours où Miya commence (« Miya commence à : … »)
  const departBrouillon = cible?.point && regle ? await departDuBrouillon(regle, brouillon?.deja_realise ?? "") : null;
  const contexte = [
    sansEnvoi && CONSIGNE_SANS_ENVOI,
    debut,
    autorisations?.preparerSeulement && principale && `« ${libelleOperation(principale.operation)} » est réglé sur « Je m’en occupe » pour ce magasin : prépare seulement, l’opticien s’en charge.`,
    // Les mêmes lignes que « Voir comme l'opticien » (consignesDuDepart, lib/departs.ts)
    ...(choix ? consignesDuDepart({ id: choix.id, numero: choix.numero, nom: nomDepart, commandePartie: choisi?.commandePartie,
      dejaRealise: brouillon?.deja_realise, depart: cible?.point && regle ? departBrouillon : undefined }) : []),
    lignesAut && blocAutorisationsVente(lignesAut),
    choix && consigneApresAccord(choix.id, habitudes.apresAccord),
    `Client : ${titre}`, `Type : ${type}`,
    mixte && "Équipement mixte : lunettes ET lentilles pour ce client, dans ce seul dossier (les deux ordonnances sont jointes).",
    ...lignesFiche(sansEnvoi ? ficheSansEnvoi(fiche) : fiche),
    lignesQuestionsAjoutees(questionsAjoutees),
    ligneCorrection({ od: fiche.correction.od, og: fiche.correction.og, ra: cible?.depart === "ra", piecesJointes: piecesMission.ids.length > 0 }),
    v.transition === "Oui" && `Transition ${v.couleur || ""}`.trim(),
    commandeVerres,
    exceptions.length && `Exceptions pour cette vente (les réglages du magasin ne changent pas) : ${exceptions.map((e) => `${e.label} : ${e.vente}`).join(" ; ")}.`,
    piecesMission.noms.length && `Documents joints à la mission (ouvrables depuis ton dossier de téléchargement) : ${piecesMission.noms.join(" ; ")}`,
  ].filter(Boolean).join("\n");

  if (regle?.accesId) {
    const missionId = await missionDepuisSavoir(supabase, ownerId,
      { id: regle.id, titre: regle.titre, procedure: regle.procedure, acces_id: regle.accesId }, "vente", data.id, contexte, piecesMission.ids, { ...instantane, mutuelle: v.mutuelle },
      // Une seule source d'autorisations (celles de la vente) et, pour un brouillon, la procédure à partir de l'action de reprise
      optionsMissionVente({ autorisations: !!lignesAut, brouillon: !!cible?.point, depart: departBrouillon }));
    // Changement de tâche : une mission qui existait déjà sur ce dossier n'est jamais présentée comme la nouvelle tâche
    if (missionId && changement?.missions.some((m) => m.id === missionId)) return missionDejaLa(missionId);
    if (!missionId) {
      await noter(supabase, data.id, `La mission « ${regle.titre} » n’a pas été créée : rien n’est parti. Si Miya en a donné la raison, elle est juste au-dessus ; sinon, confiez-la à nouveau depuis le dossier.`);
      return { dossierId: data.id, incomplet: true, message: "Miya n’a rien lancé : la raison est écrite dans le dossier (réglage du magasin ou demande déjà envoyée).", aller: `/espace/dossiers/${data.id}` };
    }
    const retenue = debut ? await retenirJusquauDebut(supabase, ownerId, data.id, missionId) : false;
    // Début à une date et une heure : la mission retenue part d'elle-même ce jour-là (passage horaire)
    const prevu = retenue ? await prevoirDepartVente(supabase, ownerId, data.id, missionId, fiche.debut) : null;
    if (sansEnvoi) await enTeteSansEnvoi(supabase, ownerId, data.id, missionId);
    // « Confier à Miya » : la mission attend le délai du magasin avant que le robot la prenne (donnees.pas_avant)
    const differe = !sansEnvoi && !retenue ? await differerDepart(supabase, ownerId, data.id, missionId, lireDelaiDepart(parametres)) : null;
    const message = (sansEnvoi ? `Miya prépare « ${regle.titre} » sans rien envoyer${autorisations?.preparerSeulement ? " (votre réglage : vous vous en occupez)" : ""}.`
      : `Mission confiée à Miya : ${regle.titre}.`) + (prevu ? ` ${prevu}` : retenue ? ` Elle attend le début choisi : lancez-la depuis « À traiter » le moment venu.` : "")
      + (differe ? ` ${differe}` : "");
    await noter(supabase, data.id, sansEnvoi ? message : `Règle Miya lancée : ${regle.titre}.`, "ia");
    // Pendant le délai, la fiche du dossier montre le compte à rebours et ses boutons (changer, modifier, annuler, partir)
    return { dossierId: data.id, missionId, message, aller: differe && mode === "confier" ? `/espace/dossiers/${data.id}` : vers(missionId) };
  }
  // Sans parcours publié pour ce départ : l'ancien assistant, seulement si Miya a le droit d'envoyer
  if (!depart) {
    await noter(supabase, data.id, "Rien n’a été lancé : aucun parcours n’est disponible pour ce départ. Confiez la suite à Miya depuis le dossier quand il le sera.");
    return { dossierId: data.id, message: "Le dossier est créé, mais rien n’a été lancé : aucun parcours n’est disponible pour ce départ.", aller: `/espace/dossiers/${data.id}` };
  }
  if (sansEnvoi) return preparer(["aucun parcours publié pour ce départ, préparation sans envoi"]);
  const fichiers = (await Promise.all(pieces.map((p) => fichierDepuisFile(p.fichier))))
    .filter((f): f is NonNullable<typeof f> => !!f);
  // Pièces déjà rangées dans le dossier ci-dessus : l'assistant ne les conserve pas une 2e fois
  const consignes = [v.notes, commandeVerres, ...(lignesAut?.map((l) => l.consigne) ?? [])].filter(Boolean).join(" ");
  const res = await executerAgent(supabase, ownerId, depart.agent,
    entreeAgentVente(depart.id, { ...v, od: fiche.correction.od, og: fiche.correction.og,
      notes: [lignesFiche(fiche).join(" "), lignesQuestionsAjoutees(questionsAjoutees), consignes].filter(Boolean).join(" "), client: titre, equipement: type }),
    fichiers, { dossierId: data.id, conserver: false });
  if (res.ok && res.missionId && changement?.missions.some((m) => m.id === res.missionId)) return missionDejaLa(res.missionId);
  if (res.ok && res.missionId) {
    const retenue = debut ? await retenirJusquauDebut(supabase, ownerId, data.id, res.missionId) : false;
    const prevu = retenue ? await prevoirDepartVente(supabase, ownerId, data.id, res.missionId, fiche.debut) : null;
    const differe = !retenue ? await differerDepart(supabase, ownerId, data.id, res.missionId, lireDelaiDepart(parametres)) : null;
    return { dossierId: data.id, missionId: res.missionId, message: `Mission confiée à Miya.${prevu ? ` ${prevu}` : retenue ? " Elle attend le début choisi : lancez-la depuis « À traiter » le moment venu." : ""}${differe ? ` ${differe}` : ""}`,
      aller: differe && mode === "confier" ? `/espace/dossiers/${data.id}` : vers(res.missionId) };
  }
  if (!res.ok) {
    await supabase.from("observations").insert({ dossier_id: data.id, auteur: "opticien", texte: `Miya n'a pas pu lancer la suite : ${res.error}` });
    return { dossierId: data.id, message: `Le dossier est créé, mais Miya n’a pas pu lancer la suite : ${res.error}`, aller: `/espace/dossiers/${data.id}` };
  }
  return { dossierId: data.id, message: "Le dossier est créé.", aller: vers() };
}

/**
 * « Changer de tâche » : écrit la nouvelle vente dans le dossier existant au lieu d'en créer un. Dans l'ordre :
 * 1. un second envoi du même changement (double clic, retour arrière) ne refait rien ;
 * 2. si Miya travaille sur le dossier, rien ne change (elle doit être arrêtée d'abord) ;
 * 3. le dossier est mis à jour seulement s'il n'a pas changé depuis sa lecture : champs fusionnés (un champ que la
 *    nouvelle vente ne remplit pas garde sa valeur), `champs.vente` remplacé, l'ancienne vente gardée dans
 *    `champs.ventes_precedentes`, étape d'entrée du nouveau départ ;
 * 4. les missions pas encore commencées sont annulées (« Remplacée par … ») et leurs tâches fermées. Une mission que
 *    le robot a prise entre-temps n'est jamais annulée à sa place : elle est rendue dans `parties`.
 * Les missions arrêtées ou terminées restent telles quelles.
 */
async function changerTacheDuDossier(supabase: Db, ownerId: string, dossierId: string,
  nouvelle: { id: string; titre: string; type: string; etape?: string; champs: Record<string, unknown>; nom: string; liste: readonly ChampDossier[] },
): Promise<{ erreur: string } | { deja: true } | { dossier: { id: string; updated_at: string }; champs: Record<string, unknown>; annulees: string[]; parties: string[] }> {
  const lire = () => supabase.from("dossiers").select("id, champs, updated_at, supprime_le").eq("id", dossierId).eq("owner_id", ownerId).maybeSingle();
  const dejaFait = (champs: unknown) => ((champs as { vente?: { changement?: { id?: unknown } } } | null)?.vente?.changement?.id === nouvelle.id);
  const { data: d } = await lire();
  if (!d || d.supprime_le) return { erreur: "Ce dossier n’existe plus, n’est pas à votre magasin ou est à la corbeille." };
  if (dejaFait(d.champs)) return { deja: true };
  const { data: lues } = await supabase.from("missions").select("id, titre, statut, journal, donnees").eq("dossier_id", dossierId).eq("owner_id", ownerId);
  const missions = repartirMissions((lues ?? []) as { id: string; titre: string; statut: string; journal: unknown; donnees: unknown }[]);
  if (missions.auTravail.length) return { erreur: MESSAGE_MIYA_AU_TRAVAIL };
  if (missions.enAttente.length) return { erreur: messageMissionsEnAttente(missions.enAttente.map((m) => m.titre)) };
  const maintenant = new Date().toISOString();
  const avant = (d.champs ?? {}) as Record<string, unknown>;
  const precedentes = Array.isArray(avant.ventes_precedentes) ? (avant.ventes_precedentes as unknown[]).slice(-4) : [];
  // Le parcours démarré depuis la fiche (« points de départ ») passe avant la vente : il part avec l'ancienne vente
  const { parcours_points: parcoursAvant, ...garde } = avant;
  // Les valeurs tapées dans la vente sont marquées par rapport au dossier tel qu'il est : les marques de l'opticien
  // sur les autres champs restent, une valeur qui ne change pas (même écrite autrement : « 189.90 » pour « 189,90 »)
  // garde l'écriture du dossier et n'est pas remarquée
  const { [CLE_SAISIES]: _marquesVente, ...tapees } = nouvelle.champs;
  const valeursVente = venteAuFormat(avant, tapees, nouvelle.liste);
  const saisies = saisiesDeLaVente(avant, valeursVente, new Date(maintenant), nouvelle.liste);
  const champs: Record<string, unknown> = {
    ...garde, ...valeursVente,
    ...(Object.keys(saisies).length ? { [CLE_SAISIES]: saisies } : {}),
    ...(avant.vente || parcoursAvant ? { ventes_precedentes: [...precedentes, {
      ...((avant.vente as Record<string, unknown> | undefined) ?? {}), ...(parcoursAvant ? { parcours_points: parcoursAvant } : {}), remplacee_le: maintenant,
    }] } : {}),
  };
  const { data: ecrit } = await supabase.from("dossiers")
    .update({ titre: nouvelle.titre, type: nouvelle.type, ...(nouvelle.etape ? { etape: nouvelle.etape } : {}), champs, updated_at: maintenant })
    .eq("id", dossierId).eq("owner_id", ownerId).eq("updated_at", d.updated_at).is("supprime_le", null).select("id, updated_at").maybeSingle();
  if (!ecrit) {
    const { data: relu } = await lire();
    return relu && dejaFait(relu.champs) ? { deja: true }
      : { erreur: "Le dossier vient d’être modifié pendant l’envoi : rien n’a changé. Rechargez la page, puis recommencez." };
  }
  const annulees: string[] = [], parties: string[] = [];
  for (const m of missions.aAnnuler) {
    const { data: annulee } = await supabase.from("missions")
      .update({ statut: "annulee", resultat: { raison: raisonRemplacement(nouvelle.nom) }, updated_at: maintenant })
      .eq("id", m.id).eq("owner_id", ownerId).in("statut", [...MISSIONS_NON_COMMENCEES]).select("id").maybeSingle();
    if (annulee) {
      annulees.push(m.titre);
      await fermerTachesDeMission(supabase, ownerId, m.id, `${raisonRemplacement(nouvelle.nom)} : rien n’avait été fait.`);
    } else parties.push(m.titre);
  }
  return { dossier: ecrit as { id: string; updated_at: string }, champs, annulees, parties };
}

/**
 * « Préparer sans envoyer » écrit tout en haut des instructions, au-dessus de la procédure (elle figure déjà dans le
 * bloc d'informations dès la création). Seulement tant que le robot n'a pas pris la mission ; sinon le dossier le dit.
 */
async function enTeteSansEnvoi(supabase: Db, ownerId: string, dossierId: string, missionId: string) {
  const { data: m } = await supabase.from("missions").select("instructions").eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  const instructions = String(m?.instructions ?? "");
  if (!m || instructions.startsWith(CONSIGNE_SANS_ENVOI)) return;
  const { data: fait } = await supabase.from("missions").update({ instructions: `${CONSIGNE_SANS_ENVOI}\n\n${instructions}` })
    .eq("id", missionId).eq("owner_id", ownerId).in("statut", ["en_attente", "a_valider"]).select("id").maybeSingle();
  if (!fait) await noter(supabase, dossierId, "La mission a démarré avant que « Préparer sans envoyer » soit placé en tête de ses instructions : la consigne y figure dans les informations de l’opticien. Vérifiez la mission.");
}

/**
 * « Délai avant que Miya commence » (réglage du magasin, 2 minutes par défaut) : la mission confiée reste « en attente »
 * avec donnees.pas_avant = maintenant + délai ; le robot ne la prend pas avant (robot_prendre_mission, migration
 * 20270113). Sans la migration, le robot la prend sans attendre, comme avant. Données de la mission gardées (fusion),
 * seulement si le robot ne l'a pas déjà prise. Rend la phrase à afficher, ou null (aucun délai).
 */
async function differerDepart(supabase: Db, ownerId: string, dossierId: string, missionId: string, minutes: number) {
  const pasAvant = pasAvantDe(new Date(), minutes);
  if (!pasAvant) return null;
  const { data: m } = await supabase.from("missions").select("donnees").eq("id", missionId).eq("owner_id", ownerId).eq("statut", "en_attente").maybeSingle();
  if (!m) return null;
  const { data: fait } = await supabase.from("missions").update({ donnees: { ...((m.donnees as Record<string, unknown> | null) ?? {}), pas_avant: pasAvant } })
    .eq("id", missionId).eq("owner_id", ownerId).eq("statut", "en_attente").select("id").maybeSingle();
  if (!fait) return null;
  const phrase = `Miya commence dans ${minutes} min : d’ici là, vous pouvez changer de tâche, modifier la vente, l’annuler ou la faire partir tout de suite depuis le dossier.`;
  await noter(supabase, dossierId, phrase, "ia");
  return phrase;
}

/** « Début souhaité » : la mission attend l'opticien (« à valider », visible dans « À traiter ») au lieu de partir tout de suite. */
async function retenirJusquauDebut(supabase: Db, ownerId: string, dossierId: string, missionId: string) {
  const { data } = await supabase.from("missions").update({ statut: "a_valider" })
    .eq("id", missionId).eq("owner_id", ownerId).eq("statut", "en_attente").select("id").maybeSingle();
  await noter(supabase, dossierId, data ? "La mission attend le début choisi : lancez-la depuis « À traiter » le moment venu."
    : "La mission a démarré avant d’avoir pu être retenue jusqu’au début choisi : la consigne de ne rien faire avant ce moment lui est écrite. Vérifiez la mission.");
  return !!data;
}

type RegleVente = {
  id: string; titre: string; site: string | null; procedure: string; accesId: string | null; etapes: Etape[];
  /** Pourquoi aucun accès n'est pris : absent, ou présent mais déclaré non utilisé (chercherAcces). */
  motif?: string;
};

/**
 * Choix 3, 4, 5 et 7 : l'action du parcours relié où Miya commence, d'après le « déjà réalisé » du brouillon.
 * Les noms des actions sont lus par le serveur (une action non partagée n'est pas lisible avec le compte de
 * l'opticien), seulement « id, titre » et seulement pour les actions de ce parcours.
 */
async function departDuBrouillon(regle: RegleVente, dejaRealise: string) {
  const briques = [...new Set(regle.etapes.flatMap((e) => (e.brique ? [e.brique] : [])))];
  let titres: { id: string; titre: string }[] = [];
  if (briques.length) {
    try {
      const { data } = await createAdminClient().from("savoir_faire").select("id, titre").in("id", briques);
      titres = (data ?? []) as { id: string; titre: string }[];
    } catch { /* sans les noms, la consigne générale est écrite : Miya vérifie chaque action */ }
  }
  return departDansParcours(regle.etapes, new Map(titres.map((t) => [t.id, t.titre])), dejaRealise);
}

/**
 * Le parcours à lancer pour un départ : départ d'origine (par son déclencheur), parcours désigné (lentilles seules),
 * ou parcours relié au brouillon « point de départ ». `erreur` dit en clair à l’opticien ce qui empêche de lancer.
 */
async function regleDuDepart(supabase: Db, ownerId: string, cible: CibleDepart, brouillon: LigneBrouillon | null): Promise<{ regle: RegleVente | null; erreur: string }> {
  const manque = (quoi: string) => ({ regle: null, erreur: `Miya ne peut pas lancer ce départ : il manque ${quoi}. Complétez-le, ou choisissez « Enregistrer en brouillon » pour créer le dossier sans rien lancer.` });
  let regle: RegleVente | null = null;
  if (cible.point) {
    if (!brouillon?.processus_id) return manque("ce point de départ pour votre magasin (il a été retiré ou n’est pas encore prêt)");
    regle = await regleDeVente(supabase, ownerId, { parcours: brouillon.processus_id });
    if (!regle) return manque("le parcours relié à ce point de départ (il n’est pas accessible à votre magasin)");
  } else if (cible.parcours) {
    // Lentilles seules : parcours 13, sinon le parcours de vente avec PEC (lunettes ou lentilles)
    regle = (await regleDeVente(supabase, ownerId, { parcours: cible.parcours })) ?? (await regleDeVente(supabase, ownerId, "pec"));
  } else if (cible.depart) {
    regle = await regleDeVente(supabase, ownerId, cible.depart);
  }
  // Accès absent, ou présent mais déclaré non utilisé : chaque cas a son message (« Sites et accès »)
  if (regle && !regle.accesId) return { regle, erreur: refusAcces(regle.site, regle.motif ?? "absent") };
  return { regle, erreur: "" };
}

/**
 * Tâche de Miya déclenchée par le départ d'une vente (par son déclencheur) ou désignée par son identifiant : celle du
 * magasin (le créateur teste les siennes avant publication), sinon une tâche publiée. Avec l'accès au site
 * correspondant ; sans site, l'accès au logiciel du magasin, jamais un accès pris au hasard.
 */
async function regleDeVente(supabase: Db, ownerId: string, depart: string | { parcours: string }): Promise<RegleVente | null> {
  const colonnes = "id, owner_id, titre, procedure, etapes, site, publie";
  const { data: taches } = typeof depart === "string"
    ? await supabase.from("savoir_faire").select(colonnes).eq("declencheur", depart).or(`publie.eq.true,owner_id.eq.${ownerId}`).order("updated_at", { ascending: false })
    : await supabase.from("savoir_faire").select(colonnes).eq("id", depart.parcours).neq("declencheur", "etape").or(`publie.eq.true,owner_id.eq.${ownerId}`);
  const t = taches?.find((x) => x.owner_id === ownerId) ?? taches?.find((x) => x.publie);
  if (!t) return null;
  // Mini-tâches remplacées par leurs étapes du moment (une correction de mini-tâche vaut partout)
  const complete = await procedureComplete(supabase, t.id as string);
  const procedure = complete?.procedure?.trim() || t.procedure?.trim() || procedureDepuisEtapes(etapesDe(t));
  if (!procedure) return null;
  const site = String(t.site ?? "").trim();
  // La même recherche que toutes les missions : un site nommé par son nom ou son adresse (« Myeasy » trouve
  // « Myeasy optic »), sinon le logiciel du magasin ; un site que le magasin dit ne pas utiliser n'est jamais pris.
  const choix = await chercherAcces(supabase, ownerId, { site: site || null });
  let accesId: string | null = choix.acces?.id ?? null;
  if (!accesId && !site && choix.motif === "absent") {
    // Ancien compte dont le logiciel n'est pas rangé : son seul accès, s'il n'est rangé dans aucune autre catégorie
    // (jamais un portail, un fournisseur, une messagerie…)
    const { data: tous } = await supabase.from("acces").select("id, type").eq("owner_id", ownerId);
    const seul = tous?.length === 1 && (!tous[0].type || tous[0].type === "autre") ? tous[0] : null;
    accesId = (seul?.id as string) ?? null;
  }
  return { id: t.id as string, titre: t.titre as string, site: (t.site as string | null) || null, procedure, accesId, etapes: etapesDe(t), motif: choix.motif };
}

/** Sous-dossier rattaché (comme une sous-tâche Asana), ex. les lentilles du client. */
export async function creerSousDossier(form: FormData) {
  const { supabase } = await requireUser();
  const parentId = txt(form, "parent_id");
  const { data: p } = await supabase.from("dossiers").select("titre, etape, champs").eq("id", parentId).maybeSingle();
  if (!p) return;
  const type = TYPES_DOSSIER.includes(txt(form, "type")) ? txt(form, "type") : "Lentilles";
  const mutuelle = (p.champs as Record<string, string>)?.mutuelle;
  const { data } = await supabase.from("dossiers").insert({
    titre: p.titre, type, etape: p.etape, parent_id: parentId, champs: mutuelle ? { mutuelle } : {},
  }).select("id").single();
  if (data) {
    await supabase.from("observations").insert({ dossier_id: parentId, auteur: "opticien", texte: `Sous-dossier ${type} ajouté.` });
    redirect(`/espace/dossiers/${data.id}`);
  }
}

/** Duplique un dossier (champs, type, rattachement) sans son historique ni ses documents. */
export async function dupliquerDossier(id: string) {
  const { supabase } = await requireUser();
  const { data: d } = await supabase.from("dossiers").select("titre, type, etape, champs, parent_id").eq("id", id).maybeSingle();
  if (!d) return;
  // Ni la prise en charge, ni la vente, la commande, la facture ou l'accord de l'ancien dossier
  const champs = champsPourDuplicata(d.champs);
  const { data } = await supabase.from("dossiers").insert({
    titre: d.titre, type: d.type, etape: "pec_a_faire", parent_id: d.parent_id, champs,
  }).select("id").single();
  if (!data) return;
  await supabase.from("observations").insert({ dossier_id: data.id, auteur: "opticien", texte: texteDossierDuplique(d.type) });
  redirect(`/espace/dossiers/${data.id}`);
}

export async function ajouterObservation(form: FormData) {
  const { supabase } = await requireUser();
  const id = txt(form, "dossier_id");
  await noter(supabase, id, txt(form, "texte"));
  revalidatePath(`/espace/dossiers/${id}`);
}

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];

/**
 * Correction à la main d'une valeur posée par Miya : tracée au journal et envoyée en retour
 * (la nuit, les retours deviennent des leçons partagées, après validation Sola Santé).
 */
async function corrigerMiya(supabase: Db, ownerId: string, dossierId: string, quoi: string, avant: string, apres: string) {
  const { data: derniere } = await supabase.from("observations").select("agent_id")
    .eq("dossier_id", dossierId).eq("auteur", "ia").not("agent_id", "is", null)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  await supabase.from("observations").insert({
    dossier_id: dossierId, auteur: "opticien", genre: "correction", texte: `Correction — ${quoi} : « ${avant} » → « ${apres} ».`,
  });
  if (derniere?.agent_id) {
    await supabase.from("retours").insert({
      owner_id: ownerId, agent_id: derniere.agent_id, correct: false,
      commentaire: `L'opticien a corrigé à la main « ${quoi} » dans un dossier : la valeur posée était « ${avant} ».`,
      correction: `Valeur attendue : « ${apres} ».`,
    });
  }
}

export async function changerEtape(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "dossier_id");
  const etape = txt(form, "etape");
  if (!ETAPES.includes(etape as (typeof ETAPES)[number])) return;
  // Les faits du moment (demandes, commande, factures, paiements) sont comptés comme vus : le suivi de l'étape ne
  // revient pas sur ce choix avec un fait qu'il connaissait déjà. Une lecture en échec : rien n'est ajouté.
  // Lus AVANT les champs : la lecture des champs précède immédiatement leur écriture (une note du robot entre-temps
  // n'est pas effacée par une copie ancienne)
  const faits = await faitsPourEtapeManuelle(supabase, user.id, id);
  const { data: d } = await supabase.from("dossiers").select("etape, champs").eq("id", id).maybeSingle();
  if (!d || d.etape === etape) return;
  // Dossier avec une vente : le changement est noté, la fiche propose alors la tâche qui entre à cette étape
  const venteNotee = champsAvecEtapeChangee(d.champs, d.etape, etape, "opticien", new Date());
  const champs = faits ? champsAvecFaitsDuMoment(venteNotee ?? d.champs, faits, new Date()) : venteNotee;
  await supabase.from("dossiers").update({ etape, ...(champs ? { champs } : {}), updated_at: new Date().toISOString() }).eq("id", id);
  await corrigerMiya(supabase, user.id, id, "Étape", ETAPE_LIBELLE[d.etape] ?? d.etape, ETAPE_LIBELLE[etape] ?? etape);
  revalidatePath("/espace/dossiers", "layout");
}

/** Glisser-déposer sur le tableau (même effet que changer l'étape dans la fiche). */
export async function deplacerDossier(id: string, etape: string) {
  const f = new FormData();
  f.set("dossier_id", id);
  f.set("etape", etape);
  await changerEtape(f);
}

export async function majChamps(form: FormData) {
  await enregistrerChampsDossier(form);
}

export type IssueChampsDossier = { ok: boolean; message: string; erreurs?: string[] };

/**
 * « Enregistrer » sur un bloc de champs de la fiche : seules les clés de la liste des champs actifs (lib/champs-dossier.ts)
 * présentes dans le formulaire sont lues, chaque valeur est vérifiée selon son type (montant avec virgule, date
 * JJ/MM/AAAA…). Une valeur changée est marquée « saisie par l'opticien ». La valeur qu'il voyait dans la case
 * (« vu:<clé> ») devient une lecture qu'il a corrigée (Miya ne la lui réimpose pas) si elle est vraie : en base, reprise
 * de la demande ou de la facture (recalculée ici), ou écrite par Miya dans ce champ ; une valeur de Miya qu'il a
 * corrigée est une leçon pour elle. Toutes les autres clés du dossier restent.
 * Le dossier est relu au moment d'écrire : ce que Miya a noté entre-temps sur un autre champ n'est pas perdu.
 */
export async function enregistrerChampsDossier(form: FormData): Promise<IssueChampsDossier> {
  const { supabase, user } = await requireUser();
  const id = txt(form, "dossier_id");
  if (!zod.uuid().safeParse(id).success) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const liste = (await lireChampsDossier(supabase)).champs.filter((c) => c.actif);
  const saisie = new Map(liste.filter((c) => form.has(c.cle)).map((c) => [c.cle, String(form.get(c.cle) ?? "")]));
  // La valeur que l'opticien voyait dans chaque case changée ou vidée (une page ouverte avant cette version n'envoie
  // que « efface:<clé> », pour une case vidée)
  const vus = new Map(liste.filter((c) => saisie.has(c.cle))
    .map((c) => [c.cle, String(form.get(`vu:${c.cle}`) ?? form.get(`efface:${c.cle}`) ?? "").slice(0, 500)] as const)
    .filter(([, v]) => v.trim()));
  // Les demandes et les factures du dossier (même magasin), pour recalculer la valeur reprise que la fiche affiche
  const [lp, lf] = vus.size ? await Promise.all([
    supabase.from("prises_en_charge").select("organisme, plateforme, numero_pec, montant_accorde, statut, date_validite, details, created_at")
      .eq("dossier_id", id).eq("owner_id", user.id),
    supabase.from("factures").select("numero, statut, date_emission, details, created_at").eq("dossier_id", id).eq("owner_id", user.id),
  ]) : [null, null];
  for (let essai = 0; essai < 3; essai++) {
    const { data: d } = await supabase.from("dossiers").select("champs, updated_at").eq("id", id).eq("owner_id", user.id).maybeSingle();
    if (!d) return { ok: false, message: "Ce dossier n’est pas accessible." };
    // Lecture en échec : aucune valeur reprise n'est retenue (rien n'est refusé de plus)
    const reprises = vus.size && !lp?.error && !lf?.error
      ? valeursReprises({ champs: d.champs, pecs: lp?.data ?? [], factures: lf?.data ?? [] }, [...vus.keys()]) : {};
    const r = appliquerSaisies(d.champs, liste, saisie, new Date(), vus, reprises);
    if (r.erreurs.length) return { ok: false, message: "Rien n’a été enregistré : corrigez la valeur indiquée.", erreurs: r.erreurs };
    if (!r.changements.length) return { ok: true, message: "Aucun changement à enregistrer." };
    const { data: maj, error } = await supabase.from("dossiers").update({ champs: r.champs, updated_at: new Date().toISOString() })
      .eq("id", id).eq("owner_id", user.id).eq("updated_at", d.updated_at).select("id");
    if (error) return { ok: false, message: "L’enregistrement n’a pas marché. Réessayez dans un instant." };
    // Le dossier a changé entre la lecture et l'écriture : on relit et on recommence
    if (!maj?.length) continue;
    for (const c of r.changements) {
      const champ = liste.find((x) => x.cle === c.cle)!;
      // Une valeur écrite par Miya dans ce champ, que l'opticien voyait puis a changée = correction, dont Miya tire une
      // leçon ; ni sa propre valeur changée, ni un ajout simple, ni une valeur qu'il n'a pas vue, ni une valeur seulement
      // reprise de la demande ou de la facture n'en sont
      // Une valeur reprise de la demande ou de la facture, effacée : notée dans la conversation, sans leçon pour Miya
      if (!c.avant && !c.apres) await supabase.from("observations").insert({ dossier_id: id, auteur: "opticien", texte: `${c.nom} : effacé (la valeur reprise d’ailleurs ne s’affiche plus).` });
      else if (c.avant && c.refusee && c.deMiya) await corrigerMiya(supabase, user.id, id, c.nom, valeurAffichee(champ, c.refusee), c.apres ? valeurAffichee(champ, c.apres) : "vide");
      else await supabase.from("observations").insert({ dossier_id: id, auteur: "opticien", texte: `${c.nom} : ${c.apres ? valeurAffichee(champ, c.apres) : "effacé"}.` });
    }
    const message = r.changements.length > 1 ? `${r.changements.length} champs enregistrés.` : `« ${r.changements[0].nom} » enregistré.`;
    // « Date de dépôt / d'envoi » tapée : reportée tout de suite sur la facture partie (date de dépôt et échéance), ou
    // refusée et retirée de la fiche (lib/date-depot.ts) ; l'opticien voit pourquoi sous la fiche
    const depot = r.changements.some((c) => c.cle === CLE_DATE_DEPOT && c.apres)
      ? await reporterDateDepotTapee(supabase, user.id, id).catch(() => null) : null;
    revalidatePath(`/espace/dossiers/${id}`);
    if (depot && !depot.ok) {
      const autres = r.changements.filter((c) => c.cle !== CLE_DATE_DEPOT).length;
      return { ok: false, message: `${autres ? `${autres > 1 ? `${autres} autres champs enregistrés` : "L’autre champ est enregistré"}. ` : ""}${depot.message}` };
    }
    return { ok: true, message: depot?.ok ? `${message} ${depot.message}` : message };
  }
  return { ok: false, message: "Le dossier vient de changer. Rechargez la page, puis enregistrez de nouveau." };
}

export async function ajouterCommentaire(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "dossier_id");
  const texte = txt(form, "texte");
  if (!texte) return;
  await supabase.from("observations").insert({
    dossier_id: id, auteur: "opticien", genre: "commentaire", texte, auteur_nom: user.email?.split("@")[0] ?? null,
  });
  await supabase.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", id);
  // Miya lit le message, agit (relance, consigne au robot, assistant, champs…) et répond dans la conversation
  if (form.get("miya") === "on") await reagirAuCommentaire(supabase, user.id, id, texte);
  revalidatePath(`/espace/dossiers/${id}`);
}

/** Documents ajoutés après coup sur un dossier (carte mutuelle oubliée, devis signé…), puis Miya est prévenue. */
export async function ajouterDocumentsDossier(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "dossier_id");
  const pieces = piecesDuFormulaire(form, "fichier");
  if (!id || !pieces.length) return;
  const docs = await rangerPieces(supabase, user.id, id, pieces);
  if (!docs.ids.length) return;
  const noms = docs.noms.join(", ");
  await supabase.from("observations").insert({
    dossier_id: id, auteur: "opticien", genre: "commentaire", auteur_nom: user.email?.split("@")[0] ?? null,
    texte: `Documents ajoutés : ${noms}`,
  });
  await supabase.from("dossiers").update({ updated_at: new Date().toISOString() }).eq("id", id);
  // Dossier « En attente de document » : la mission bloquée repart toute seule
  if (await reprendreSiDocument(supabase, id, docs.ids)) { revalidatePath(`/espace/dossiers/${id}`); return; }
  if (form.get("miya") === "on") {
    await reagirAuCommentaire(supabase, user.id, id,
      `J'ai ajouté ces documents au dossier : ${noms}. Utilise-les pour continuer ce qui était en cours (relance ce qui était bloqué faute de document).`);
  }
  revalidatePath(`/espace/dossiers/${id}`);
}

/** Mission du robot en cours sur ce dossier (pour l'afficher en direct dans la fiche ; une mission en pause y montre « Reprendre »). */
export async function missionActiveDuDossier(dossierId: string): Promise<string | null> {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("missions").select("id, statut, donnees, updated_at").eq("dossier_id", dossierId)
    .in("statut", ["a_valider", "en_attente", "en_cours", "prise_en_main", "besoin_humain", "en_pause"])
    .order("created_at", { ascending: false }).limit(10);
  // Une mission « besoin de vous » que l'opticien a dite réglée (« C'est réglé ») n'est plus active
  const active = ((data ?? []) as { id: string; statut: string; donnees?: unknown; updated_at?: string | null }[]).find((m) => !regleeDite(m));
  return active?.id ?? null;
}

export async function ajouterTacheDossier(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "dossier_id");
  const titre = txt(form, "titre");
  if (!titre) return;
  await creerTache(supabase, user.id, { dossier_id: id, titre, detail: txt(form, "detail"), type: "autre", source: "opticien" });
  revalidatePath(`/espace/dossiers/${id}`);
}

// Les actions relisent le résultat en base (jamais depuis le navigateur)
export async function enregistrerFacture(runId: string) {
  const { supabase, user, output: o, dossierId } = await lireRun(runId);
  if (dossierId) {
    const garde = await verifierOperationVente(supabase, user.id, dossierId, "facturation");
    if (garde.erreur) throw new Error(garde.erreur);
    if (garde.garanties && !valideFactureSansTiersPayant(o, garde.garanties)) {
      throw new Error("Les montants de la facture ne correspondent pas aux garanties vérifiées.");
    }
  }
  const annee = new Date().getFullYear();
  const { count } = await supabase.from("factures").select("id", { count: "exact", head: true })
    .gte("date_emission", `${annee}-01-01`);
  const echeance = new Date(Date.now() + Number(o.echeance_jours ?? 30) * 86400000).toISOString().slice(0, 10);
  const numero = `F-${annee}-${String((count ?? 0) + 1).padStart(4, "0")}`;
  const { error } = await supabase.from("factures").insert({
    numero, dossier_id: dossierId,
    client_nom: o.client_nom, montant_ttc: o.total_ttc, part_secu: o.part_secu,
    part_mutuelle: o.part_mutuelle, reste_a_charge: o.reste_a_charge,
    statut: "emise", echeance, details: o,
  });
  if (error) throw new Error(error.message);
  await noter(supabase, dossierId, `Facture ${numero} enregistrée : ${o.total_ttc} € TTC (Sécu ${o.part_secu} €, mutuelle ${o.part_mutuelle} €, client ${o.reste_a_charge} €), échéance ${echeance}.`);
  if (dossierId) await supabase.from("dossiers").update({ etape: "facture" }).eq("id", dossierId);
  redirect("/espace/factures");
}

type MontureExtraite = {
  marque: string; modele: string; reference: string; coloris: string; calibre: string;
  ean: string | null; matiere: string; genre: string; prix_achat_ht: number | null;
  prix_vente_ttc: number | null; quantite: number;
};

export async function ajouterAuStock(runId: string) {
  const { supabase, output: o } = await lireRun(runId);
  for (const m of (o.montures as MontureExtraite[]) ?? []) {
    const cle = { marque: m.marque, reference: m.reference, coloris: m.coloris, calibre: m.calibre };
    const { data: existe } = await supabase.from("montures").select("id, quantite").match(cle).maybeSingle();
    if (existe) {
      await supabase.from("montures").update({ quantite: existe.quantite + m.quantite }).eq("id", existe.id);
    } else {
      await supabase.from("montures").insert({
        ...cle, modele: m.modele, ean: m.ean ?? "", matiere: m.matiere, genre: m.genre,
        fournisseur: (o.fournisseur as string) ?? "", prix_achat_ht: m.prix_achat_ht,
        prix_vente_ttc: m.prix_vente_ttc, quantite: m.quantite,
      });
    }
  }
  await supabase.from("taches").update({ statut: "fait" }).eq("type", "stock").contains("lien", { run_id: runId });
  redirect("/espace/stock");
}

export async function creerClient(runId: string) {
  const { supabase, output: o } = await lireRun(runId);
  const p = (o.patient ?? {}) as { nom?: string; prenom?: string; date_naissance?: string };
  const { error } = await supabase.from("clients").insert({
    nom: p.nom ?? "(à compléter)", prenom: p.prenom ?? "",
    date_naissance: /^\d{4}-\d{2}-\d{2}$/.test(p.date_naissance ?? "") ? p.date_naissance : null,
    notes: `Ordonnance lue le ${new Date().toLocaleDateString("fr-FR")}`,
  });
  if (error) throw new Error(error.message);
  revalidatePath("/espace");
}

// ---------------------------------------------------------------- Prises en charge (PEC)
type PecExtraite = {
  operation: "demande" | "annulation"; plateforme: string; organisme: string;
  beneficiaire: { nom: string | null; prenom: string | null };
  montant_demande_mutuelle: number; numero_pec: string | null; motif_annulation: string | null;
  etapes_portail: string[]; message_mutuelle: string | null; client_dossier: string | null;
};

export async function enregistrerPec(runId: string) {
  const { supabase, user, output, dossierId } = await lireRun(runId);
  const o = output as unknown as PecExtraite;
  const client = o.client_dossier ?? [o.beneficiaire.nom, o.beneficiaire.prenom].filter(Boolean).join(" ");
  const etapes = o.etapes_portail.map((e, i) => `${i + 1}. ${e}`).join("\n");

  if (o.operation === "demande") {
    await supabase.from("prises_en_charge").insert({
      dossier_id: dossierId, run_id: runId, client_nom: client, organisme: o.organisme,
      plateforme: o.plateforme, montant_demande: o.montant_demande_mutuelle, details: o,
    });
    await creerTache(supabase, user.id, {
      type: "pec", source: "agent", dossier_id: dossierId,
      titre: `Envoyer la demande de prise en charge — ${client} (${o.plateforme})`,
      detail: `Montant demandé : ${o.montant_demande_mutuelle} €\n\nÀ faire sur ${o.plateforme} :\n${etapes}`,
      lien: { run_id: runId },
    });
    if (dossierId) await supabase.from("dossiers").update({ etape: "devis" }).eq("id", dossierId);
    await noter(supabase, dossierId, `Demande de PEC préparée : ${o.organisme} via ${o.plateforme}, ${o.montant_demande_mutuelle} € demandés. En attente d'envoi.`, "ia");
  } else {
    const { data: pec } = await supabase.from("prises_en_charge").select("id")
      .eq("numero_pec", o.numero_pec ?? "").limit(1).maybeSingle();
    if (pec) {
      await supabase.from("prises_en_charge").update({
        statut: "annulation_demandee", motif: o.motif_annulation ?? "", updated_at: new Date().toISOString(),
      }).eq("id", pec.id);
    }
    await creerTache(supabase, user.id, {
      type: "pec", source: "agent", dossier_id: dossierId,
      titre: `Annuler la prise en charge n° ${o.numero_pec ?? "?"} — ${client} (${o.plateforme})`,
      detail: `Motif : ${o.motif_annulation ?? "—"}\n\nÀ faire sur ${o.plateforme} :\n${etapes}` +
        (o.message_mutuelle ? `\n\nMessage à envoyer si pas d'annulation en ligne :\n${o.message_mutuelle}` : "") +
        (pec ? "" : "\n\nPEC introuvable dans l'application : vérifier le numéro."),
      lien: { run_id: runId },
    });
    await noter(supabase, dossierId, `Annulation de la PEC n° ${o.numero_pec ?? "?"} préparée (${o.plateforme}). Motif : ${o.motif_annulation ?? "—"}.`, "ia");
  }
  revalidatePath("/espace");
  if (dossierId) redirect(`/espace/dossiers/${dossierId}`);
}

/** Suivi : envoyée, accordée (n°, montant, validité), refusée (motif → apprentissage), annulée. */
export async function majPec(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "pec_id");
  const statut = txt(form, "statut");
  const motif = txt(form, "motif");
  const numero = txt(form, "numero_pec");
  const montant = txt(form, "montant_accorde").replace(",", ".");
  const { data: avant } = await supabase.from("prises_en_charge").select("details").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!avant) return;
  const { data: pec } = await supabase.from("prises_en_charge")
    .update({
      statut, motif,
      ...(numero ? { numero_pec: numero } : {}),
      ...(montant ? { montant_accorde: Number(montant) } : {}),
      ...(txt(form, "date_validite") ? { date_validite: txt(form, "date_validite") } : {}),
      // Envoyée : l'état d'envoi est noté, et la preuve de dépôt seulement si un numéro est saisi (fusion des détails)
      ...(statut === "envoyee" ? { details: detailsApresEnvoi(avant.details, numero, new Date().toISOString()) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("id", id).eq("owner_id", user.id).select("dossier_id, run_id, client_nom, organisme").single();
  if (!pec) return;

  // Un accord ne vaut pas commande : le dossier ne passe à « Commandé » que si une commande est confirmée
  // avec sa référence dans le suivi de la vente
  const { data: dossier } = statut === "accordee" && pec.dossier_id
    ? await supabase.from("dossiers").select("etape, champs").eq("id", pec.dossier_id).eq("owner_id", user.id).maybeSingle()
    : { data: null };
  const commandee = dossier ? etapeCommandee(dossier.etape as string | null, dossier.champs) : null;

  const libelle: Record<string, string> = {
    envoyee: "envoyée", accordee: "ACCORDÉE", refusee: "REFUSÉE", annulee: "annulée",
  };
  await noter(supabase, pec.dossier_id, statut === "accordee"
    ? ligneAccord({ organisme: pec.organisme, numero, montant }, !!commandee, dossier?.etape as string | null | undefined)
    : `PEC ${pec.organisme} ${libelle[statut] ?? statut}` +
      (numero ? ` — n° ${numero}` : "") +
      (montant ? ` — ${montant} € accordés` : "") + (motif ? ` — motif : ${motif}` : "") + ".");

  // Un refus nourrit l'amélioration continue (sans donnée personnelle dans la leçon finale)
  if (statut === "refusee") {
    await supabase.from("retours").insert({
      run_id: pec.run_id, agent_id: "prise_en_charge", correct: false,
      commentaire: `Refus de prise en charge ${pec.organisme} : ${motif || "motif non précisé"}`,
    });
    await creerTache(supabase, user.id, {
      type: "pec", source: "agent", dossier_id: pec.dossier_id,
      titre: `PEC refusée — ${pec.client_nom}`,
      detail: `Motif : ${motif || "non précisé"}\nCorriger et renvoyer la demande, ou préparer une dérogation.`,
    });
  }
  if (commandee && pec.dossier_id) {
    await supabase.from("dossiers").update({ etape: commandee }).eq("id", pec.dossier_id).eq("owner_id", user.id).eq("etape", "devis");
  }
  if (pec.dossier_id) revalidatePath(`/espace/dossiers/${pec.dossier_id}`);
}

// ---------------------------------------------------------------- Retours / apprentissage
export async function donnerRetour(form: FormData) {
  const { supabase } = await requireUser();
  await supabase.from("retours").insert({
    run_id: txt(form, "run_id") || null, agent_id: txt(form, "agent_id"),
    correct: txt(form, "correct") === "oui",
    commentaire: txt(form, "commentaire"), correction: txt(form, "correction"),
  });
}

async function requireAdmin() {
  const { user } = await requireUser();
  // Rôle posé dans app_metadata (non modifiable par l'utilisateur), jamais user_metadata
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return createAdminClient();
}

/** Apprendre des tâches au robot : réservé au créateur de Miya (rôle admin), jamais à l'opticien. */
async function requireCreateur() {
  const r = await requireUser();
  if (r.user.app_metadata?.role !== "admin") redirect("/espace");
  return r;
}

export async function statuerLecon(id: string, statut: "validee" | "rejetee") {
  const admin = await requireAdmin();
  await admin.from("lecons").update({ statut }).eq("id", id);
  revalidatePath("/espace/admin");
}

/** Savoir-faire proposé par un opticien (gestes en mode démo) : le créateur le valide ou le rejette. */
export async function statuerSavoirFaire(id: string, valider: boolean) {
  const admin = await requireAdmin();
  if (valider) await admin.from("savoir_faire").update({ statut: "valide", partage: true, updated_at: new Date().toISOString() }).eq("id", id);
  else await admin.from("savoir_faire").delete().eq("id", id).eq("statut", "propose");
  revalidatePath("/espace/admin");
}

export async function ajouterLeconAdmin(form: FormData) {
  const admin = await requireAdmin();
  await admin.from("lecons").insert({
    agent_id: txt(form, "agent_id"), texte: txt(form, "texte"), origine: "admin", statut: "validee",
  });
  revalidatePath("/espace/admin");
}

/** Modifie le texte (et éventuellement valide immédiatement) une leçon ou une règle active. */
export async function modifierLeconAdmin(id: string, valider: boolean, form: FormData) {
  const admin = await requireAdmin();
  const texte = txt(form, "texte");
  if (!texte) return;
  const maj: Record<string, unknown> = { texte };
  if (valider) maj.statut = "validee";
  await admin.from("lecons").update(maj).eq("id", id);
  revalidatePath("/espace/admin");
}
// ---------------------------------------------------------------- Factures / paiements
export async function ajouterPaiement(form: FormData) {
  const { supabase } = await requireUser();
  const montant = Number(txt(form, "montant").replace(",", "."));
  if (!(montant > 0)) return;
  // Une facture préparée par Miya (brouillon) n'existe peut-être pas encore dans le logiciel : rien ne s'y encaisse
  const { data: facture } = await supabase.from("factures").select("statut").eq("id", txt(form, "facture_id")).maybeSingle();
  if (!facture || facture.statut === "brouillon" || facture.statut === "annulee") return;
  await supabase.from("paiements").insert({
    facture_id: txt(form, "facture_id"), montant, payeur: txt(form, "payeur"), mode: txt(form, "mode"),
  });
  revalidatePath("/espace/factures");
}

// ---------------------------------------------------------------- Stock
export async function majQuantite(id: string, delta: number) {
  const { supabase } = await requireUser();
  const { data } = await supabase.from("montures").select("quantite").eq("id", id).single();
  if (data) await supabase.from("montures").update({ quantite: Math.max(0, data.quantite + delta) }).eq("id", id);
  revalidatePath("/espace/stock");
}

// ---------------------------------------------------------------- Tâches
export async function terminerTache(id: string) {
  const { supabase, user } = await requireUser();
  await supabase.from("taches").update({ statut: "fait" }).eq("id", id).eq("owner_id", user.id);
  revalidatePath("/espace");
}

export async function supprimerTache(id: string) {
  const { supabase, user } = await requireUser();
  // Une tâche « À envoyer par Miya » (vérifier un dépôt, ajouter un accès) passe « fait » au lieu d'être effacée : sinon
  // le passage horaire suivant la recréerait (lib/taches-suppression.ts). Les autres sont effacées comme avant.
  const { supprimerTacheDuMagasin } = await import("@/lib/taches-suppression");
  await supprimerTacheDuMagasin(supabase, user.id, id);
  revalidatePath("/espace", "layout");
}

/**
 * Supprime les tâches « À faire » en double : garde la plus récente. Deux tâches au même titre qui portent sur des
 * choses différentes (autre dossier, autre mission, autre e-mail, autre document…) ne sont pas des doublons (cleDoublon).
 */
export async function supprimerDoublons() {
  const { supabase, user } = await requireUser();
  const { cleDoublon } = await import("@/lib/taches-fermeture");
  const { data } = await supabase.from("taches").select("id, titre, type, dossier_id, lien, facture_id")
    .eq("owner_id", user.id).eq("statut", "a_faire").order("created_at", { ascending: false });
  const vus = new Set<string>();
  const doublons: string[] = [];
  for (const t of data ?? []) {
    const cle = cleDoublon({ titre: String(t.titre ?? ""), type: String(t.type ?? ""), dossier_id: (t.dossier_id as string | null) ?? null,
      lien: t.lien, facture_id: (t.facture_id as string | null) ?? null });
    if (vus.has(cle)) doublons.push(t.id); else vus.add(cle);
  }
  if (doublons.length) await supabase.from("taches").delete().in("id", doublons).eq("owner_id", user.id);
  revalidatePath("/espace", "layout");
}

export async function envoyerBrouillon(form: FormData) {
  const { supabase, user } = await requireUser();
  // La tâche est relue en base (RLS) : on ne fait pas confiance au formulaire pour le dossier ou la PEC
  const { data: t } = await supabase.from("taches").select("id, dossier_id, lien").eq("id", txt(form, "tache_id")).maybeSingle();
  const lien = (t?.lien ?? {}) as { pec_id?: string | null };
  const pieces: { filename: string; content: Buffer; contentType?: string }[] = [];
  if (t?.dossier_id && form.get("joindre") === "on") {
    const { data: docs } = await supabase.from("documents").select("nom, type, chemin").eq("dossier_id", t.dossier_id).limit(10);
    for (const d of docs ?? []) {
      const { data: f } = await supabase.storage.from("documents").download(d.chemin as string);
      if (f) pieces.push({ filename: d.nom as string, content: Buffer.from(await f.arrayBuffer()), contentType: (d.type as string) || undefined });
    }
  }
  await envoyerEmail(user.id, { to: txt(form, "to"), subject: txt(form, "subject"), text: txt(form, "text"), pieces });
  if (t) await supabase.from("taches").update({ statut: "fait" }).eq("id", t.id);
  if (lien.pec_id) {
    // Envoi noté (details.etat_envoi), sans preuve de dépôt : un e-mail parti n'en est pas une, la fiche lit « Envoi à vérifier »
    const { data: demande } = await supabase.from("prises_en_charge").select("details").eq("id", lien.pec_id).eq("owner_id", user.id).maybeSingle();
    const maintenant = new Date().toISOString();
    await supabase.from("prises_en_charge").update({
      statut: "envoyee", updated_at: maintenant, ...(demande ? { details: detailsApresEnvoi(demande.details, null, maintenant) } : {}),
    }).eq("id", lien.pec_id).eq("owner_id", user.id);
  }
  if (t?.dossier_id) {
    await supabase.from("observations").insert({ owner_id: user.id, dossier_id: t.dossier_id, auteur: "opticien",
      texte: `E-mail envoyé à ${txt(form, "to")} : « ${txt(form, "subject")} »${pieces.length ? ` avec ${pieces.length} pièce(s) jointe(s)` : ""}.` });
  }
  revalidatePath("/espace");
}

// ---------------------------------------------------------------- Emails
export async function repondreEmail(form: FormData) {
  const { supabase, user } = await requireUser();
  const { data: e } = await supabase.from("emails").select("id, message_id, expediteur").eq("id", txt(form, "email_id")).single();
  if (!e) return;
  const to = e.expediteur.match(/<([^>]+)>/)?.[1] ?? e.expediteur;
  await envoyerEmail(user.id, {
    to, subject: txt(form, "subject"), text: txt(form, "text"),
    inReplyTo: e.message_id.startsWith("uid-") ? undefined : e.message_id,
  });
  await supabase.from("emails").update({ statut: "repondu", reponse: txt(form, "text") }).eq("id", e.id);
  await supabase.from("taches").update({ statut: "fait" }).contains("lien", { email_id: e.id });
  revalidatePath("/espace/emails");
}

export async function classerEmail(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("emails").update({ statut: "classe" }).eq("id", id);
  await supabase.from("taches").update({ statut: "fait" }).contains("lien", { email_id: id });
  revalidatePath("/espace/emails");
}

export async function releverMaintenant() {
  const { user } = await requireUser();
  await releverEmails(user.id);
  revalidatePath("/espace");
  revalidatePath("/espace/emails");
}

// ---------------------------------------------------------------- Coffre-fort des accès
/** Interface de connexion d'un logiciel à deux écrans (MyEasy) : 1 = magasin, 2 = utilisateur. */
const interfaceDe = (form: FormData) => (["1", "2"].includes(txt(form, "interface")) ? Number(txt(form, "interface")) : null);

export async function ajouterAcces(form: FormData) {
  const { supabase, user } = await requireUser();
  // Les consignes de navigation sont réservées à la créatrice de Miya
  const consignesAutorisees = user.app_metadata?.role === "admin";
  const url = txt(form, "url");
  if (!/^https:\/\//.test(url)) throw new Error("L'adresse doit commencer par https://");
  const mdp = txt(form, "mot_de_passe");
  const { error } = await supabase.from("acces").insert({
    nom: txt(form, "nom"), type: estTypeAcces(txt(form, "type")) ? txt(form, "type") : "autre", url, identifiant: txt(form, "identifiant"), interface: interfaceDe(form),
    // Vide si Chrome connaît déjà le mot de passe (robot du magasin)
    mot_de_passe_chiffre: mdp ? chiffrer(mdp) : "", consignes: consignesAutorisees ? txt(form, "consignes") : "",
  });
  if (error) throw new Error("Impossible d’enregistrer le site.");
  revalidatePath("/espace/acces");
}

export type LigneImport = {
  nom: string; url: string; identifiant: string; mot_de_passe: string;
  type: TypeAcces;
  /** mdp = compte (fichier des mots de passe) ; favori = adresse seule (fichier des favoris) */
  source: "mdp" | "favori";
  /** Logiciel à deux écrans (MyEasy) : 1 = interface magasin, 2 = interface utilisateur */
  interface?: 1 | 2 | null;
};
const MARQUE_FAVORI = "⭐ Favori importé de Chrome (adresse seule).";

/**
 * Import depuis Chrome (mots de passe CSV / favoris HTML) des seuls sites cochés par l'opticien.
 * Mots de passe chiffrés aussitôt ; même site + même identifiant = mise à jour, pas de doublon.
 */
// ---------------------------------------------------------------- Ce que Miya sait du magasin
export type FenetreSujet = {
  demandeId: string | null;
  sujet: { id: string; titre: string; icone: string; pourquoi: string; questions: Question[] };
  reponses: Record<string, string | string[]>;
  preremplies: string[];
};

async function fenetrePour(supabase: Db, userId: string, sujetId: string, demandeId: string | null): Promise<FenetreSujet | null> {
  const s = await trouverSujet(supabase, sujetId);
  if (!s) return null;
  const { data: m } = await supabase.from("magasins").select("parametres").eq("owner_id", userId).maybeSingle();
  const p = (m?.parametres ?? {}) as Record<string, unknown>;
  const connues = (p.connaissances ?? {}) as Connaissances;
  // Réglages de base de l'équipe Miya (cartes plateformes), puis réponses du questionnaire d'accueil
  const reprises = { ...depuisQuestionnaire(p), ...(await chargerDefautsPlateformes(supabase)) };
  const reponses: Record<string, string | string[]> = {};
  const preremplies: string[] = [];
  for (const q of s.questions) {
    if (connues[q.id]) reponses[q.id] = connues[q.id].valeur;
    else if (reprises[q.id] !== undefined) { reponses[q.id] = reprises[q.id]; preremplies.push(q.id); }
  }
  return { demandeId, sujet: { id: s.id, titre: s.titre, icone: s.icone, pourquoi: s.pourquoi, questions: s.questions }, reponses, preremplies };
}

/** La prochaine fenêtre « première fois » à montrer (ou rien). */
export async function demandeAPoser(): Promise<FenetreSujet | null> {
  const { supabase, user } = await requireUser();
  const maintenant = new Date().toISOString();
  const { data } = await supabase.from("connaissances_demandes").select("id, sujet")
    .or(`statut.eq.a_poser,and(statut.eq.plus_tard,plus_tard_jusqu_au.lt.${maintenant})`)
    .order("created_at").limit(1).maybeSingle();
  return data ? fenetrePour(supabase, user.id, data.sujet, data.id) : null;
}

/** Ouvrir un sujet à la demande (page « Ce que Miya sait ») pour répondre en avance ou modifier. */
export async function ouvrirSujet(sujetId: string): Promise<FenetreSujet | null> {
  const { supabase, user } = await requireUser();
  return fenetrePour(supabase, user.id, sujetId, null);
}

/** Réponses d'une fenêtre : enregistrer, plus tard (demain), ou « je ne sais pas ». */
export async function repondreSujet(sujetId: string, reponses: Record<string, string | string[]>, mode: "enregistrer" | "plus_tard" | "ignore") {
  const { supabase, user } = await requireUser();
  const s = await trouverSujet(supabase, sujetId);
  if (!s) return { ok: false };
  const maintenant = new Date();
  if (mode === "enregistrer") {
    const ids = new Set(s.questions.map((q) => q.id));
    const { data: m } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
    const p = (m?.parametres ?? {}) as Record<string, unknown>;
    const c = { ...((p.connaissances ?? {}) as Connaissances) };
    // Une réponse identique au réglage de base n'est pas figée chez le magasin : il suivra les mises à jour de l'équipe Miya
    const base = await chargerDefautsPlateformes(supabase);
    for (const [id, v] of Object.entries(reponses ?? {})) {
      if (!ids.has(id)) continue;
      const valeur = Array.isArray(v) ? v.map(String).slice(0, 50) : String(v ?? "").slice(0, 2000);
      if (Array.isArray(valeur) ? !valeur.length : !valeur.trim()) { delete c[id]; continue; }
      if (base[id] !== undefined && !Array.isArray(valeur) && valeur.trim() === base[id].trim()) { delete c[id]; continue; }
      c[id] = { valeur, source: "opticien", date: maintenant.toISOString() };
    }
    await supabase.from("magasins").update({ parametres: { ...p, connaissances: c } }).eq("owner_id", user.id);
  }
  await supabase.from("connaissances_demandes").upsert({
    owner_id: user.id, sujet: sujetId,
    statut: mode === "enregistrer" ? "repondu" : mode,
    plus_tard_jusqu_au: mode === "plus_tard" ? new Date(maintenant.getTime() + 24 * 3600_000).toISOString() : null,
    repondu_le: mode === "plus_tard" ? null : maintenant.toISOString(),
  }, { onConflict: "owner_id,sujet" });
  revalidatePath("/espace/connaissances");
  return { ok: true };
}

/** Mot de passe d'un site du magasin, affiché à la demande de l'opticien (jamais celui d'un autre magasin). */
export async function revelerMotDePasse(id: string): Promise<{ ok: boolean; mot_de_passe?: string }> {
  const { user } = await requireUser();
  const { data: a } = await createAdminClient().from("acces").select("mot_de_passe_chiffre")
    .eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!a?.mot_de_passe_chiffre) return { ok: false };
  try { return { ok: true, mot_de_passe: dechiffrer(a.mot_de_passe_chiffre) }; } catch { return { ok: false }; }
}

/**
 * Mode « compléter » : recroise un export Chrome avec les sites DÉJÀ enregistrés et remplit seulement
 * les champs vides (identifiant, mot de passe). N'ajoute aucun site, ne remplace rien de déjà rempli.
 */
export async function completerAccesChrome(lignes: { cible_id: string; identifiant: string; mot_de_passe: string }[]): Promise<{ ok: boolean; message: string }> {
  const { user } = await requireUser();
  if (!Array.isArray(lignes) || !lignes.length || lignes.length > 300) return { ok: false, message: "Rien à compléter." };
  // Lecture serveur filtrée sur le magasin : la colonne chiffrée n'est pas lisible par l'opticien
  const admin = createAdminClient();
  const { data: sites } = await admin.from("acces").select("id, identifiant, mot_de_passe_chiffre").eq("owner_id", user.id);
  const parId = new Map((sites ?? []).map((s) => [s.id as string, s]));
  let mdp = 0, ident = 0;
  for (const l of lignes) {
    const s = parId.get(String(l.cible_id));
    if (!s) continue; // jamais de nouveau site dans ce mode
    const maj: Record<string, string> = {};
    if (!s.identifiant && l.identifiant) { maj.identifiant = String(l.identifiant).slice(0, 200); ident++; }
    if (!s.mot_de_passe_chiffre && l.mot_de_passe) { maj.mot_de_passe_chiffre = chiffrer(String(l.mot_de_passe)); mdp++; }
    if (Object.keys(maj).length) {
      await admin.from("acces").update({ ...maj, consignes: "" }).eq("id", s.id).eq("owner_id", user.id).like("consignes", "⭐%");
      await admin.from("acces").update(maj).eq("id", s.id).eq("owner_id", user.id).not("consignes", "like", "⭐%");
    }
  }
  revalidatePath("/espace/acces");
  return { ok: true, message: `Complété : ${mdp} mot(s) de passe et ${ident} identifiant(s) ajoutés. Aucun site ajouté. Pensez à supprimer le fichier CSV.` };
}

export async function importerAccesChrome(lignes: LigneImport[]): Promise<{ ok: boolean; message: string }> {
  const { supabase, user } = await requireUser();
  if (!Array.isArray(lignes) || !lignes.length || lignes.length > 300) return { ok: false, message: "Rien à importer." };
  const { data: existants } = await supabase.from("acces").select("id, url, identifiant, consignes").eq("owner_id", user.id);
  const hote = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return ""; } };
  let crees = 0, mis = 0;
  for (const l of lignes) {
    let url: URL;
    try { url = new URL(String(l.url)); } catch { continue; }
    if (url.protocol !== "https:") continue;
    const type = estTypeAcces(l.type) ? l.type : "autre";
    const identifiant = String(l.identifiant ?? "").slice(0, 200);
    const mdp = String(l.mot_de_passe ?? "");
    // Favori : seulement si aucun site enregistré n'a déjà cette adresse (sinon il n'apporte rien)
    if (l.source === "favori") {
      if ((existants ?? []).some((a) => hote(a.url) === hote(url.href))) continue;
      await supabase.from("acces").insert({ nom: String(l.nom ?? "").slice(0, 80) || url.hostname, type, url: url.href,
        identifiant: "", mot_de_passe_chiffre: "", consignes: MARQUE_FAVORI });
      existants?.push({ id: "", url: url.href, identifiant: "", consignes: MARQUE_FAVORI });
      crees++; continue;
    }
    const deja = (existants ?? []).find((a) => hote(a.url) === hote(url.href) && ((a.identifiant ?? "") === identifiant || !a.identifiant));
    const champs = { nom: String(l.nom ?? "").slice(0, 80) || url.hostname, type, url: url.href, identifiant,
      interface: l.interface === 1 || l.interface === 2 ? l.interface : null,
      ...(mdp ? { mot_de_passe_chiffre: chiffrer(mdp) } : {}) };
    if (deja) {
      // Seule la mention « favori » est retirée : les consignes apprises par le robot restent
      await supabase.from("acces").update({ ...champs, ...(deja.consignes?.startsWith("⭐") ? { consignes: "" } : {}) }).eq("id", deja.id);
      deja.identifiant = identifiant; mis++; // un favori devient un compte ; le compte suivant du même site ne l'écrase pas
    } else {
      await supabase.from("acces").insert({ ...champs, mot_de_passe_chiffre: mdp ? chiffrer(mdp) : "" });
      existants?.push({ id: "", url: url.href, identifiant, consignes: "" }); crees++;
    }
  }
  revalidatePath("/espace/acces");
  return { ok: true, message: `${crees} site(s) ajouté(s), ${mis} mis à jour. Pensez à supprimer le fichier CSV de l'ordinateur.` };
}

/** Où travaille l'assistant : Chrome du PC du magasin (mots de passe enregistrés) ou serveur. */
export async function choisirRobot(robot: "cloud" | "local") {
  const { supabase, user } = await requireUser();
  await supabase.from("magasins").update({ robot }).eq("owner_id", user.id);
  revalidatePath("/espace/acces");
}

// ---------------------------------------------------------------- Robot Miya (PC du magasin)
export type EtatCode = { code?: string; expire?: string; erreur?: string } | null;

/** Code de jumelage à 8 caractères, valable 15 minutes, à saisir dans l'installateur du robot. */
export async function genererCodeRobot(): Promise<EtatCode> {
  const { user } = await requireUser();
  const { nouveauCode, hacher } = await import("@/lib/robot-miya");
  const code = nouveauCode();
  const expire = new Date(Date.now() + 15 * 60_000).toISOString();
  const admin = createAdminClient();
  await admin.from("codes_jumelage").delete().eq("owner_id", user.id); // un seul code valable à la fois
  const { error } = await admin.from("codes_jumelage").insert({ code_hash: hacher(code), owner_id: user.id, expire_le: expire });
  return error ? { erreur: "Code impossible à créer, réessayez." } : { code: `${code.slice(0, 4)}-${code.slice(4)}`, expire };
}

export async function revoquerRobot(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("robots_magasin").update({ revoque_le: new Date().toISOString() }).eq("id", id);
  revalidatePath("/espace/robot");
}

/** Le robot rouvrira son Chrome pour reconnecter le compte Google du magasin (au prochain signal de vie). */
export async function reconnecterGoogle(id: string) {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
  await supabase.from("magasins").update({ parametres: { ...((m?.parametres as object) ?? {}), robot_reconnecter_google: id } }).eq("owner_id", user.id);
  revalidatePath("/espace/robot");
}

export async function supprimerAcces(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("acces").delete().eq("id", id);
  revalidatePath("/espace/acces");
}

/** Supprime les sites cochés (ex. après un import). */
export async function supprimerAccesCoches(form: FormData) {
  const { supabase } = await requireUser();
  const ids = form.getAll("ids").map(String).filter(Boolean);
  if (ids.length) await supabase.from("acces").delete().in("id", ids);
  revalidatePath("/espace/acces");
}

/** Modifie un site ; mot de passe laissé vide = inchangé. */
export async function modifierAcces(form: FormData) {
  const { supabase, user } = await requireUser();
  const id = txt(form, "id");
  const url = txt(form, "url");
  // Revient sur la même vue (cartes / liste, filtres, page) que celle d'où vient la modification
  const base = txt(form, "retour").startsWith("/espace/acces") ? txt(form, "retour") : "/espace/acces";
  const retour = (q: string) => redirect(`${base}${base.includes("?") ? "&" : "?"}${q}#site-${id}`);
  if (!/^https:\/\//.test(url)) retour("erreur=adresse");
  const type = estTypeAcces(txt(form, "type")) ? txt(form, "type") : "autre";
  const mdp = txt(form, "mot_de_passe");
  // Les consignes de navigation sont réservées à la créatrice : celles d'un magasin restent telles quelles
  const consignesAutorisees = user.app_metadata?.role === "admin";
  const { error } = await supabase.from("acces").update({
    nom: txt(form, "nom"), type, url, identifiant: txt(form, "identifiant"),
    // Les consignes se règlent dans « Mutuelles et plateformes » : modifier un accès ne les efface jamais
    ...(consignesAutorisees && form.has("consignes") ? { consignes: txt(form, "consignes") } : {}),
    interface: interfaceDe(form),
    ...(mdp ? { mot_de_passe_chiffre: chiffrer(mdp) } : {}),
    ...(form.get("effacer_mdp") === "on" && !mdp ? { mot_de_passe_chiffre: "" } : {}),
  }).eq("id", id);
  revalidatePath("/espace/acces");
  retour(error ? "erreur=enregistrement" : `ok=${id}`);
}

// ---------------------------------------------------------------- Apprendre au robot
/** Démonstration : le robot ouvre le site et passe la main ; vos gestes deviennent une procédure. */
export async function lancerApprentissage(form: FormData) {
  const { supabase } = await requireCreateur();
  const accesId = txt(form, "acces_id");
  const tache = txt(form, "titre");
  if (!accesId || !tache) return { ok:false, message:"Choisissez un site et indiquez la tâche." };
  const { data: m, error } = await supabase.from("missions").insert({
    acces_id: accesId, type: "apprentissage", titre: `Apprendre : ${tache}`, donnees: { titre_tache: tache },
    instructions: `Démonstration par l'opticien : « ${tache} ».`, statut: "en_attente",
  }).select("id").single();
  if (error || !m) return { ok:false, message:"La démonstration n’a pas pu être créée. Vérifiez les missions avant de réessayer." };
  redirect(`/espace/missions/${m.id}`);
}

export async function ecrireSavoirFaire(form: FormData) {
  const { supabase } = await requireCreateur();
  const titre = txt(form, "titre");
  const procedure = txt(form, "procedure");
  if (!titre || !procedure) return {ok:false,message:"Indiquez le nom et les étapes de la procédure."};
  const accesId = txt(form, "acces_id") || null;
  const { data: a } = accesId ? await supabase.from("acces").select("nom").eq("id", accesId).maybeSingle() : { data: null };
  // Appris par le créateur : partagé à tous les magasins qui ont ce site
  const { data, error } = await supabase.from("savoir_faire").insert({
    acces_id: accesId, titre, procedure, origine: "ecrit", site: a?.nom ?? null, partage: true, statut: "valide",
  }).select("id").single();
  if (error || !data) return {ok:false,message:"La procédure n’a pas pu être enregistrée. Vérifiez la bibliothèque avant de réessayer."};
  revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
  redirect(`/espace/admin/taches/${data.id}?cree=1#etapes`);
}

export async function majSavoirFaire(form: FormData) {
  const { supabase } = await requireCreateur();
  await supabase.from("savoir_faire").update({
    titre: txt(form, "titre"), procedure: txt(form, "procedure"), updated_at: new Date().toISOString(),
  }).eq("id", txt(form, "id"));
  revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
}

/** ▶️ Lancer un savoir-faire tout de suite, et regarder le robot le faire en direct. */
export async function lancerSavoirFaire(id: string) {
  const { supabase, user } = await requireCreateur();
  const { data: sf } = await supabase.from("savoir_faire").select("id, titre, procedure, acces_id").eq("id", id).maybeSingle();
  if (!sf) return;
  const missionId = await missionDepuisSavoir(supabase, user.id, sf, "manuel");
  if (missionId) redirect(`/espace/missions/${missionId}`);
}

/** Planifier un savoir-faire (tous les jours, chaque semaine ou chaque mois, à une heure donnée). */
export async function planifierSavoirFaire(form: FormData) {
  const { supabase } = await requireCreateur();
  const frequence = txt(form, "frequence");
  await supabase.from("planifications").insert({
    savoir_faire_id: txt(form, "savoir_faire_id"), frequence, heure: Number(txt(form, "heure") || 9),
    jour_semaine: frequence === "hebdomadaire" ? Number(txt(form, "jour_semaine") || 1) : null,
    jour_mois: frequence === "mensuel" ? Number(txt(form, "jour_mois") || 1) : null,
  });
  revalidatePath("/espace/admin/automatisations"); revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
}

export async function basculerPlanification(id: string, actif: boolean) {
  const { supabase } = await requireCreateur();
  await supabase.from("planifications").update({ actif }).eq("id", id);
  revalidatePath("/espace/admin/automatisations"); revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
}

export async function supprimerPlanification(id: string) {
  const { supabase } = await requireCreateur();
  await supabase.from("planifications").delete().eq("id", id);
  revalidatePath("/espace/admin/automatisations"); revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
}

// ---------------------------------------------------------------- Historique
export async function supprimerHistorique(id: string) {
  const { supabase } = await requireUser();
  await supabase.from("agent_runs").delete().eq("id", id);
  revalidatePath("/espace/historique");
}

export async function viderHistorique() {
  const { supabase, user } = await requireUser();
  await supabase.from("agent_runs").delete().eq("owner_id", user.id);
  revalidatePath("/espace/historique");
}

/** Reformule des gestes bruts (mode démo) en procédure claire : un seul petit appel à Claude. */
export async function mettreAuPropre(id: string) {
  const { supabase } = await requireCreateur();
  const { data: sf, error: lectureErreur } = await supabase.from("savoir_faire").select("titre, procedure").eq("id", id).maybeSingle();
  if (lectureErreur || !sf) return { ok:false, message:"La procédure est introuvable ou inaccessible." };
  let procedure:string;
  try {
  ({ procedure } = await appelerClaude({
    system: `Tu rédiges des procédures pour l'assistant d'un magasin d'optique. À partir de gestes bruts enregistrés
(clics, saisies, commentaires de l'opticien), écris des étapes numérotées courtes, avec les noms exacts des menus,
boutons et champs. Remplace les valeurs propres au cas (nom du client, numéros, montants, dates, coordonnées de clic)
par ce qu'elles représentent. Ne garde aucune donnée personnelle.`,
    schema: zod.object({ procedure: zod.string() }),
    effort: "low", fichiers: [],
    suivi: { route: "mise_au_propre", categorie: "simple" },
    texte: `Tâche : « ${sf.titre} »\nGestes bruts :\n${sf.procedure}`,
  }));
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    return { ok:false, message: /credit balance is too low|insufficient.credit|credit balance/i.test(message)
      ? "Miya ne peut pas reformuler la procédure : crédits de l’API Anthropic insuffisants. La procédure enregistrée n’a pas été modifiée."
      : "La reformulation a échoué. La procédure enregistrée n’a pas été modifiée." };
  }
  const { error } = await supabase.from("savoir_faire").update({ procedure, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return { ok:false, message:"La reformulation n’a pas pu être enregistrée." };
  revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
  return { ok:true, message:"Procédure reformulée et enregistrée." };
}

/** Mode démo : aucun appel à Claude, aucun crédit consommé. */
export async function basculerModeDemo(actif: boolean) {
  const { supabase, user } = await requireUser();
  // Réglé par la créatrice de Miya (page Clients) : un magasin ne bascule plus lui-même
  if (user.app_metadata?.role !== "admin") redirect("/espace/reglages");
  // Le mode réel (crédits Claude) est réservé aux magasins abonnés ; le créateur peut toujours basculer
  if (!actif && user.app_metadata?.role !== "admin") {
    const { data: abo } = await supabase.from("abonnements").select("statut").maybeSingle();
    if (abo && abo.statut !== "actif") redirect("/espace/reglages?abonnement=requis");
  }
  await supabase.from("magasins").update({ mode_demo: actif }).eq("owner_id", user.id);
  revalidatePath("/espace", "layout");
}

export async function supprimerSavoirFaire(id: string) {
  const { supabase } = await requireCreateur();
  // Une mini-tâche encore utilisée ne se supprime pas (la base le refuse aussi)
  if (parentsDe(await noeudsTaches(supabase), id).some((p) => p.direct)) redirect(`/espace/apprendre?erreur=utilisee`);
  const { error } = await supabase.from("savoir_faire").delete().eq("id", id);
  if (error) redirect(`/espace/apprendre?erreur=garde`);
  revalidatePath("/espace/apprendre"); revalidatePath("/espace/admin/taches", "layout");
}

/** Toutes les tâches visibles du créateur, pour vérifier les dépendances entre elles. */
async function noeudsTaches(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"]): Promise<Noeud[]> {
  const { data } = await supabase.from("savoir_faire").select("id, titre, etapes, procedure");
  return (data ?? []).map((r) => ({ id: r.id as string, titre: r.titre as string, etapes: etapesDe(r) }));
}

// ---------------------------------------------------------------- Admin : tâches de Miya
/** Nouvelle tâche (brouillon non publié), puis ouverture de l'éditeur étape par étape. */
export async function creerTacheMiya(form: FormData) {
  const { supabase } = await requireCreateur();
  const titre = txt(form, "titre");
  const accesId = txt(form, "acces_id") || null;
  if (!titre) return {ok:false,message:"Indiquez le nom de la tâche."};
  const { data: a } = accesId ? await supabase.from("acces").select("nom").eq("id", accesId).maybeSingle() : { data: null };
  const declencheur = DECLENCHEURS.some((d) => d.id === txt(form, "declencheur")) ? txt(form, "declencheur") : "manuel";
  const { data, error } = await supabase.from("savoir_faire").insert({
    titre, acces_id: accesId, site: a?.nom ?? null, declencheur, origine: "ecrit", procedure: "", etapes: [],
    partage: true, statut: "valide", publie: false,
  }).select("id").single();
  if (error || !data) return {ok:false,message:"La tâche n’a pas pu être créée. Vérifiez la bibliothèque avant de réessayer."};
  revalidatePath("/espace/admin/taches");
  redirect(`/espace/admin/taches/${data.id}#etapes`);
}

export type TacheMiyaSaisie = {
  titre: string; description: string; acces_id: string | null; declencheur: string; etapes: Etape[];
};

/** Enregistre la tâche telle qu'écrite dans l'éditeur (la procédure du robot suit les étapes). */
export async function enregistrerTacheMiya(id: string, t: TacheMiyaSaisie): Promise<{ ok: boolean; message: string }> {
  const { supabase } = await requireCreateur();
  // Les accès nommés par les étapes (sites complémentaires, accès d'une étape) : gardés seulement s'ils sont lisibles
  // par la créatrice, avec leur nom (id et nom seulement, jamais d'identifiant de connexion)
  const idsAcces = [...new Set((t.etapes ?? []).flatMap((e) => [e.acces_id, ...(Array.isArray(e.autres_acces_ids) ? e.autres_acces_ids : [])])
    .filter((x): x is string => typeof x === "string" && UUID.test(x)))];
  const { data: accesLus } = idsAcces.length ? await supabase.from("acces").select("id, nom").in("id", idsAcces) : { data: [] };
  const nomsAcces = new Map((accesLus ?? []).map((a) => [a.id as string, String(a.nom ?? "")]));
  // Le plan appris par démonstration reste celui de la base (l'éditeur peut porter une valeur dépassée)
  const { data: actuel } = await supabase.from("savoir_faire").select("etapes").eq("id", id).maybeSingle();
  const etapes = etapesAEnregistrer(t.etapes ?? [], {
    id, principal: t.acces_id || null, nomsAcces, conditionValide: (c) => Object.hasOwn(CONDITIONS_VENTE, c),
    proposition: actuel ? etapesDe(actuel)[0]?.proposition_surveillee ?? null : null,
  });
  if (!t.titre.trim()) return { ok: false, message: "Donnez un titre à la tâche." };
  if (t.etapes.some((e) => ["si", "sinon"].includes(e.mode ?? "") && (!e.condition || !Object.hasOwn(CONDITIONS_VENTE, e.condition)))) {
    return { ok: false, message: "Choisissez une condition pour chaque étape conditionnelle." };
  }
  // Dépendances : références existantes, pas de boucle, 6 niveaux au plus (vérifié aussi par la base)
  const problemes = verifierEtapes(await noeudsTaches(supabase), id, etapes);
  if (problemes.length) return { ok: false, message: problemes.join(" ") };
  const { data: a } = t.acces_id ? await supabase.from("acces").select("nom").eq("id", t.acces_id).maybeSingle() : { data: null };
  if (t.acces_id && !a) return { ok: false, message: "Ce site n'est pas dans vos Sites & accès : choisissez-en un autre." };
  const { error } = await supabase.from("savoir_faire").update({
    titre: t.titre.trim(), description: t.description.trim(), acces_id: t.acces_id || null, site: a?.nom ?? null,
    declencheur: DECLENCHEURS.some((d) => d.id === t.declencheur) ? t.declencheur : "manuel",
    etapes, updated_at: new Date().toISOString(),
  }).eq("id", id);
  if (error) return { ok: false, message: messageGardeFou(error.message) ?? "Enregistrement impossible : " + error.message };
  // Procédure lisible, mini-tâches développées (recalculée aussi à chaque lancement)
  const complete = await procedureComplete(supabase, id);
  await supabase.from("savoir_faire").update({ procedure: complete?.procedure ?? procedureDepuisEtapes(etapes) }).eq("id", id);
  revalidatePath("/espace/admin/taches", "layout");
  const parents = parentsDe(await noeudsTaches(supabase), id);
  return {
    ok: true,
    message: `Enregistré (${etapes.length} étape(s)).` + (parents.length
      ? ` Cette mini-tâche est utilisée par ${parents.length} tâche(s) : pensez à les tester.` : ""),
  };
}

/** Remet une tâche dans l'état d'une version enregistrée (la version actuelle est elle-même sauvegardée). */
export async function restaurerVersionTache(versionId: number) {
  const { supabase } = await requireCreateur();
  const { data: v } = await supabase.from("savoir_faire_versions")
    .select("savoir_faire_id, titre, description, procedure, etapes, declencheur, acces_id, site").eq("id", versionId).maybeSingle();
  if (!v) redirect("/espace/admin/taches?erreur=version");
  const id = v.savoir_faire_id as string;
  const etapes = etapesDe(v);
  const problemes = verifierEtapes(await noeudsTaches(supabase), id, etapes);
  if (problemes.length) redirect(`/espace/admin/taches/${id}?erreur=restauration&detail=${encodeURIComponent(problemes.join(" "))}`);
  const champs = {
    titre: v.titre, description: v.description ?? "", procedure: v.procedure ?? "", etapes: v.etapes ?? [],
    declencheur: v.declencheur ?? "manuel", acces_id: v.acces_id, site: v.site, updated_at: new Date().toISOString(),
  };
  const { data: existe } = await supabase.from("savoir_faire").select("id").eq("id", id).maybeSingle();
  // Tâche supprimée : elle revient en brouillon (jamais republiée automatiquement)
  const { error } = existe
    ? await supabase.from("savoir_faire").update(champs).eq("id", id)
    : await supabase.from("savoir_faire").insert({ id, ...champs, origine: "ecrit", partage: true, statut: "valide", publie: false });
  if (error) redirect(`/espace/admin/taches${existe ? `/${id}` : ""}?erreur=restauration&detail=${encodeURIComponent(messageGardeFou(error.message) ?? error.message)}`);
  const complete = await procedureComplete(supabase, id);
  if (complete?.procedure) await supabase.from("savoir_faire").update({ procedure: complete.procedure }).eq("id", id);
  revalidatePath("/espace/admin/taches", "layout");
  redirect(`/espace/admin/taches/${id}?restauree=1`);
}

/**
 * La version d'une action n'a pas de champ « site » à l'écran. Sans accès, elle prend celui du magasin qui correspond
 * à sa fiche (relié à la fiche, sinon du même nom) quand il n'y en a qu'un ; sinon l'accès se choisit dans la version.
 */
async function relierAccesSiVersion(supabase: Db, ownerId: string, id: string, sf: { acces_id?: string | null }) {
  const { data: liens } = await supabase.from("methodes_competences").select("plateforme, fiche").eq("methode_id", id).limit(1);
  const lien = liens?.[0];
  if (!lien) return;
  const choisi = accesAUtiliser(accesDeLaFiche(await accesDuMagasin(ownerId), { cle: lien.fiche as string | null, nom: lien.plateforme as string }));
  const { data: maj } = choisi
    ? await supabase.from("savoir_faire").update({ acces_id: choisi.id }).eq("id", id).eq("owner_id", ownerId).is("acces_id", null).select("id").maybeSingle()
    : { data: null };
  if (!choisi || !maj) redirect(`/espace/admin/taches/${id}?erreur=acces`);
  sf.acces_id = choisi.id;
}

/** Le robot ouvre le site et vous regarde faire : vos gestes remplacent les étapes de cette tâche. */
export async function montrerTacheMiya(id: string, form?: FormData) {
  const { supabase, user } = await requireCreateur();
  const { data: sf } = await supabase.from("savoir_faire").select("titre, acces_id, procedure, etapes").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (sf && !sf.acces_id) await relierAccesSiVersion(supabase, user.id, id, sf);
  if (!sf?.acces_id) redirect(`/espace/admin/taches/${id}?erreur=site`);
  let configuration = null;
  let proposition = null;
  if (form && txt(form, "entrainement") === "1") {
    if (!entrainementAutorise(user.id)) return { ok: false, message: "Entraînement supervisé indisponible pour ce magasin." };
    const [{ data: acces }, { data: magasin }] = await Promise.all([
      supabase.from("acces").select("url").eq("id", sf.acces_id).eq("owner_id", user.id).maybeSingle(),
      supabase.from("magasins").select("nom").eq("owner_id", user.id).maybeSingle(),
    ]);
    if (!acces) return { ok: false, message: "Vérifiez que l’accès HTTPS du site est bien configuré." };
    const compte = txt(form, "compte_visible");
    const bouton = txt(form, "bouton_recherche");
    const resultat = txt(form, "region_resultats");
    const champ = txt(form, "champ_existant");
    if (compte && bouton && resultat) {
      const session = sessionEntrainement(acces.url, { compte, bouton, resultat });
      if (!session) return { ok: false, message: "Vérifiez l’adresse HTTPS du site et les réglages avancés." };
      configuration = session;
      if (champ) {
        const plan = sf.procedure.trim() && creerPlanRecherche(crypto.randomUUID(), champ, session);
        if (!plan) return { ok: false, message: "Enregistrez d’abord la procédure existante et le libellé de son champ de recherche." };
        proposition = { accesId: sf.acces_id, session, plan };
      }
    } else {
      const auto = configurationEntrainement(acces.url, compte || magasin?.nom || undefined);
      if (!auto) return { ok: false, message: "L’accès du site doit utiliser une adresse HTTPS valide." };
      configuration = auto;
    }
  }
  const { data: m } = await supabase.from("missions").insert({
    acces_id: sf.acces_id, type: "apprentissage", titre: `Apprendre : ${sf.titre}`,
    autres_acces_ids: sitesComplementairesDe(etapesDe(sf), sf.acces_id),
    donnees: { titre_tache: sf.titre, savoir_faire_id: id, ...(configuration ? { entrainement: configuration, mode_formation: "montrer" } : {}) },
    instructions: "Démonstration par le créateur de Miya.", statut: proposition ? "terminee" : "en_attente",
    ...(proposition ? { resultat: { proposition_surveillee: proposition } } : {}),
  }).select("id").single();
  if (m) redirect(proposition ? `/espace/admin/taches/${id}#validation-procedure` : `/espace/missions/${m.id}`);
  return { ok: false, message: "La démonstration n’a pas pu être créée." };
}

/** Mode 2 — Miya fait, je la corrige : démarre sans IA depuis les étapes existantes et enregistre les corrections ciblées. */
export async function corrigerTacheMiya(id: string, form?: FormData) {
  const { supabase, user } = await requireCreateur();
  if (!entrainementAutorise(user.id)) return { ok: false, message: "Apprentissage progressif indisponible pour ce magasin." };
  const { data: sf } = await supabase.from("savoir_faire").select("id, titre, procedure, acces_id, etapes").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (sf && !sf.acces_id) await relierAccesSiVersion(supabase, user.id, id, sf);
  if (!sf?.acces_id) redirect(`/espace/admin/taches/${id}?erreur=site`);
  if (!sf.procedure.trim() && !etapesDe(sf).length) redirect(`/espace/admin/taches/${id}?erreur=etapes`);
  const reference = form ? txt(form, "reference_recherche") : "";
  const { data: m } = await supabase.from("missions").insert({
    acces_id: sf.acces_id, type: "executer_savoir_faire", titre: `Miya fait, je la corrige : ${sf.titre}`,
    autres_acces_ids: sitesComplementairesDe(etapesDe(sf), sf.acces_id),
    instructions: "Exécution progressive sans IA avec correction ciblée.", statut: reference ? "a_valider" : "en_attente",
    donnees: { savoir_faire_id: id, entrainement_progressif: true, mode_formation: "corriger" },
  }).select("id").single();
  if (!m) return { ok: false, message: "La session de correction n’a pas pu être créée." };
  if (reference && reference.length <= 200) {
    const { error } = await supabase.from("commandes_mission").insert({ mission_id: m.id, type: "texte", donnees: { texte: reference } });
    if (error) return { ok: false, message: "Impossible de transmettre la référence fictive au robot." };
    const { error: lancement } = await supabase.from("missions").update({ statut: "en_attente" }).eq("id", m.id).eq("statut", "a_valider");
    if (lancement) {
      await supabase.from("commandes_mission").update({ donnees: {}, traite: true }).eq("mission_id", m.id);
      return { ok: false, message: "La session de correction n’a pas démarré." };
    }
  }
  redirect(`/espace/missions/${m.id}`);
}

export async function publierProcedureSurveillee(id: string, missionId: string) {
  const { supabase, user } = await requireCreateur();
  if (!entrainementAutorise(user.id)) return;
  const [{ data: sf }, { data: demo }] = await Promise.all([
    supabase.from("savoir_faire").select("etapes, procedure, acces_id, updated_at").eq("owner_id", user.id).eq("id", id).maybeSingle(),
    supabase.from("missions").select("resultat").eq("owner_id", user.id).eq("id", missionId)
      .in("type", ["apprentissage", "executer_savoir_faire"]).eq("statut", "terminee").contains("donnees", { savoir_faire_id: id }).maybeSingle(),
  ]);
  const proposition = lireEntrainement((demo?.resultat as Record<string, unknown> | null)?.proposition_surveillee);
  if (!sf || !proposition || proposition.accesId !== sf.acces_id) redirect(`/espace/admin/taches/${id}?erreur=procedure`);
  // Seule une référence opaque figure dans la bibliothèque. Le plan et son compte restent dans la mission privée.
  const [premiere, ...suite] = etapesDe(sf);
  const { data: publie, error } = await supabase.from("savoir_faire").update({
    etapes: [{ ...(premiere ?? { texte: "Rechercher dans le navigateur." }), proposition_surveillee: missionId }, ...suite],
    updated_at: new Date().toISOString(),
  }).eq("owner_id", user.id).eq("id", id).eq("updated_at", sf.updated_at).select("id").maybeSingle();
  if (error || !publie) redirect(`/espace/admin/taches/${id}?erreur=procedure`);
  revalidatePath(`/espace/admin/taches/${id}`);
}

export async function testerTacheMiya(id: string, form?: FormData) {
  const { supabase, user } = await requireCreateur();
  const { data: sf } = await supabase.from("savoir_faire").select("id, titre, procedure, acces_id, etapes").eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (sf && !sf.acces_id) await relierAccesSiVersion(supabase, user.id, id, sf);
  if (!sf?.acces_id) redirect(`/espace/admin/taches/${id}?erreur=site`);
  const publiee = etapesDe(sf)[0]?.proposition_surveillee;
  const aProcedureEcrite = Boolean(sf.procedure.trim() || etapesDe(sf).length);
  const pilote = entrainementAutorise(user.id);
  const iaExplicite = form?.get("mode_historique") === "1";
  const modeTest = planifierTestTache({
    pilote,
    iaAutoriseeExplicitement: iaExplicite,
    planPublie: Boolean(publiee),
    aProcedureEcrite,
  });
  if (modeTest === "indisponible") {
    if (!aProcedureEcrite) redirect(`/espace/admin/taches/${id}?erreur=etapes`);
    return { ok: false, message: "Le test gratuit sans IA n’est pas activé pour ce magasin. Vérifiez l’autorisation du magasin pilote." };
  }
  if (modeTest === "supervise" && publiee) {
    const reference = form ? txt(form, "reference_recherche") : "";
    if (!reference || reference.length > 200) return { ok: false, message: "Saisissez la référence à rechercher." };
    // Valeur transmise par la file de commandes et effacée à la prise en charge par le robot.
    const { data: m } = await supabase.from("missions").insert({
      acces_id: sf.acces_id, type: "executer_savoir_faire", titre: `Test surveillé : ${sf.titre}`,
      instructions: "Recherche surveillée.", statut: "a_valider",
      donnees: { savoir_faire_id: id, entrainement_rejeu: publiee, mode_formation: "tester" },
    }).select("id").single();
    if (!m) return { ok: false, message: "Le test surveillé n’a pas pu être créé." };
    const { error } = await supabase.from("commandes_mission").insert({ mission_id: m.id, type: "texte", donnees: { texte: reference } });
    if (error) return { ok: false, message: "Impossible de transmettre la référence au robot." };
    const { error: lancement } = await supabase.from("missions").update({ statut: "en_attente" }).eq("id", m.id).eq("statut", "a_valider");
    if (lancement) {
      await supabase.from("commandes_mission").update({ donnees: {}, traite: true }).eq("mission_id", m.id);
      return { ok: false, message: "Le test surveillé n’a pas démarré." };
    }
    redirect(`/espace/missions/${m.id}`);
  }
  if (modeTest === "progressif") {
    const reference = form ? txt(form, "reference_recherche") : "";
    const { data: m } = await supabase.from("missions").insert({
      acces_id: sf.acces_id, type: "executer_savoir_faire", titre: `Tester Miya : ${sf.titre}`,
      autres_acces_ids: sitesComplementairesDe(etapesDe(sf), sf.acces_id),
      instructions: "Test progressif sans IA depuis la procédure écrite.", statut: reference ? "a_valider" : "en_attente",
      donnees: { savoir_faire_id: id, entrainement_progressif: true, mode_formation: "tester" },
    }).select("id").single();
    if (!m) return { ok: false, message: "Le test progressif n’a pas pu être créé." };
    if (reference && reference.length <= 200) {
      const { error } = await supabase.from("commandes_mission").insert({ mission_id: m.id, type: "texte", donnees: { texte: reference } });
      if (error) return { ok: false, message: "Impossible de transmettre la référence fictive au robot." };
      const { error: lancement } = await supabase.from("missions").update({ statut: "en_attente" }).eq("id", m.id).eq("statut", "a_valider");
      if (lancement) {
        await supabase.from("commandes_mission").update({ donnees: {}, traite: true }).eq("mission_id", m.id);
        return { ok: false, message: "Le test progressif n’a pas démarré." };
      }
    }
    redirect(`/espace/missions/${m.id}`);
  }
  if (!sf.procedure.trim()) redirect(`/espace/admin/taches/${id}?erreur=etapes`);
  const missionId = await missionDepuisSavoir(supabase, user.id, sf, "manuel");
  if (missionId) redirect(`/espace/missions/${missionId}`);
}

/** Publier = la tâche devient une option pour tous les opticiens qui ont ce site. */
export async function publierTacheMiya(id: string, publie: boolean) {
  const { supabase } = await requireCreateur();
  await supabase.from("savoir_faire").update({ publie, ...(publie ? { partage: true } : {}), updated_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/espace/admin/taches", "layout");
}

export async function supprimerTacheMiya(id: string) {
  const { supabase } = await requireCreateur();
  // Une mini-tâche encore utilisée ne se supprime pas : on affiche les tâches concernées
  if (parentsDe(await noeudsTaches(supabase), id).some((p) => p.direct)) redirect(`/espace/admin/taches/${id}?erreur=utilisee`);
  const { error } = await supabase.from("savoir_faire").delete().eq("id", id);
  if (error) redirect(`/espace/admin/taches/${id}?erreur=restauration&detail=${encodeURIComponent(messageGardeFou(error.message) ?? error.message)}`);
  revalidatePath("/espace/admin/taches", "layout");
  redirect("/espace/admin/taches?supprimee=1");
}

/** Opticien : lance une tâche publiée sur un dossier, avec son propre accès au site. */
export async function lancerTacheMiya(form: FormData) {
  const { supabase, user } = await requireUser();
  const dossierId = txt(form, "dossier_id") || null;
  const { data: sf } = await supabase.from("savoir_faire").select("id, titre, procedure, site, publie")
    .eq("id", txt(form, "tache_id")).eq("publie", true).maybeSingle();
  if (!sf) return;
  // Une seule recherche d'accès : ce magasin seulement, le site de la tâche par son nom, sinon le logiciel du magasin
  const choix = await chercherAcces(supabase, user.id, { site: sf.site });
  if (!choix.acces) {
    // Le motif et la tâche permettent au tableau de bord d'afficher le message exact (accès absent, ou non utilisé)
    if (!dossierId) redirect(`/espace/tableau?manque=${encodeURIComponent(siteNomme(sf.site) ? String(sf.site).trim() : "votre logiciel")}&motif=${encodeURIComponent(choix.motif)}&tache=${encodeURIComponent(String(sf.id))}`);
    await noter(supabase, dossierId, messageAccesManquant(sf.titre, sf.site, choix.motif), "ia");
    revalidatePath(`/espace/dossiers/${dossierId}`);
    return;
  }
  // Jamais deux fois la même opération sur un dossier : la mission déjà en cours est ouverte
  const deja = dossierId ? await missionEnCoursDuDossier(supabase, user.id, dossierId, { type: "executer_savoir_faire", savoirFaireId: sf.id }) : null;
  if (deja) {
    await noter(supabase, dossierId, `« ${sf.titre} » est déjà en cours sur ce dossier : je ne la lance pas une deuxième fois.`, "ia");
    redirect(`/espace/missions/${deja}`);
  }
  // Depuis un dossier, la mission emporte le dossier ; les autorisations du magasin s'appliquent toujours
  const missionId = await missionDepuisSavoir(supabase, user.id, { ...sf, acces_id: choix.acces.id }, "manuel", dossierId,
    "", [], undefined, { autorisations: true });
  // Pas de mission (le magasin s'en occupe lui-même) : le message est déjà dans le fil du dossier
  if (dossierId && missionId) await noter(supabase, dossierId, `Tâche Miya lancée : ${sf.titre}.`);
  if (dossierId) revalidatePath(`/espace/dossiers/${dossierId}`);
  if (missionId) redirect(`/espace/missions/${missionId}`);
  // Depuis le tableau de bord, sans mission : la tâche « à faire par vous » et son motif sont dans la liste de tâches
  if (!dossierId) {
    revalidatePath("/espace", "layout");
    redirect("/espace/a-traiter");
  }
}

// ---------------------------------------------------------------- Missions du robot navigateur
export type EtatMission = {
  titre: string; statut: string; maj: string; image: string | null;
  type?: string;
  tacheFormationId?: string;
  modeFormation?: "montrer" | "corriger" | "tester" | null;
  etapes: { t: string; texte: string }[]; resultat: Record<string, unknown>; dossierId: string | null;
  /** La mission attend mais aucun robot n'est allumé pour ce magasin. */
  robotAbsent: "local" | "cloud" | null;
  /** La mission attend parce que le robot est occupé sur une autre (et peut-être vous y attend). */
  occupe: { id: string; titre: string; attendVous: boolean; demande: string | null } | null;
};

const COMMANDES = ["prendre", "rendre", "pause", "terminer", "clic", "double_clic", "texte", "touche", "defiler", "consigne", "arreter"] as const;

/** Mission en double ou plus utile : supprimée si elle n'a pas démarré, arrêtée proprement sinon. */
export async function annulerMission(id: string) {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("statut, resultat").eq("id", id).maybeSingle();
  if (!m) return;
  // Une mission en pause (ou son repli « besoin de vous » avant la migration) a déjà avancé : elle est arrêtée (son
  // journal reste lisible), pas supprimée
  const { pauseDeLaMission, STATUT_EN_PAUSE } = await import("@/lib/mission-pause");
  const enPause = pauseDeLaMission(m) !== null;
  if (m.statut === "en_cours" || m.statut === "prise_en_main" || enPause) {
    if (!enPause) await supabase.from("commandes_mission").insert({ mission_id: id, type: "arreter" });
    await supabase.from("missions").update({
      statut: "annulee",
      resultat: { raison: "Arrêtée par l’opticien." },
      updated_at: new Date().toISOString(),
    }).eq("id", id).in("statut", ["en_attente", "en_cours", "prise_en_main", STATUT_EN_PAUSE, ...(enPause ? [m.statut as string] : [])]);
    // Les tâches de la mission (échec, aide, prise en main) n'ont plus lieu d'être : fermées, pas supprimées
    await fermerTachesDeMission(supabase, user.id, id, "La mission a été arrêtée.");
  } else {
    const { data: supprimee } = await supabase.from("missions").delete().eq("id", id).select("id");
    if (supprimee?.length) await fermerTachesDeMission(supabase, user.id, id, "La mission a été supprimée.");
  }
  revalidatePath("/espace/missions");
  revalidatePath(`/espace/missions/${id}`);
  revalidatePath("/espace");
}

/** Prise en main en direct : un geste de l'opticien transmis au robot (clic, saisie, touche…). */
export async function envoyerCommande(missionId: string, type: (typeof COMMANDES)[number], donnees: Record<string, unknown> = {}) {
  if (!COMMANDES.includes(type)) return { ok: false };
  const { supabase, user } = await requireUser();
  const { data: mission } = await supabase.from("missions").select("statut, resultat")
    .eq("id", missionId).eq("owner_id", user.id).maybeSingle();
  if (!mission) return { ok: false };
  const { statut } = mission;
  const autorise = type === "arreter" || type === "consigne" || type === "pause" || type === "terminer"
    ? ["en_attente", "en_cours", "prise_en_main"].includes(statut)
    : type === "prendre" ? statut === "en_cours" : statut === "prise_en_main";
  const { pauseDeLaMission, STATUT_EN_PAUSE } = await import("@/lib/mission-pause");
  // Mission en pause (ou son repli « besoin de vous » avant la migration) : « Arrêter » la ferme (aucun robot n'y
  // travaille, aucune commande à lui laisser)
  const arretEnPause = type === "arreter" && pauseDeLaMission(mission) !== null;
  if (!autorise && !arretEnPause) return { ok: false };
  // Mission pas encore partie : mise en pause tout de suite (rien n'est fait, le robot ne la prend plus). Avant la
  // migration « en_pause », ou si le robot vient de la prendre, la commande lui est laissée : il s'arrête au prochain geste.
  if (type === "pause" && statut === "en_attente" && await mettreEnPauseAvantDepart(supabase, user.id, missionId)) {
    revalidatePath("/espace/missions");
    revalidatePath(`/espace/missions/${missionId}`);
    return { ok: true };
  }
  const { error } = arretEnPause ? { error: null }
    : await supabase.from("commandes_mission").insert({ mission_id: missionId, type, donnees });
  if (!error && type === "arreter") {
    await supabase.from("missions").update({
      statut: "annulee",
      resultat: { raison: "Arrêtée par l’opticien." },
      updated_at: new Date().toISOString(),
    }).eq("id", missionId).eq("owner_id", user.id).in("statut", ["en_attente", "en_cours", "prise_en_main", STATUT_EN_PAUSE, ...(arretEnPause ? [statut] : [])]);
    await fermerTachesDeMission(supabase, user.id, missionId, "La mission a été arrêtée.");
    revalidatePath("/espace/missions");
    revalidatePath(`/espace/missions/${missionId}`);
  }
  return { ok: !error };
}

/**
 * « Mettre en pause » d'une mission qui attend encore le robot : elle passe « en_pause » sans que rien soit fait.
 * Seulement si elle est toujours « en_attente » et de ce magasin. Faux si la base refuse encore « en_pause » ou si le
 * robot vient de la prendre : la commande lui est alors laissée.
 */
async function mettreEnPauseAvantDepart(supabase: Awaited<ReturnType<typeof requireUser>>["supabase"], ownerId: string, missionId: string) {
  const { STATUT_EN_PAUSE, phrasePause } = await import("@/lib/mission-pause");
  const { data: m } = await supabase.from("missions").select("donnees, resultat").eq("id", missionId).eq("owner_id", ownerId).maybeSingle();
  if (!m) return false;
  const maintenant = new Date().toISOString();
  const donnees = { ...((m.donnees ?? {}) as Record<string, unknown>), pause_par: "page", pause_le: maintenant };
  const { data, error } = await supabase.from("missions").update({
    statut: STATUT_EN_PAUSE, donnees, updated_at: maintenant,
    resultat: { ...((m.resultat ?? {}) as Record<string, unknown>), raison: phrasePause({ par: "page", repli: false }), pause: "page" },
  }).eq("id", missionId).eq("owner_id", ownerId).eq("statut", "en_attente").select("id");
  return !error && !!data?.length;
}

/** Vue « En direct » : dernier écran du robot + ses étapes (appelée toutes les 2 s par la page). */
export async function etatMission(id: string): Promise<EtatMission | null> {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions")
    .select("titre, statut, type, donnees, journal, capture, resultat, dossier_id, updated_at").eq("id", id).maybeSingle();
  if (!m) return null;
  let image: string | null = null;
  if (m.capture) {
    const { data } = await supabase.storage.from("documents").createSignedUrl(m.capture, 60);
    // Paramètre de version : force le navigateur à recharger la nouvelle capture
    image = data?.signedUrl ? `${data.signedUrl}&v=${encodeURIComponent(m.updated_at)}` : null;
  }
  // Un robot a-t-il donné signe de vie dans les 30 dernières secondes ?
  let robotAbsent: EtatMission["robotAbsent"] = null;
  let occupe: EtatMission["occupe"] = null;
  if (m.statut === "en_attente") {
    // Une autre mission du magasin occupe-t-elle le robot ?
    // Une mission mise en pause (repli « besoin de vous » avant la mise à jour de la base) n'occupe pas le robot
    const { estEnPause } = await import("@/lib/mission-pause");
    const { data: autres } = await supabase.from("missions").select("id, titre, statut, journal, resultat")
      .in("statut", ["en_cours", "prise_en_main", "besoin_humain"]).neq("id", id)
      .order("updated_at", { ascending: false }).limit(5);
    const autre = (autres ?? []).find((x) => !estEnPause(x)) ?? null;
    if (autre) {
      const attendVous = autre.statut !== "en_cours";
      occupe = { id: autre.id, titre: autre.titre, attendVous, demande: attendVous ? questionDuRobot(autre.journal) : null };
    }
  }
  if (m.statut === "en_attente" && !occupe) {
    const { data: mag } = await supabase.from("magasins").select("robot").maybeSingle();
    const mode = (mag?.robot ?? "cloud") as "local" | "cloud";
    const { data: vus } = await supabase.from("robots_actifs").select("vu_le").eq("mode", mode)
      .gte("vu_le", new Date(Date.now() - 30_000).toISOString()).limit(1);
    if (!vus?.length) robotAbsent = mode;
  }
  const formation = (m.donnees ?? {}) as { savoir_faire_id?: unknown; mode_formation?: unknown; entrainement?: unknown; entrainement_progressif?: unknown; entrainement_rejeu?: unknown };
  const estFormation = m.type === "apprentissage" || Boolean(formation.entrainement || formation.entrainement_progressif || formation.entrainement_rejeu);
  const modeFormation = formation.mode_formation === "montrer" || formation.mode_formation === "corriger" || formation.mode_formation === "tester"
    ? formation.mode_formation : m.type === "apprentissage" ? "montrer" : null;
  return {
    robotAbsent, occupe,
    tacheFormationId: estFormation && user.app_metadata?.role === "admin" &&
      typeof formation.savoir_faire_id === "string" ? formation.savoir_faire_id : undefined,
    modeFormation,
    titre: m.titre, statut: m.statut, type: m.type, maj: m.updated_at, image, dossierId: m.dossier_id,
    etapes: ((m.journal ?? []) as { t: string; texte: string }[]).slice(-40),
    resultat: (m.resultat ?? {}) as Record<string, unknown>,
  };
}
/**
 * Relance une mission. Une reprise après pause budget NE remet PAS le compteur à zéro : le plafond de la mission est
 * cumulé (toutes reprises comprises) et seule la créatrice peut l'augmenter (supplément, page Consommation IA).
 * Rend le refus (message en clair, rien n'est écrit) quand la reprise n'est pas permise ; sinon rien.
 */
export async function reprendreMission(id: string): Promise<{ ok: false; message: string; dossierId?: string | null } | undefined> {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, owner_id, statut, instructions, journal, donnees, resultat, dossier_id, titre, type, acces_id, autres_acces_ids, document_ids").eq("id", id).maybeSingle();
  if (!m) return;
  // Mission en pause (« Reprendre ») : seulement celle de ce magasin ; elle repart d'où elle s'était arrêtée, comme une reprise
  const { donneesSansMarquePause, resultatSansMarquePause, STATUT_EN_PAUSE } = await import("@/lib/mission-pause");
  if (m.statut === STATUT_EN_PAUSE && m.owner_id !== user.id) return;
  if (m.statut === "pause_budget") {
    const { data: dispo, error } = await createAdminClient().rpc("ia_disponible", { p_owner: user.id, p_operation: m.id });
    const d = (dispo ?? {}) as { installe?: boolean; reste?: number | null };
    if (error || !d.installe || (d.reste !== null && d.reste !== undefined && (!Number.isFinite(Number(d.reste)) || Number(d.reste) <= 0))) {
      redirect("/espace/missions?info=budget");
    }
  }
  // « Miya prépare, je valide » : le bouton de validation de l'opticien accorde le geste que le robot attend.
  // Seul ce chemin écrit l'accord ; une relance depuis la conversation ne le fait jamais.
  const donneesLues = (m.donnees ?? {}) as Record<string, unknown>;
  const geste = donneesLues.validation_geste as Record<string, unknown> | undefined;
  // Mission prévue par un formulaire de tâche (« Dossier existant », « Tâche du magasin »), pas encore partie : « Valider
  // et lancer » la fait partir comme « Lancer maintenant », après avoir relu les autorisations du magasin et l'état du
  // dossier (demarrerPrevue) ; arrêtée et signalée si le magasin ne la permet plus.
  const { prevueParFormulaire } = await import("@/lib/mission-prevue");
  if (geste?.etat !== "demandee" && prevueParFormulaire({ statut: m.statut as string, donnees: m.donnees })) {
    const { demarrerPrevue } = await import("@/lib/tache-serveur");
    // Facturation d'un dossier sur une plateforme où l'opticien facture lui-même : la consigne et la règle partent avec
    // elle, écrites par demarrerPrevue dans la même mise à jour (lecture impossible : rien ne change)
    const { repriseAvecFacturationPortail } = await import("@/lib/savoirs");
    const portailPrevue = await repriseAvecFacturationPortail(supabase, m.owner_id as string,
      m as Parameters<typeof repriseAvecFacturationPortail>[2], (m.instructions as string | null) ?? null);
    await demarrerPrevue(supabase, { id: m.id as string, owner_id: user.id, donnees: portailPrevue.donnees ?? m.donnees,
      instructions: portailPrevue.instructions ?? m.instructions, dossier_id: m.dossier_id, titre: m.titre },
      new Date(), { feuVert: true });
    revalidatePath("/espace/missions");
    revalidatePath(`/espace/missions/${id}`);
    if (m.dossier_id) revalidatePath(`/espace/dossiers/${m.dossier_id}`);
    return;
  }
  // Mission de facturation d'un dossier dont la facture est déjà faite (lib/envoi-par-miya-serveur.ts, même garde
  // qu'une nouvelle mission et même chemin que « Relancer l'envoi ») : elle repart avec la consigne d'envoi seul, jamais
  // une nouvelle facture. Refusée, sans rien écrire, quand Miya dit l'avoir déjà déposée, que l'accès au portail manque,
  // qu'une autre mission s'en occupe ou que la facture est déjà envoyée (ou à facturer par l'opticien sur son portail).
  const { noterRepriseEnvoi, repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
  const envoi = await repriseEnvoiFacture(supabase, m.owner_id as string, m);
  if (envoi.genre === "refus") return { ok: false, message: envoi.message, dossierId: (m.dossier_id as string | null) ?? null };
  // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : une mission qui fait une demande de
  // prise en charge ne repart pas (refus, rien n'est écrit) ; les autres repartent comme avant
  const { refusRepriseLunettes } = await import("@/lib/pec-mixte-lecture");
  const attenteLunettes = await refusRepriseLunettes(supabase, m.owner_id as string, m);
  if (attenteLunettes) return { ok: false, message: attenteLunettes, dossierId: (m.dossier_id as string | null) ?? null };
  const accord = m.statut === "a_valider" && geste?.etat === "demandee"
    ? { donnees: { ...donneesLues, validation_geste: { ...geste, etat: "accordee", accordee_le: new Date().toISOString(), accordee_par: user.id } } }
    : {};
  // Mission de facturation créée sans la messagerie du magasin : elle la reçoit à la relance (sauf « Je m'en occupe »)
  // Les accès lus sont ceux du magasin de la mission, jamais ceux d'un autre compte
  // Les sites que sa tâche donne aujourd'hui au magasin (site complémentaire ajouté depuis) la rejoignent aussi
  const { autresALaReprise } = await import("@/lib/savoirs");
  const autresAvant = ((m.autres_acces_ids ?? []) as string[]);
  const autres = await autresALaReprise(supabase, m.owner_id as string, { type: m.type as string, titre: m.titre as string, donnees: m.donnees,
    dossier_id: (m.dossier_id as string | null) ?? null, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant });
  // Les documents actuels du dossier rejoignent les pièces de la mission (facture rangée lors d'un essai précédent,
  // pièce ajoutée par l'opticien) : rien n'est retiré, seulement ce dossier et ce magasin
  const { piecesALaReprise } = await import("@/lib/pieces-reprise");
  const pieces = await piecesALaReprise(supabase, m.owner_id as string, m);
  // Plateforme où l'opticien facture lui-même (« Qui facture sur le portail », La norme) : la consigne et la règle sont
  // relues à chaque relance (réglage changé depuis, ou mission créée avant lui). Lecture impossible : rien ne change.
  const { facturationPortailALaRelance } = await import("@/lib/savoirs");
  const { donneesAvecReglePortail, instructionsAvecFacturationPortail } = await import("@/lib/facturation-portail");
  const portail = await facturationPortailALaRelance(supabase, m.owner_id as string, m);
  const instructionsLues = estUneReprise(m) ? instructionsDeReprise(m.instructions as string | null) : (m.instructions as string | null);
  // Le site du dossier (plateforme, ou mutuelle dont le magasin a l'accès) relu aujourd'hui : où aller, sans rien demander
  const { instructionsSitesALaReprise } = await import("@/lib/savoirs");
  const instructionsSites = await instructionsSitesALaReprise(supabase, m.owner_id as string, m, instructionsLues);
  const instructionsPortail = portail ? instructionsAvecFacturationPortail(instructionsSites, portail.regle) : instructionsSites;
  // Facture déjà faite : « ne refais jamais de facture » en tête, une seule fois ; laissée à Miya, avec « il reste à la
  // déposer sur X »
  const { donneesALaReprise, instructionsALaReprise } = await import("@/lib/envoi-par-miya");
  const instructions = instructionsALaReprise(envoi, instructionsPortail);
  const donneesPrevues = (portail ? donneesAvecReglePortail(accord.donnees ?? donneesLues, portail.regle) : null) ?? accord.donnees;
  // Une mission relancée n'est plus « réglée » (« C'est réglé », facture faite) : donnees.reglee est retiré, rien d'autre
  const { donneesSansReglee } = await import("@/lib/missions-reglees");
  const donneesRelance = donneesSansReglee(donneesPrevues ?? donneesLues) ?? donneesPrevues;
  // Une mission qui repart n'est plus « en pause » : donnees.pause_par, pause_le et resultat.pause sont retirés, rien
  // d'autre (une marque restée d'une pause plus ancienne ferait lire une interruption plus tard comme une pause)
  const sansMarque = donneesSansMarquePause(donneesRelance ?? donneesLues);
  const donneesReprise = sansMarque !== (donneesRelance ?? donneesLues) ? sansMarque : donneesRelance;
  // La trace de la reprise pour le dépôt (donnees.relance_envoi), comme « Relancer l'envoi »
  const donnees = envoi.genre === "depot" ? donneesALaReprise(envoi, donneesReprise ?? donneesLues, new Date().toISOString()) : donneesReprise;
  const resultat = resultatSansMarquePause(m.resultat);
  // Mission déjà commencée : consulter d'abord l'état réel, ne jamais recommencer un dépôt au résultat incertain.
  // Le statut lu est revérifié : deux reprises simultanées n'en font qu'une.
  const { data: relancee } = await supabase.from("missions").update({
    statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString(),
    ...(estUneReprise(m) || instructions !== m.instructions ? { instructions } : {}),
    ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
    ...(pieces ? { document_ids: pieces } : {}),
    ...(donnees ? { donnees } : {}),
    ...(resultat !== m.resultat ? { resultat } : {}),
  }).eq("id", id).eq("statut", m.statut).in("statut", ["a_valider", "echec", "besoin_humain", "attente_document", "pause_budget", "annulee", STATUT_EN_PAUSE]).select("id");
  // Une demande de pause restée sans suite (mission en pause, ou clic resté sans effet avant) ne remet pas en pause la
  // mission qui repart
  if (relancee?.length) {
    await supabase.from("commandes_mission").update({ traite: true }).eq("mission_id", id).eq("type", "pause").eq("traite", false);
  }
  // Mission relancée : ses anciennes tâches (échec, aide, prise en main) sont fermées, la nouvelle course dira où elle en est
  if (relancee?.length) await fermerTachesDeMission(supabase, user.id, id, "La mission a été relancée.");
  if (relancee?.length && envoi.genre === "depot" && m.dossier_id) await noterRepriseEnvoi(supabase, m.owner_id as string, m.dossier_id as string, envoi);
  revalidatePath("/espace/missions");
  revalidatePath(`/espace/missions/${id}`);
}

/**
 * La même reprise pour les formulaires (« Reprendre », « Valider et lancer ») : un refus laisse la mission telle quelle ;
 * aucun message ne revient à l'écran, donc Miya dit pourquoi dans la conversation du dossier (une seule fois) et
 * l'opticien y est mené (« à vérifier » : « C’est déposé » ou « Pas déposée » sous la facture ; accès à ajouter…).
 */
export async function relancerMission(id: string): Promise<void> {
  const refus = await reprendreMission(id);
  if (refus?.dossierId) await direLeRefus(refus.dossierId, refus.message);
}

/** Un refus de reprise venu d'un formulaire : la note de Miya dans la conversation du dossier, puis le dossier. */
async function direLeRefus(dossierId: string, message: string): Promise<never> {
  const { supabase, user } = await requireUser();
  const { noterRefusReprise } = await import("@/lib/envoi-par-miya-serveur");
  await noterRefusReprise(supabase, user.id, dossierId, message);
  revalidatePath(`/espace/dossiers/${dossierId}`);
  redirect(`/espace/dossiers/${dossierId}#conversation`);
}

/**
 * Après une pause, le robot a bloqué la reprise (action sensible déjà faite, document déjà récupéré…).
 * L'opticien confirme avoir vérifié sur la plateforme : la reprise est autorisée, l'historique est gardé.
 */
export async function verifierEtReprendreMission(id: string) {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("owner_id, statut, donnees, instructions, type, titre, dossier_id, document_ids, acces_id, autres_acces_ids").eq("id", id).maybeSingle();
  if (!m || m.statut !== "besoin_humain") return;
  const donnees = { ...((m.donnees ?? {}) as Record<string, unknown>) };
  const reprise = donnees.reprise as Record<string, unknown> | undefined;
  if (!reprise?.attente_verification) return;
  // Mission de facturation, facture déjà faite : la même garde que « Reprendre » (lib/envoi-par-miya-serveur.ts). Le
  // clic répond à la vérification du dernier geste de CETTE mission (« peut-être déposée ») : il ne la bloque plus, et le
  // dépôt repart avec « vérifie d'abord sur le portail qu'elle n'y est pas déjà ». Une autre mission qui dit l'avoir
  // déposée, un accès manquant, une facture déjà envoyée… : refus, la mission reste telle quelle et Miya dit pourquoi
  // dans la conversation du dossier.
  const { noterRepriseEnvoi, repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
  const envoi = await repriseEnvoiFacture(supabase, m.owner_id as string, { ...m, id } as Parameters<typeof repriseEnvoiFacture>[2], { verifiee: true });
  if (envoi.genre === "refus") {
    if (m.dossier_id) await direLeRefus(m.dossier_id as string, envoi.message);
    return;
  }
  donnees.reprise = { ...reprise, attente_verification: false, verifiee: true, verifiee_par: user.id, verifiee_le: new Date().toISOString() };
  // Les documents actuels du dossier rejoignent les pièces de la mission (comme relancerMission)
  const { piecesALaReprise } = await import("@/lib/pieces-reprise");
  const pieces = await piecesALaReprise(supabase, m.owner_id as string, m);
  // Plateforme où l'opticien facture lui-même : consigne et règle relues, comme à la relance
  const { facturationPortailALaRelance } = await import("@/lib/savoirs");
  const { donneesAvecReglePortail, instructionsAvecFacturationPortail } = await import("@/lib/facturation-portail");
  const portail = await facturationPortailALaRelance(supabase, m.owner_id as string, m);
  // Le site du dossier relu aujourd'hui, comme à la relance
  const { instructionsSitesALaReprise } = await import("@/lib/savoirs");
  const instructions = await instructionsSitesALaReprise(supabase, m.owner_id as string, m, instructionsDeReprise(m.instructions as string | null)) ?? "";
  // Les sites que sa tâche donne aujourd'hui au magasin la rejoignent (comme relancerMission) ; rien n'est retiré
  const { autresALaReprise } = await import("@/lib/savoirs");
  const autresAvant = ((m.autres_acces_ids ?? []) as string[]);
  const autres = await autresALaReprise(supabase, m.owner_id as string, { type: m.type as string, titre: m.titre as string, donnees: m.donnees,
    dossier_id: (m.dossier_id as string | null) ?? null, acces_id: (m.acces_id as string | null) ?? null, autres_acces_ids: autresAvant });
  // Une mission qui repart n'est plus « réglée » : donnees.reglee est retiré, rien d'autre
  const { donneesSansReglee } = await import("@/lib/missions-reglees");
  const donneesReprise = (portail ? donneesAvecReglePortail(donnees, portail.regle) : null) ?? donnees;
  // Facture déjà faite : « ne refais jamais de facture » en tête (et le dépôt, avec sa trace, si elle est laissée à Miya)
  const { donneesALaReprise, instructionsALaReprise } = await import("@/lib/envoi-par-miya");
  const instructionsPortail = portail ? instructionsAvecFacturationPortail(instructions, portail.regle) : instructions;
  // Reprise prudente : l'état réel d'abord, jamais un dépôt au résultat incertain recommencé
  const { data: repartie } = await supabase.from("missions").update({
    statut: "en_attente", tentatives: 0, updated_at: new Date().toISOString(),
    donnees: donneesALaReprise(envoi, donneesSansReglee(donneesReprise) ?? donneesReprise, new Date().toISOString()),
    instructions: instructionsALaReprise(envoi, instructionsPortail) ?? instructionsPortail,
    ...(pieces ? { document_ids: pieces } : {}),
    ...(autres.join() !== autresAvant.join() ? { autres_acces_ids: autres } : {}),
  }).eq("id", id).eq("statut", "besoin_humain").select("id");
  // L'opticien a vérifié : l'« envoi à vérifier » est réglé avec les autres tâches de la mission
  if (repartie?.length) await fermerTachesDeMission(supabase, user.id, id, "Vous avez vérifié l’envoi : la mission a été relancée.", "verifie");
  if (repartie?.length && envoi.genre === "depot" && m.dossier_id) await noterRepriseEnvoi(supabase, m.owner_id as string, m.dossier_id as string, envoi);
  revalidatePath("/espace/missions");
}

// ---------------------------------------------------------------- Réglages
export async function majMagasin(form: FormData) {
  const { supabase, user } = await requireUser();
  const champs = ["nom", "adresse", "siret", "numero_adeli", "finess", "telephone", "email", "mentions_facture"];
  const valeurs = Object.fromEntries(champs.map((c) => [c, txt(form, c)]));
  const { data: avant } = await supabase.from("magasins").select("nom, adresse, siret, numero_adeli, finess, telephone, email, mentions_facture, parametres").eq("owner_id", user.id).maybeSingle();
  const { error } = await supabase.from("magasins").update(valeurs).eq("owner_id", user.id);
  // La correction est aussi reportée dans les réglages que le robot lit, par fusion : seuls les champs changés
  const reglages = avant && !error
    ? identiteDansParametres(avant.parametres as Record<string, unknown> | null, avant, valeurs, new Date().toISOString())
    : null;
  // Le texte en clair des réponses (« reglages_magasin »), lu lui aussi par le robot, est refait avec la correction :
  // une seule valeur partout. Catalogue illisible : l'ancien texte est gardé tel quel.
  if (reglages?.reglages_magasin && typeof reglages.reglages_magasin === "object") {
    try {
      reglages.reglages_magasin = reglagesEnClair(await catalogueInscription(user.id, true), reponsesDepuis(reglages).reponses);
    } catch { /* texte d'avant gardé */ }
  }
  if (reglages) await supabase.from("magasins").update({ parametres: reglages }).eq("owner_id", user.id);
  revalidatePath("/espace", "layout");
}

export type EtatBoite = { error?: string; ok?: boolean };

export async function connecterBoiteMail(_: EtatBoite, form: FormData): Promise<EtatBoite> {
  const { supabase, user } = await requireUser();
  const cfg = {
    email: txt(form, "email"), utilisateur: txt(form, "utilisateur") || txt(form, "email"),
    imap_host: txt(form, "imap_host"), imap_port: Number(txt(form, "imap_port") || 993),
    smtp_host: txt(form, "smtp_host"), smtp_port: Number(txt(form, "smtp_port") || 465),
  };
  const pass = txt(form, "mot_de_passe");
  try {
    await testerImap({ host: cfg.imap_host, port: cfg.imap_port, user: cfg.utilisateur, pass });
  } catch {
    return { error: "Connexion impossible : vérifiez le serveur et le mot de passe (mot de passe d'application pour Gmail/Outlook)." };
  }
  const { error } = await supabase.from("boites_mail")
    .upsert({ owner_id: user.id, ...cfg, mot_de_passe_chiffre: chiffrer(pass), dernier_uid: 0 }, { onConflict: "owner_id" });
  if (error) return { error: error.message };
  revalidatePath("/espace/reglages");
  return { ok: true };
}

export async function basculerPlanif(id: string, actif: boolean) {
  const { supabase } = await requireUser();
  await supabase.from("taches_planifiees").update({ actif }).eq("id", id);
  revalidatePath("/espace/reglages");
  revalidatePath("/espace/admin/automatisations");
}

export async function enregistrerPointDepart(id: string | null, form: FormData) {
  const { supabase, user } = await requireCreateur();
  const creer = txt(form, "processus") === "nouveau";
  const processusId = creer ? crypto.randomUUID() : txt(form, "processus");
  const lignesExigences = (nom: string) => [...new Set(txt(form, nom).split("\n").map((ligne) => ligne.trim()).filter(Boolean))];
  const champ = txt(form, "condition_champ");
  const valeur = txt(form, "condition_valeur");
  const magasinsIds = [...new Set(form.getAll("magasins").map(String))].filter(Boolean);
  // Ce qui est déjà enregistré : un champ, une pièce ou un réglage que le formulaire ne présente pas garde sa valeur.
  const { data: existant } = id ? await supabase.from("points_depart").select("requis, documents, condition_information")
    .eq("id", id).eq("owner_id", user.id).maybeSingle() : { data: null };
  let niveaux: ReturnType<typeof repartirReglages> | null = null;
  if (form.has("reglages")) {
    let brut: unknown = null;
    try { brut = JSON.parse(txt(form, "reglages")); } catch { /* refusé juste après */ }
    const saisis = reglagesSchema.safeParse(brut);
    if (!saisis.success) return { ok: false, message: "Vérifiez le niveau de chaque champ et de chaque pièce." };
    niveaux = repartirReglages(existant ?? { requis: [], documents: [], condition_information: null }, saisis.data);
  }
  const etapeEntree = form.has("etape_entree") ? txt(form, "etape_entree") || null : undefined;
  const lu = pointSchema.safeParse({
    nom: txt(form, "nom"), description: txt(form, "description"), objectif: txt(form, "objectif"), processus_id: processusId,
    requis: niveaux?.requis ?? lignesExigences("requis"), documents: niveaux?.documents ?? lignesExigences("documents"), deja_realise: txt(form, "deja_realise"),
    position: txt(form, "position"), magasin_id: null, magasins_ids: magasinsIds, actif: form.has("actif"), publie: form.has("publie"),
    contexte: txt(form, "contexte"), condition_information: champ || valeur ? { champ, valeur } : null, etape_entree: etapeEntree,
  });
  if (!lu.success) return { ok: false, message: "Vérifiez le nom, le processus et les prérequis du point de départ." };
  const p = lu.data;
  if (p.condition_information && !p.requis.includes(p.condition_information.champ)) {
    return { ok: false, message: "La condition doit utiliser une information nécessaire de ce point de départ." };
  }
  // « Facultatif » et « Requis si… » vont dans condition_information. Sans condition, on ne les écrit que si
  // « Nouvelle vente » sait les lire sans bloquer la vente ; sinon les réglages déjà enregistrés sont gardés
  // tant que le départ a une condition, et la colonne est vidée quand il n'en a plus (elle bloquerait ses ventes).
  const tolerante = lectureTolerante(conditionsManquantes);
  const finsEcrites = Boolean(niveaux) && (Boolean(p.condition_information) || tolerante);
  const finsVoulues = Boolean(niveaux && (niveaux.fins.facultatifs.length || Object.keys(niveaux.fins.requis_si).length));
  const ligne = { ...p, condition_information: conditionInformation(existant?.condition_information, p.condition_information ?? null, finsEcrites ? niveaux!.fins : undefined, tolerante) };
  const enAttente = finsVoulues && !finsEcrites
    ? " « Facultatif » et « Requis si… » ne sont pas encore enregistrés : « Nouvelle vente » ne sait pas encore les lire sans bloquer la vente." : "";
  if (magasinsIds.length) {
    const { data: magasins } = await createAdminClient().from("magasins").select("owner_id").in("owner_id", magasinsIds);
    if (new Set(magasins?.map((magasin) => magasin.owner_id)).size !== magasinsIds.length) {
      return { ok: false, message: "Un des magasins sélectionnés n’est plus disponible." };
    }
  }
  if (creer) {
    const titre = txt(form, "processus_titre").slice(0, 120);
    const numeros = zod.array(zod.string().regex(/^[1-9]\d{0,3}$/)).min(1).max(20).safeParse(form.getAll("processus_etape"));
    if (!titre || !numeros.success || new Set(numeros.data).size !== numeros.data.length) {
      return { ok: false, message: "Indiquez le nom du processus et vérifiez ses étapes." };
    }
    const noeuds = await noeudsTaches(supabase);
    const brouillons: { id: string; titre: string; description: string; etapes: Etape[]; procedure: string; declencheur: string; publie: boolean }[] = [];
    const etapes: Etape[] = [];
    for (const [position, numero] of numeros.data.entries()) {
      const champ = (nom: string) => txt(form, `processus_${numero}_${nom}`);
      const texte = champ("texte").slice(0, 120);
      const mode = zod.enum(["obligatoire", "facultative", "si", "sinon", "attente"]).safeParse(champ("mode"));
      const condition = champ("condition") as keyof typeof CONDITIONS_VENTE;
      const champCondition = champ("condition_champ");
      const valeurCondition = champ("condition_valeur").slice(0, 1000);
      const dependances = [...new Set(form.getAll(`processus_${numero}_dependance`).map(String))];
      const conditionInformation = champCondition && p.requis.includes(champCondition) && valeurCondition
        ? { champ: champCondition, valeur: valeurCondition } : undefined;
      if (!texte || !mode.success || dependances.some((cle) => !numeros.data.slice(0, position).includes(cle))
        || (["si", "sinon"].includes(mode.data) && !conditionInformation && !Object.hasOwn(CONDITIONS_VENTE, condition))) {
        return { ok: false, message: "Vérifiez les instructions et les conditions du processus." };
      }
      let brique = champ("brique");
      if (brique === "nouvelle") {
        brique = crypto.randomUUID();
        const instructions = champ("instructions").slice(0, 4000).split("\n").map((ligne) => ligne.trim()).filter(Boolean).map((texte) => ({ texte }));
        if (!instructions.length) return { ok: false, message: `Renseignez les instructions de « ${texte} ».` };
        brouillons.push({ id: brique, titre: texte, description: "", etapes: instructions,
          procedure: procedureDepuisEtapes(instructions), declencheur: "etape", publie: p.publie });
        noeuds.push({ id: brique, titre: texte, etapes: instructions });
      }
      const conditionnelle = ["si", "sinon"].includes(mode.data);
      etapes.push({ cle: numero, dependances, texte, mode: mode.data, brique: brique || undefined,
        exception: champ("exception").slice(0, 1000), information: champ("information").slice(0, 1000),
        reussite: champ("reussite").slice(0, 1000),
        condition_information: conditionnelle ? conditionInformation : undefined,
        condition: conditionnelle && !conditionInformation ? condition : undefined });
    }
    const erreurs = verifierEtapes(noeuds, processusId, etapes);
    if (erreurs.length) return { ok: false, message: erreurs.join(" ") };
    brouillons.push({ id: processusId, titre, description: txt(form, "processus_description").slice(0, 1500),
      etapes, procedure: procedureDepuisEtapes(etapes, new Map(noeuds.map((n) => [n.id, n]))), declencheur: "manuel", publie: p.publie });
    const { error } = await supabase.rpc("composer_point_depart", { p_point: ligne, p_id: id, p_briques: brouillons });
    if (error) return { ok: false, message: "Le point de départ et ses nouvelles tâches n’ont pas été enregistrés." };
  } else {
    const { data: t } = await supabase.from("savoir_faire").select("id, publie, declencheur, procedure, etapes").eq("id", p.processus_id)
      .eq("owner_id", user.id).neq("declencheur", "etape").maybeSingle();
    if (!t || (p.publie && (!etapesDe(t).length || (!t.publie && !(magasinsIds.length === 1 && magasinsIds[0] === user.id))))) {
      return { ok: false, message: "Pour publier ce départ, choisissez un processus renseigné et publié, ou limitez-le à votre magasin." };
    }
    const action = id ? supabase.from("points_depart").update(ligne).eq("id", id).eq("owner_id", user.id) : supabase.from("points_depart").insert(ligne);
    const { data, error } = await action.select("id").maybeSingle();
    if (error || !data) return { ok: false, message: "Point de départ non enregistré. Vérifiez la disponibilité du catalogue." };
  }
  revalidatePath("/espace/admin/taches/points-de-depart");
  revalidatePath("/espace/vente");
  return { ok: true, message: `Point de départ enregistré.${enAttente}` };
}

export async function creerBriqueProcessus(form: FormData) {
  const { supabase, user } = await requireCreateur();
  const titre = txt(form, "titre").slice(0, 120);
  const mini = txt(form, "type") === "mini";
  const ids = [...new Set(form.getAll("mini").map(String))].slice(0, 30);
  const accesId = txt(form, "acces_id");
  const { data: acces } = accesId ? await supabase.from("acces").select("nom").eq("id", accesId).eq("owner_id", user.id).maybeSingle() : { data: null };
  if (!titre || (accesId && !acces)) return { ok: false, message: "Indiquez le nom et un accès valide." };
  const noeuds = await noeudsTaches(supabase);
  if (!mini && ids.length) {
    const { data } = await supabase.from("savoir_faire").select("id").in("id", ids).eq("declencheur", "etape");
    if (data?.length !== ids.length) return { ok: false, message: "Une mini-tâche sélectionnée n’est plus disponible." };
  }
  const etapes = mini ? txt(form, "instructions").slice(0, 4000).split("\n").filter((t) => t.trim()).map((texte) => ({ texte }))
    : ids.map((brique) => ({ brique, texte: noeuds.find((n) => n.id === brique)?.titre ?? "" }));
  const id = crypto.randomUUID();
  const erreurs = verifierEtapes(noeuds, id, etapes);
  if (erreurs.length) return { ok: false, message: erreurs.join(" ") };
  const { error } = await supabase.from("savoir_faire").insert({
    id, titre, description: txt(form, "description").slice(0, 1500), acces_id: accesId || null, site: acces?.nom ?? null,
    procedure: procedureDepuisEtapes(etapes, new Map(noeuds.map((n) => [n.id, n]))),
    etapes, declencheur: mini ? "etape" : "manuel", origine: "ecrit", statut: "valide", publie: false, partage: false,
  });
  if (error) return { ok: false, message: "La tâche n’a pas pu être créée." };
  revalidatePath("/espace/admin/taches", "layout");
  return { ok: true, message: mini ? "Mini-tâche créée. Vous pouvez l’ajouter au processus ou ouvrir sa fiche pour la former." : "Processus créé. Sélectionnez-le dans votre point de départ." };
}

export async function associerMethodeCompetence(form: FormData) {
  const { supabase, user } = await requireCreateur();
  const competence = txt(form, "competence"), methode = txt(form, "methode");
  if (!zod.uuid().safeParse(competence).success || !zod.uuid().safeParse(methode).success) {
    return { ok: false, message: "Sélectionnez une compétence et une méthode valides." };
  }
  const { data: lignes } = await supabase.from("savoir_faire").select("id, site").eq("owner_id", user.id)
    .eq("declencheur", "etape").in("id", [competence, methode]);
  const plateforme = lignes?.find((t) => t.id === methode)?.site;
  if (lignes?.length !== 2 || !plateforme) return { ok: false, message: "Sélectionnez deux mini-tâches distinctes et un site sur la méthode." };
  const { error } = await supabase.from("methodes_competences").upsert({
    competence_id: competence, methode_id: methode, plateforme, variante: txt(form, "variante").slice(0, 120),
    magasin_id: form.has("privee") ? user.id : null,
  });
  if (error) return { ok: false, message: "La méthode n’a pas pu être associée à la compétence." };
  revalidatePath("/espace/admin/taches/points-de-depart");
  revalidatePath(`/espace/admin/taches/${competence}`);
  return { ok: true, message: "Méthode associée." };
}

/**
 * Nouvelle vente, « Début souhaité : à une date et une heure » : la mission déjà retenue « à valider » reçoit
 * donnees.lancement ; le passage horaire (app/api/cron) la fait partir ce jour-là, à cette heure, jamais avant.
 * Les données existantes de la mission sont gardées (fusion). Rend la phrase à afficher, ou null (rien de changé :
 * l'opticien la lance lui-même depuis « À traiter », comme avant).
 */
async function prevoirDepartVente(supabase: Db, ownerId: string, dossierId: string, missionId: string, debut: { quand: string; valeur: string }) {
  const lancement = lancementDeDebut(debut, maintenantParis());
  if (!lancement) return null;
  const { data: m } = await supabase.from("missions").select("donnees").eq("id", missionId).eq("owner_id", ownerId).eq("statut", "a_valider").maybeSingle();
  if (!m) return null;
  const donnees = { ...((m.donnees as Record<string, unknown> | null) ?? {}), lancement };
  const { data: fait } = await supabase.from("missions").update({ donnees })
    .eq("id", missionId).eq("owner_id", ownerId).eq("statut", "a_valider").select("id").maybeSingle();
  if (!fait) return null;
  const phrase = departVenteEnClair(lancement);
  await noter(supabase, dossierId, `${libellePrevue(lancement)}. ${phrase}`);
  return phrase;
}
