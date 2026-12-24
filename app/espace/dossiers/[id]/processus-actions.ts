"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { etapesPerdues, etapesSuivies, parcoursInchange, prochaineEtape } from "@/lib/processus/suivi";
import { entrainementAutorise, lireEntrainement, verifierOrigineAcces } from "@/lib/procedures/entrainement";
import { etapesDe } from "@/lib/taches-miya";
import { cleExigence, combinerPlans, conditionsManquantes, exigencesPoints, instantaneProcessus, pointsDisponibles, type ParcoursPoints, type PlanProcessus } from "@/lib/points-depart";
import type { ChoixVente } from "@/lib/vente";
import { bilanRecalcul, informationsDuMoment, MISSION_ACTIVE, modeLancementEtape, operationsDeLEtape, planRecalcule } from "@/lib/lancement-etape";
import type { OperationsMission } from "@/lib/garde-mission";
import { missionDepuisSavoir, repriseAvecFacturationPortail } from "@/lib/savoirs";
import { chercherAcces } from "@/lib/missions";
import { messageAccesManquant } from "@/lib/versions-action";
import { instructionsDeReprise } from "@/lib/reprise-mission";
import { refusDuMagasin } from "@/lib/formulaire-etape";
import { missionReglee, type FactureReelle } from "@/lib/fiche-dossier";
import { donneesSansReglee } from "@/lib/missions-reglees";
import { sitesAJourALaReprise } from "@/lib/sites-reprise";
import { z } from "zod";

