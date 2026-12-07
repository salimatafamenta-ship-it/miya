"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { etapesSuivies, prochaineEtape } from "@/lib/processus/suivi";
import { entrainementAutorise, lireEntrainement, sessionEntrainement } from "@/lib/procedures/entrainement";
import { etapesDe } from "@/lib/taches-miya";
import { cleExigence, combinerPlans, conditionsManquantes, exigencesPoints, instantaneProcessus, pointsDisponibles, type ParcoursPoints, type PlanProcessus } from "@/lib/points-depart";
import type { ChoixVente } from "@/lib/vente";
import { z } from "zod";

export async function avancerProcessus(dossier: string, idEtape: string, form: FormData) {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossier).success || !z.uuid().safeParse(idEtape).success) return { ok: false, message: "Étape introuvable." };
  const [d, ms, observations] = await Promise.all([
    supabase.from("dossiers").select("champs").eq("id", dossier).eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("id, statut, donnees, updated_at").eq("owner_id", user.id).eq("dossier_id", dossier),
    supabase.from("observations").select("id").eq("dossier_id", dossier).eq("agent_id", "suivi_processus"),
  ]);
  const contenu = d.data?.champs as { parcours_points?: ParcoursPoints; vente?: { processus?: { plan?: PlanProcessus } } } | undefined;
  const plan = contenu?.parcours_points?.processus.plan ?? contenu?.vente?.processus?.plan;
  if (d.error || ms.error || observations.error || !plan) return { ok: false, message: "Le parcours enregistré n’est pas accessible." };
  const etapes = etapesSuivies(dossier, plan);
  const etape = prochaineEtape(etapes, new Map((ms.data ?? []).map((m) => [m.id, m.statut])), new Set((observations.data ?? []).map((o) => o.id)));
  if (!etape || etape.id !== idEtape) return { ok: false, message: "L’étape en cours a changé. Rechargez le dossier." };
  const mission = ms.data?.find((m) => m.id === idEtape);
  if (mission && !["echec", "annulee", "besoin_humain"].includes(mission.statut)) redirect(`/espace/missions/${mission.id}`);
  const reprise = (mission?.donnees as { reprise?: { attente_verification?: boolean; verifiee?: boolean } } | undefined)?.reprise;
  if (mission && (reprise?.attente_verification && !reprise.verifiee || form.get("relire") !== "on")) {
    return { ok: false, message: "Vérifiez d’abord les actions déjà réalisées dans la mission." };
  }
  const confirmation = form.get("confirmer") === "on";
  if (confirmation && !etape.methode && !etape.blocage) {
    const { error } = await supabase.from("observations").insert({
      id: idEtape, dossier_id: dossier, auteur: "opticien", agent_id: "suivi_processus",
      texte: form.get("ignorer") === "on" && etape.mode === "facultative"
        ? `Étape facultative passée : ${etape.libelle}` : `Étape confirmée par l’opticien : ${etape.libelle}`,
    });
    if (error && error.code !== "23505") return { ok: false, message: "La confirmation n’a pas été enregistrée." };
    revalidatePath(`/espace/dossiers/${dossier}`);
    return { ok: true, message: "Suite du processus mise à jour." };
  }
  if (etape.blocage || !etape.methode?.formation || !entrainementAutorise(user.id)) {
    return { ok: false, message: etape.blocage ?? "Cette étape nécessite une méthode surveillée validée pour ce magasin." };
  }
  if (ms.data?.some((m) => ["en_attente", "en_cours", "prise_en_main", "a_valider"].includes(m.statut))) {
    return { ok: false, message: "Une mission est déjà active ou en attente sur ce dossier." };
  }
  const reference = String(form.get("reference") ?? "").trim();
  if (!reference || reference.length > 200) return { ok: false, message: "Saisissez la référence à rechercher." };
  const methode = etape.methode;
  const [tache, demo] = await Promise.all([
    supabase.from("savoir_faire").select("acces_id, site, updated_at, etapes, procedure").eq("id", methode.id).eq("owner_id", user.id).maybeSingle(),
    supabase.from("missions").select("resultat").eq("id", methode.formation).eq("owner_id", user.id).eq("statut", "terminee")
      .eq("type", "apprentissage").contains("donnees", { savoir_faire_id: methode.id }).maybeSingle(),
  ]);
  const approuve = lireEntrainement((demo.data?.resultat as Record<string, unknown> | null)?.proposition_surveillee);
  if (!tache.data || !approuve || tache.data.updated_at !== methode.version || tache.data.site !== methode.site
    || approuve.accesId !== tache.data.acces_id || etapesDe(tache.data)[0]?.proposition_surveillee !== methode.formation) {
    return { ok: false, message: "La méthode a changé depuis la création du dossier. Vérifiez la version avant de reprendre." };
  }
  const { data: acces } = await supabase.from("acces").select("url").eq("id", approuve.accesId).eq("owner_id", user.id).maybeSingle();
  const session = acces && sessionEntrainement(acces.url, approuve.session);
  if (!session || session.origine !== approuve.session.origine || session.chemin !== approuve.session.chemin) {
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
      (acces.data ?? []).map(({ nom }) => nom as string), user.id, champs.vente?.equipement ? champs.vente : null, informations));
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