export async function avancerProcessus(dossier: string, idEtape: string, form: FormData) {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossier).success || !z.uuid().safeParse(idEtape).success) return { ok: false, message: "Étape introuvable." };
  const [d, ms, observations, factures] = await Promise.all([
    supabase.from("dossiers").select("champs, etape").eq("id", dossier).eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("id, type, titre, statut, donnees, created_at, updated_at").eq("owner_id", user.id).eq("dossier_id", dossier),
    supabase.from("observations").select("id").eq("dossier_id", dossier).eq("agent_id", "suivi_processus"),
    supabase.from("factures").select("numero, statut, details, created_at").eq("owner_id", user.id).eq("dossier_id", dossier),
  ]);
  const contenu = d.data?.champs as { parcours_points?: ParcoursPoints; vente?: { processus?: { plan?: PlanProcessus } } } | undefined;
  const plan = contenu?.parcours_points?.processus.plan ?? contenu?.vente?.processus?.plan;
  if (d.error || ms.error || observations.error || factures.error || !plan) return { ok: false, message: "Le parcours enregistré n’est pas accessible." };
  const confirmees = new Set((observations.data ?? []).map((o) => o.id as string));
  // Même découpage que la fiche : le pilote garde celui d'avant, une sous-étape déjà confirmée garde son suivi
  const etapes = etapesSuivies(dossier, plan, { pilote: entrainementAutorise(user.id), confirmees });
  // Une mission arrêtée réglée (même règle que la fiche : facture faite, étape plus loin, « C'est réglé ») compte comme
  // terminée pour le parcours. Son statut en base ne change pas.
  const dossierReel = { etape: String(d.data?.etape ?? ""), factures: (factures.data ?? []) as FactureReelle[] };
  const statuts = new Map((ms.data ?? []).map((m) => [m.id as string, missionReglee(m as Parameters<typeof missionReglee>[0], dossierReel) ? "terminee" : m.statut as string]));
  const etape = prochaineEtape(etapes, statuts, confirmees);
  if (!etape || etape.id !== idEtape) return { ok: false, message: "L’étape en cours a changé. Rechargez le dossier." };
  const mission = ms.data?.find((m) => m.id === idEtape);
  if (mission && !["echec", "annulee", "besoin_humain"].includes(mission.statut)) redirect(`/espace/missions/${mission.id}`);
  const reprise = (mission?.donnees as { reprise?: { attente_verification?: boolean; verifiee?: boolean } } | undefined)?.reprise;
  if (mission && (reprise?.attente_verification && !reprise.verifiee || form.get("relire") !== "on")) {
    return { ok: false, message: "Vérifiez d’abord les actions déjà réalisées dans la mission." };
  }
  const confirmation = form.get("confirmer") === "on";
  // Hors pilote, une étape à action que le magasin fait lui-même (« Je m’en occupe ») se confirme aussi à la main
  const parLeMagasin = confirmation && !!etape.methode && !etape.blocage && !entrainementAutorise(user.id)
    && await refusLu(supabase, user.id, plan, etape);
  if (confirmation && !etape.blocage && (!etape.methode || parLeMagasin)) {
    const { error } = await supabase.from("observations").insert({
      id: idEtape, dossier_id: dossier, auteur: "opticien", agent_id: "suivi_processus",
      texte: parLeMagasin ? `Étape faite par l’opticien (« Je m’en occupe ») et confirmée : ${etape.libelle}`
        : form.get("ignorer") === "on" && etape.mode === "facultative"
        ? `Étape facultative passée : ${etape.libelle}` : `Étape confirmée par l’opticien : ${etape.libelle}`,
    });
    if (error && error.code !== "23505") return { ok: false, message: "La confirmation n’a pas été enregistrée." };
    revalidatePath(`/espace/dossiers/${dossier}`);
    return { ok: true, message: "Suite du processus mise à jour." };
  }
  // Le rejeu surveillé reste réservé au magasin pilote ; ailleurs, l'action de l'étape part en mission ordinaire
  const mode = modeLancementEtape(etape, entrainementAutorise(user.id));
  if (mode === "bloquee" || mode === "confirmation" || !etape.methode) {
    return { ok: false, message: etape.blocage ?? "Cette étape nécessite une méthode surveillée validée pour ce magasin." };
  }
  if (ms.data?.some((m) => MISSION_ACTIVE.includes(m.statut))) {
    return { ok: false, message: ms.data.some((m) => m.statut === "en_pause")
      ? "Une mission est en pause sur ce dossier : cliquez sur « Reprendre » pour qu’elle continue."
      : "Une mission est déjà active ou en attente sur ce dossier." };
  }
  const reference = String(form.get("reference") ?? "").trim();
  if (mode === "ordinaire") {
    if (reference.length > 200) return { ok: false, message: "La référence est trop longue." };
    return lancerEtapeOrdinaire(supabase, user.id, dossier, idEtape, etape.methode, reference, mission ?? null,
      operationsDeLEtape(plan, etape.methode.id));
  }
  if (!reference || reference.length > 200) return { ok: false, message: "Saisissez la référence à rechercher." };
  const methode = etape.methode;
  const [tache, demo] = await Promise.all([
    supabase.from("savoir_faire").select("acces_id, site, updated_at, etapes, procedure").eq("id", methode.id).eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("resultat").eq("id", methode.formation).eq("owner_id", user.id).eq("statut", "terminee")
      .in("type", ["apprentissage", "executer_savoir_faire"]).contains("donnees", { savoir_faire_id: methode.id }).maybeSingle(),
  ]);
  const approuve = lireEntrainement((demo.data?.resultat as Record<string, unknown> | null)?.proposition_surveillee);
  if (!tache.data || !approuve || tache.data.updated_at !== methode.version || tache.data.site !== methode.site
    || approuve.accesId !== tache.data.acces_id || etapesDe(tache.data)[0]?.proposition_surveillee !== methode.formation) {
    return { ok: false, message: "La méthode a changé depuis la création du dossier. Vérifiez la version avant de reprendre." };
  }
  const { data: acces } = await supabase.from("acces").select("url").eq("id", approuve.accesId).eq("owner_id", user.id).maybeSingle();
  if (!acces || !verifierOrigineAcces(acces.url, approuve.session)) {
    return { ok: false, message: "L’accès approuvé pour la méthode n’est plus disponible." };
  }
  const preparee = mission
    ? await supabase.from("missions").update({ statut: "a_valider", updated_at: new Date().toISOString(), tentatives: 0 })
      .eq("id", mission.id).eq("owner_id", user.id).eq("statut", mission.statut).eq("updated_at", mission.updated_at).select("id").maybeSingle()
    : await supabase.from("missions").insert({
      id: idEtape, owner_id: user.id, dossier_id: dossier, acces_id: approuve.accesId,
      titre: `Rejeu surveillé : ${methode.titre}`, statut: "a_valider", type: "executer_savoir_faire", instructions: "Étape de recherche supervisée.",
      donnees: { savoir_faire_id: methode.id, entrainement_rejeu: methode.formation, entrainement_processus: true },
    }).select("id").maybeSingle();
  if (preparee.error?.code === "23505") redirect(`/espace/missions/${idEtape}`);
  if (!preparee.data) return { ok: false, message: "La mission n’a pas pu être préparée." };
  const { error: transmission } = await supabase.from("commandes_mission").insert({ mission_id: idEtape, type: "texte", donnees: { texte: reference } });
  if (transmission) {
    if (mission) await supabase.from("missions").update({ statut: mission.statut }).eq("id", idEtape).eq("owner_id", user.id).eq("statut", "a_valider");
    else await supabase.from("missions").delete().eq("id", idEtape).eq("owner_id", user.id).eq("statut", "a_valider");
    return { ok: false, message: "La référence n’a pas pu être transmise." };
  }
  const { data: lancee } = await supabase.from("missions").update({ statut: "en_attente" })
    .eq("id", idEtape).eq("owner_id", user.id).eq("statut", "a_valider").select("id").maybeSingle();
  if (!lancee) {
    await supabase.from("commandes_mission").update({ donnees: {}, traite: true }).eq("mission_id", idEtape);
    return { ok: false, message: "La mission n’a pas démarré. Aucune action n’a été effectuée." };
  }
  redirect(`/espace/missions/${idEtape}`);
}

type Db = Awaited<ReturnType<typeof requireUser>>["supabase"];

/** Les autorisations du magasin connecté refusent-elles de lancer cette étape (« Je m’en occupe ») ? */
async function refusLu(supabase: Db, ownerId: string, plan: PlanProcessus, etape: { methode?: { id: string; titre: string } }) {
  const { data: mag } = await supabase.from("magasins").select("autonomie, parametres").eq("owner_id", ownerId).maybeSingle();
  return !!mag && !!refusDuMagasin(plan, etape, mag.parametres as Record<string, unknown> | null, mag.autonomie as string | null);
}

/**
 * Lancement ordinaire d'une étape (tout magasin autre que le pilote) : la mission de cette seule action, sur ce
 * dossier, sous l'identifiant de l'étape pour le suivi. Elle emporte le dossier et les autorisations du magasin.
 * Une mission de l'étape arrêtée (échec, annulée, attend l'opticien) repart, avec la consigne de reprise prudente.
 */
async function lancerEtapeOrdinaire(
  supabase: Db, ownerId: string, dossier: string, idEtape: string, methode: { id: string; titre: string },
  reference: string, mission: { id: string; statut: string; donnees: unknown; updated_at: string } | null,
  operations: OperationsMission | null,
) {
  if (mission) {
    if ((mission.donnees as { entrainement_rejeu?: unknown } | null)?.entrainement_rejeu) {
      return { ok: false, message: "Cette étape a été préparée en rejeu surveillé : elle ne peut pas repartir en mission ordinaire." };
    }
    const { data: m } = await supabase.from("missions").select("instructions, type, titre, donnees, dossier_id, acces_id, autres_acces_ids").eq("id", mission.id).eq("owner_id", ownerId).maybeSingle();
    // Mission de facturation, facture déjà faite : la même garde que « Reprendre » (lib/envoi-par-miya-serveur.ts). Refus,
    // rien n'est écrit (Miya dit l'avoir déjà déposée, accès manquant, facture déjà envoyée…)
    const { noterRepriseEnvoi, repriseEnvoiFacture } = await import("@/lib/envoi-par-miya-serveur");
    const envoi = m ? await repriseEnvoiFacture(supabase, ownerId, { ...m, id: mission.id, type: m.type as string, dossier_id: (m.dossier_id as string | null) ?? null })
      : { genre: "libre" as const };
    if (envoi.genre === "refus") return { ok: false, message: envoi.message };
    // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : une demande de prise en charge ne repart pas
    if (m) {
      const { refusRepriseLunettes } = await import("@/lib/pec-mixte-lecture");
      const attenteLunettes = await refusRepriseLunettes(supabase, ownerId, { ...m, dossier_id: (m.dossier_id as string | null) ?? null });
      if (attenteLunettes) return { ok: false, message: attenteLunettes };
    }
    // Plateforme où l'opticien facture lui-même (« Qui facture sur le portail ») : consigne et règle relues, comme à la relance
    const portail = m ? await repriseAvecFacturationPortail(supabase, ownerId, m as Parameters<typeof repriseAvecFacturationPortail>[2], instructionsDeReprise(m.instructions as string | null))
      : { instructions: instructionsDeReprise(null), donnees: null };
    // Relancée, la mission n'est plus réglée : `donnees.reglee` est retiré (les autres clés restent)
    const sansReglee = donneesSansReglee(portail.donnees ?? m?.donnees);
    // Facture déjà faite : la consigne d'envoi seul en tête, une seule fois (et la trace du dépôt relancé)
    const { donneesALaReprise, instructionsALaReprise } = await import("@/lib/envoi-par-miya");
    const donnees = envoi.genre === "depot" ? donneesALaReprise(envoi, sansReglee ?? portail.donnees ?? m?.donnees, new Date().toISOString()) : sansReglee ?? portail.donnees;
    const instructions = instructionsALaReprise(envoi, portail.instructions) ?? portail.instructions;
    // Les sites que sa tâche donne aujourd'hui au magasin la rejoignent (comme relancerMission) ; rien n'est retiré
    const sites = m ? await sitesAJourALaReprise(supabase, ownerId, { ...m, donnees: donnees ?? m.donnees }) : {};
    const { data: relancee } = await supabase.from("missions").update({
      statut: "en_attente", tentatives: 0, instructions, updated_at: new Date().toISOString(),
      ...(donnees ? { donnees } : {}), ...sites,
    }).eq("id", mission.id).eq("owner_id", ownerId).eq("statut", mission.statut).eq("updated_at", mission.updated_at).select("id").maybeSingle();
    if (!relancee) return { ok: false, message: "La mission de cette étape a changé. Rechargez le dossier." };
    if (envoi.genre === "depot") await noterRepriseEnvoi(supabase, ownerId, dossier, envoi);
    if (reference) await supabase.from("commandes_mission").insert({ mission_id: mission.id, type: "consigne", donnees: { texte: `Référence à rechercher : ${reference}` } });
    redirect(`/espace/missions/${mission.id}`);
  }
  const { data: action } = await supabase.from("savoir_faire").select("id, titre, procedure, site")
    .eq("id", methode.id).eq("statut", "valide").maybeSingle();
  if (!action) return { ok: false, message: "L’action de cette étape n’est plus disponible. Écrivez à Miya dans la conversation du dossier." };
  // Même recherche d'accès que partout : ce magasin seulement, jamais un accès au hasard
  const choix = await chercherAcces(supabase, ownerId, { site: action.site as string | null });
  if (!choix.acces) return { ok: false, message: messageAccesManquant(action.titre as string, action.site as string | null, choix.motif) };
  const missionId = await missionDepuisSavoir(supabase, ownerId,
    { id: action.id as string, titre: action.titre as string, procedure: (action.procedure as string | null) ?? "", acces_id: choix.acces.id },
    "manuel", dossier, "", [], undefined,
    // Les autorisations du magasin portent sur l'opération du parcours : « Je m'en occupe » → aucune mission
    { id: idEtape, complement: reference ? `Référence à rechercher pour cette étape : ${reference}` : "", operations });
  revalidatePath(`/espace/dossiers/${dossier}`);
  if (!missionId) return { ok: false, message: "Miya n’a pas lancé cette étape : le motif est écrit dans la conversation du dossier." };
  redirect(`/espace/missions/${missionId}`);
}

export async function demarrerPoints(dossier: string, form: FormData) {
  const { supabase, user } = await requireUser();
  const ids = [...new Set(form.getAll("points").map(String))];
  if (!z.uuid().safeParse(dossier).success || !z.array(z.uuid()).min(1).max(10).safeParse(ids).success) {
    return { ok: false, message: "Vérifiez les points de départ sélectionnés." };
  }
  const [disponibles, { data: d, error }, documents, catalogue, methodes, acces] = await Promise.all([
    pointsDisponibles(supabase, user.id, "existant"),
    supabase.from("dossiers").select("champs, updated_at").eq("id", dossier).eq("owner_id", user.id).maybeSingle(),
    supabase.from("documents").select("id").eq("dossier_id", dossier),
    supabase.from("savoir_faire").select("id, titre, site, declencheur, procedure, etapes, updated_at, owner_id, publie").eq("statut", "valide"),
    supabase.from("methodes_competences").select("*"),
    supabase.from("acces").select("nom").eq("owner_id", user.id),
  ]);
  if (error || !d || documents.error || catalogue.error || methodes.error || acces.error) {
    return { ok: false, message: "Impossible de vérifier le dossier ou les accès au parcours." };
  }
  const champs = (d.champs ?? {}) as { parcours_points?: ParcoursPoints; vente?: ChoixVente & { processus?: ParcoursPoints["processus"] } };
  if (champs.parcours_points || champs.vente?.processus) return { ok: false, message: "Un parcours est déjà enregistré pour ce dossier." };
  const points = disponibles.filter((p) => ids.includes(p.id));
  if (points.length !== ids.length) return { ok: false, message: "Un point de départ n’est plus disponible." };
  const exigences = exigencesPoints(points);
  const informations = Object.fromEntries(exigences.informations.map((nom) => [nom, String(form.get(cleExigence("information", nom)) ?? "").trim().slice(0, 1000)]));
  const pieces = Object.fromEntries(exigences.documents.map((nom) => [nom, String(form.get(cleExigence("document", nom)) ?? "")]));
  const manquants = [
    ...exigences.informations.filter((nom) => !informations[nom]),
    ...exigences.documents.filter((nom) => !documents.data?.some(({ id }) => id === pieces[nom])),
  ];
  if (manquants.length) return { ok: false, message: `Éléments nécessaires : ${manquants.join(", ")}.` };
  const incompatible = conditionsManquantes(points, informations);
  if (incompatible.length) return { ok: false, message: `Conditions de départ non remplies : ${incompatible.join(", ")}.` };
  const instantanes = [];
  for (const point of points) {
    const tache = catalogue.data?.find((t) => t.id === point.processus_id && (t.owner_id === user.id || t.publie));
    if (!tache) return { ok: false, message: "Un processus sélectionné n’est plus disponible." };
    instantanes.push(instantaneProcessus(tache, catalogue.data ?? [], methodes.data ?? [],
      (acces.data ?? []).map(({ nom }) => nom as string), user.id, champs.vente?.equipement ? champs.vente : null, informations, (point as { deja_realise?: string }).deja_realise ?? ""));
  }
  const parcours: ParcoursPoints = {
    points: points.map(({ id, nom }) => ({ id, nom })), informations, pieces,
    processus: {
      plan: combinerPlans(instantanes.map(({ plan }) => plan), points.map(({ nom }) => nom).join(" · ")),
      indisponibles: [...new Set(instantanes.flatMap(({ indisponibles }) => indisponibles))],
    },
  };
  const enregistre = await supabase.from("dossiers").update({ champs: { ...champs, parcours_points: parcours }, updated_at: new Date().toISOString() })
    .eq("id", dossier).eq("owner_id", user.id).eq("updated_at", d.updated_at).select("id").maybeSingle();
  if (enregistre.error || !enregistre.data) return { ok: false, message: "Le dossier a changé. Rechargez-le avant de réessayer." };
  revalidatePath(`/espace/dossiers/${dossier}`);
  return { ok: true, message: "Parcours prêt. Vous pouvez effectuer la première étape." };
}

/**
 * Parcours bloqué : Miya reconstruit le plan du dossier avec les accès, les méthodes et les informations du moment.
 * Les étapes déjà confirmées ou réalisées gardent leur suivi ; le reste du dossier n'est pas touché ; aucune mission
 * n'est lancée.
 */
export async function recalculerParcours(dossier: string) {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossier).success) return { ok: false, message: "Dossier introuvable." };
  const [d, ms, observations] = await Promise.all([
    supabase.from("dossiers").select("champs, updated_at").eq("id", dossier).eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("id, statut").eq("owner_id", user.id).eq("dossier_id", dossier),
    supabase.from("observations").select("id").eq("dossier_id", dossier).eq("agent_id", "suivi_processus"),
  ]);
  if (d.error || ms.error || observations.error || !d.data) return { ok: false, message: "Ce dossier n’est pas accessible." };
  type Vente = ChoixVente & { processus?: ParcoursPoints["processus"] | null; informations?: Record<string, string>; points?: { id: string; dejaRealise?: string }[] };
  const champs = (d.data.champs ?? {}) as { parcours_points?: ParcoursPoints; vente?: Vente } & Record<string, unknown>;
  const depuisPoints = !!champs.parcours_points;
  const ancien = champs.parcours_points?.processus ?? champs.vente?.processus;
  const points = depuisPoints ? champs.parcours_points!.points : champs.vente?.points ?? [];
  if (!ancien?.plan || !points.length) return { ok: false, message: "Aucun parcours à recalculer pour ce dossier." };

  const [configures, catalogue, methodes, acces] = await Promise.all([
    supabase.from("points_depart").select("id, processus_id, deja_realise").in("id", points.map((p) => p.id)),
    supabase.from("savoir_faire").select("id, titre, site, declencheur, procedure, etapes, updated_at, owner_id, publie").eq("statut", "valide"),
    supabase.from("methodes_competences").select("*"),
    supabase.from("acces").select("nom").eq("owner_id", user.id),
  ]);
  if (configures.error || catalogue.error || methodes.error || acces.error) {
    return { ok: false, message: "Impossible de vérifier le parcours et les accès du magasin." };
  }
  const vente = champs.vente?.equipement ? champs.vente : null;
  const informations = informationsDuMoment(depuisPoints ? champs.parcours_points!.informations : champs.vente?.informations, champs);
  const instantanes = [];
  for (const point of points) {
    const conf = configures.data?.find((c) => c.id === point.id);
    const tache = conf && catalogue.data?.find((t) => t.id === conf.processus_id && (t.owner_id === user.id || t.publie));
    if (!conf || !tache) return { ok: false, message: "Un processus de ce parcours n’est plus disponible. Écrivez à Miya dans la conversation du dossier." };
    // Ce qui était déjà réalisé au départ de la vente reste celui de la vente ; sinon, celui du point de départ
    const dejaRealise = (!depuisPoints && "dejaRealise" in point ? point.dejaRealise : undefined) ?? (conf.deja_realise as string | null) ?? "";
    instantanes.push(instantaneProcessus(tache, catalogue.data ?? [], methodes.data ?? [],
      (acces.data ?? []).map(({ nom }) => nom as string), user.id, vente, informations, dejaRealise));
  }
  const nouveau = combinerPlans(instantanes.map(({ plan }) => plan), ancien.plan.titre);
  // Étapes déjà confirmées par l'opticien ou réalisées par une mission terminée
  const faites = new Set([
    ...(observations.data ?? []).map((o) => o.id as string),
    ...(ms.data ?? []).filter((m) => m.statut === "terminee").map((m) => m.id as string),
  ]);
  const r = planRecalcule(ancien.plan, nouveau, dossier, faites);
  // Contrôle aussi avec le découpage affiché sur la fiche (une action jamais montrée peut y être une seule étape)
  const perdues = r.plan ? etapesPerdues(dossier, ancien.plan, r.plan, faites, { pilote: entrainementAutorise(user.id), confirmees: faites }) : r.perdues;
  if (!r.plan || perdues.length) {
    return { ok: false, message: `Le parcours a changé depuis les étapes déjà faites (${perdues.join(", ")}) : Miya ne le remplace pas, pour ne pas perdre leur suivi. Écrivez à Miya dans la conversation du dossier.` };
  }
  const processus = { plan: r.plan, indisponibles: [...new Set(instantanes.flatMap(({ indisponibles }) => indisponibles))] };
  // Rien n'a changé : le bilan s'affiche sous le bouton seulement, sans réécrire le dossier ni la conversation
  if (parcoursInchange(ancien, processus)) return { ok: true, message: bilanRecalcul(dossier, r.plan, faites) };
  // Fusion : seul le parcours change, toutes les autres clés du dossier restent
  const suite = depuisPoints
    ? { ...champs, parcours_points: { ...champs.parcours_points!, processus } }
    : { ...champs, vente: { ...champs.vente!, processus } };
  const { data: maj, error } = await supabase.from("dossiers").update({ champs: suite, updated_at: new Date().toISOString() })
    .eq("id", dossier).eq("owner_id", user.id).eq("updated_at", d.data.updated_at).select("id").maybeSingle();
  if (error || !maj) return { ok: false, message: "Le dossier a changé. Rechargez-le avant de réessayer." };
  const bilan = bilanRecalcul(dossier, r.plan, faites);
  // Le bilan reste lisible dans la conversation, même quand le bandeau « Parcours bloqué » disparaît
  await supabase.from("observations").insert({ owner_id: user.id, dossier_id: dossier, auteur: "ia", texte: bilan });
  revalidatePath(`/espace/dossiers/${dossier}`);
  return { ok: true, message: bilan };
}
