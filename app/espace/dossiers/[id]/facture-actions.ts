"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { appliquerEmission, emissionParOpticien, MISSIONS_ARRETEES, type FactureBrouillon } from "@/lib/facture-emission";
import type { RetourActionProtegee } from "@/components/FormulaireActionProtegee";
import { classerFacturesPortail } from "@/lib/classement-portail-passage";
import { enregistrerFactureLogiciel, envoiEnregistre, factureParPortailOpticien, jourParis, montantSaisi, noteEnvoi, passageSurPlateforme } from "@/lib/facture-logiciel";
import { portailSaisi } from "@/lib/facturation-portail";
import { reglerMissionsFacturation, reglerMissionsFacturationSurPlateforme } from "@/lib/missions-reglees";
import { numeroValable } from "@/lib/robot-resultat";

/**
 * Une facture du dossier vient d'être faite entièrement (émise et envoyée, ou facturée sur la plateforme) : les missions
 * de facturation arrêtées du dossier sont réglées (leur carte disparaît, leurs tâches sont fermées), jamais une
 * mission en cours. Rien ne change tant que l'envoi reste à faire.
 */
async function reglerFacturation(supabase: Parameters<typeof reglerMissionsFacturation>[0], ownerId: string, dossierId: string) {
  if (await reglerMissionsFacturation(supabase, ownerId, dossierId)) {
    revalidatePath("/espace/missions");
    revalidatePath("/espace/a-traiter");
  }
}

/**
 * « Facturé sur le logiciel, pas sur la plateforme » : la facture est dans le logiciel, l'opticien la facture lui-même sur
 * la plateforme. Les missions de facturation ARRÊTÉES du dossier sont réglées (« À facturer par vous sur <plateforme> »),
 * jamais une mission en cours : le travail continue dans la liste « À facturer sur les plateformes ».
 */
async function reglerFacturationSurPlateforme(supabase: Parameters<typeof reglerMissionsFacturationSurPlateforme>[0], ownerId: string, dossierId: string,
  f: { numero: string; plateforme: string }) {
  if (await reglerMissionsFacturationSurPlateforme(supabase, ownerId, dossierId, f)) {
    revalidatePath("/espace/missions");
    revalidatePath("/espace/a-traiter");
  }
}

/**
 * « J'ai vérifié, la facture existe dans le logiciel » : l'opticien donne le numéro du logiciel d'une facture préparée
 * que le robot n'a pas confirmée. Même mise à jour que la confirmation automatique (lib/facture-emission.ts).
 */
export async function confirmerFactureDansLogiciel(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  if (form.get("confirme") !== "on") return { ok: false, message: "Cochez la case pour confirmer que la facture existe dans le logiciel du magasin." };
  const { supabase, user } = await requireUser();
  const { data: f } = await supabase.from("factures").select("id, owner_id, numero, dossier_id, date_emission, echeance, details, statut")
    .eq("id", factureId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  if (f.statut !== "brouillon") return { ok: false, message: "Cette facture n’est plus à confirmer : rechargez la page pour voir son état." };
  // Le robot travaille encore sur cette facture : il donnera lui-même le numéro
  const { data: missions } = await supabase.from("missions").select("statut, numero:donnees->>numero")
    .eq("owner_id", user.id).eq("dossier_id", dossierId).eq("type", "facturer_logiciel");
  if ((missions ?? []).some((m) => m.numero === f.numero && !MISSIONS_ARRETEES.includes(m.statut as string))) {
    return { ok: false, message: "La mission « Facturer et télétransmettre » est en cours : attendez sa fin avant de confirmer la facture." };
  }
  const e = emissionParOpticien(f as FactureBrouillon, String(form.get("numero_logiciel") ?? ""), new Date().toISOString().slice(0, 10));
  if ("erreur" in e) return { ok: false, message: e.erreur };
  if (!(await appliquerEmission(supabase, e, user.id))) return { ok: false, message: "La facture n’a pas pu être confirmée : rechargez la page pour voir son état." };
  await classerFacturesPortail(supabase, user.id, dossierId);
  // La facture existe dans le logiciel, mais rien ne dit qu'elle est télétransmise ou envoyée : la mission de
  // facturation arrêtée reste à traiter (sa carte et « Reprendre » restent)
  revalidatePath(`/espace/dossiers/${dossierId}`);
  return { ok: true, message: "Facture confirmée : elle est maintenant émise." };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * « Facture déjà faite dans le logiciel » : l'opticien enregistre dans Miya une facture qu'il (ou le robot) a créée
 * dans le logiciel du magasin. Même enregistrement que la facture retrouvée automatiquement (lib/facture-logiciel.ts) :
 * dossier du compte seulement, numéro déjà connu dans le dossier refusé, aucun montant deviné.
 */
export async function enregistrerFactureDejaFaite(dossierId: string, form: FormData): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success) return { ok: false, message: "Dossier invalide." };
  const { data: dossier } = await supabase.from("dossiers").select("id").eq("id", dossierId).eq("owner_id", user.id).maybeSingle();
  if (!dossier) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("date") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) return { ok: false, message: "Vérifiez la date de la facture." };
  if (date > aujourdhui) return { ok: false, message: "La date de la facture ne peut pas être dans le futur." };
  const montantTtc = montantSaisi(form.get("montant_ttc"));
  const partMutuelle = montantSaisi(form.get("part_mutuelle"));
  if (Number.isNaN(montantTtc) || Number.isNaN(partMutuelle)) return { ok: false, message: "Écrivez les montants en euros, par exemple 420 ou 420,50 (ou laissez-les vides)." };
  if (montantTtc != null && partMutuelle != null && partMutuelle > montantTtc) return { ok: false, message: "La part mutuelle ne peut pas dépasser le montant TTC." };
  const r = await enregistrerFactureLogiciel(supabase, user.id, {
    dossierId, numero: String(form.get("numero") ?? ""), date, montantTtc, partMutuelle, par: "opticien",
    // Déjà envoyée à la mutuelle : le délai de paiement part de la date de la facture
    envoyeeLe: form.get("envoyee") === "oui" ? date : null,
  });
  if (!r.ok) return r;
  await reglerFacturation(supabase, user.id, dossierId);
  // À déposer par vous sur un portail (règle de la fiche, portail sans robots) : classée tout de suite dans « À facturer
  // sur les plateformes », puis vérifiée dans la liste (lib/classement-portail-passage.ts)
  await classerFacturesPortail(supabase, user.id, dossierId);
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  revalidatePath("/espace/facturer-plateformes");
  return { ok: true, message: "Facture enregistrée dans Miya." };
}

/**
 * « Facturé sur le logiciel, pas sur la plateforme » : la facture existe dans le logiciel du magasin, et c'est
 * l'opticien qui la facturera lui-même sur le site de la plateforme (Mercer Pro Santé…). Même enregistrement que
 * « Facture déjà faite dans le logiciel », avec ce qu'il faudra saisir sur le portail (`details.portail`) : la facture
 * attend l'étape 2 et figure dans la liste « À facturer sur les plateformes ».
 */
export async function enregistrerFactureSansPlateforme(dossierId: string, form: FormData): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success) return { ok: false, message: "Dossier invalide." };
  const { data: dossier } = await supabase.from("dossiers").select("id").eq("id", dossierId).eq("owner_id", user.id).maybeSingle();
  if (!dossier) return { ok: false, message: "Ce dossier n’est pas accessible." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("date") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime())) return { ok: false, message: "Vérifiez la date de la facture." };
  if (date > aujourdhui) return { ok: false, message: "La date de la facture ne peut pas être dans le futur." };
  const montantTtc = montantSaisi(form.get("montant_ttc"));
  const partMutuelle = montantSaisi(form.get("part_mutuelle"));
  if (Number.isNaN(montantTtc) || Number.isNaN(partMutuelle)) return { ok: false, message: "Écrivez les montants en euros, par exemple 420 ou 420,50 (ou laissez-les vides)." };
  if (montantTtc != null && partMutuelle != null && partMutuelle > montantTtc) return { ok: false, message: "Le montant pris en charge ne peut pas dépasser le montant TTC." };
  const portail = portailSaisi({ plateforme: form.get("plateforme"), accord: form.get("accord"), date, montant: partMutuelle });
  if ("erreur" in portail) return { ok: false, message: portail.erreur };
  const r = await enregistrerFactureLogiciel(supabase, user.id, {
    dossierId, numero: String(form.get("numero") ?? ""), date, montantTtc, partMutuelle, par: "opticien", envoyeeLe: null, portail,
  });
  if (!r.ok) return r;
  await reglerFacturationSurPlateforme(supabase, user.id, dossierId, { numero: numeroValable(String(form.get("numero") ?? "")) ?? "", plateforme: portail.plateforme });
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  revalidatePath("/espace/facturer-plateformes");
  return { ok: true, message: `Facture enregistrée : à facturer par vous sur ${portail.plateforme}.` };
}

/**
 * « Facturé sur le logiciel, pas sur la plateforme » pour une facture déjà enregistrée « pas encore envoyée » (facture
 * retrouvée avant le réglage de la plateforme, comme la n°5438, ou mauvais bouton choisi) : elle passe « à facturer sur
 * <Plateforme> » et entre dans la liste, sans seconde facture. Date de délivrance = date de la facture.
 */
export async function passerFactureSurPlateforme(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  const { data: f } = await supabase.from("factures").select("id, numero, statut, date_emission, part_mutuelle, details")
    .eq("id", factureId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  const saisi = montantSaisi(form.get("part_mutuelle"));
  if (Number.isNaN(saisi)) return { ok: false, message: "Écrivez le montant en euros, par exemple 300 ou 300,50 (ou laissez-le vide)." };
  const prevu = Number(f.part_mutuelle);
  const date = typeof f.date_emission === "string" && DATE.test(f.date_emission.slice(0, 10)) ? f.date_emission.slice(0, 10) : "";
  const portail = portailSaisi({ plateforme: form.get("plateforme"), accord: form.get("accord"), date,
    montant: saisi ?? (Number.isFinite(prevu) && prevu > 0 ? prevu : null) });
  if ("erreur" in portail) return { ok: false, message: portail.erreur };
  const maj = passageSurPlateforme(f as { statut: string; details?: unknown }, portail);
  if ("erreur" in maj) return { ok: false, message: maj.erreur };
  const { data: faite } = await supabase.from("factures").update(maj).eq("id", factureId).eq("owner_id", user.id)
    .eq("details->>envoi_mutuelle", "a_faire").select("id");
  if (!faite?.length) return { ok: false, message: "La facture n’a pas pu être mise à jour : rechargez la page pour voir son état." };
  await supabase.from("observations").insert({ owner_id: user.id, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
    texte: `Facture n°${f.numero} faite dans le logiciel : à facturer par vous sur ${portail.plateforme} (indiqué par l'opticien). Elle est dans la liste « À facturer sur les plateformes ».` });
  await reglerFacturationSurPlateforme(supabase, user.id, dossierId, { numero: String(f.numero ?? ""), plateforme: portail.plateforme });
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  revalidatePath("/espace/facturer-plateformes");
  return { ok: true, message: `Facture à facturer par vous sur ${portail.plateforme} : elle est dans la liste.` };
}

/**
 * « Envoyée à la mutuelle » : l'opticien indique la date d'envoi d'une facture enregistrée depuis le logiciel. Le
 * délai de paiement (échéance, retard, relances) part de cette date ; une note l'écrit dans la conversation.
 */
export async function marquerFactureEnvoyee(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  return enregistrerEnvoi(dossierId, factureId, form, "email");
}

/**
 * « Facturé sur <Plateforme> » (étape 2) : l'opticien a facturé lui-même sur le portail une facture faite dans le
 * logiciel. Même effet que « Envoyée à la mutuelle » (échéance comptée à partir de cette date) ; la note dit
 * « Facturé sur <Plateforme> par l'opticien le … ». Seulement pour une facture qui attend cette étape.
 */
export async function marquerFactureeSurPlateforme(dossierId: string, factureId: string, form: FormData): Promise<RetourActionProtegee> {
  return enregistrerEnvoi(dossierId, factureId, form, "portail");
}

async function enregistrerEnvoi(dossierId: string, factureId: string, form: FormData, attendu: "email" | "portail"): Promise<RetourActionProtegee> {
  const { supabase, user } = await requireUser();
  if (!z.uuid().safeParse(dossierId).success || !z.uuid().safeParse(factureId).success) return { ok: false, message: "Facture invalide." };
  const aujourdhui = jourParis(new Date());
  const date = String(form.get("envoyee_le") ?? "").trim() || aujourdhui;
  if (!DATE.test(date) || Number.isNaN(new Date(`${date}T00:00:00Z`).getTime()) || date > aujourdhui) return { ok: false, message: attendu === "portail" ? "Vérifiez la date de facturation sur la plateforme (aujourd’hui ou avant)." : "Vérifiez la date d’envoi (aujourd’hui ou avant)." };
  const { data: f } = await supabase.from("factures").select("id, numero, statut, details")
    .eq("id", factureId).eq("owner_id", user.id).eq("dossier_id", dossierId).maybeSingle();
  if (!f) return { ok: false, message: "Cette facture n’est pas accessible." };
  if (attendu === "portail" && !factureParPortailOpticien(f.details)) return { ok: false, message: "Cette facture ne se facture pas sur une plateforme : utilisez « Envoyée à la mutuelle »." };
  const maj = envoiEnregistre(f as { statut: string; details?: unknown }, date);
  if ("erreur" in maj) return { ok: false, message: maj.erreur };
  const { data: faite } = await supabase.from("factures").update(maj).eq("id", factureId).eq("owner_id", user.id)
    .eq("details->>envoi_mutuelle", "a_faire").select("id");
  if (!faite?.length) return { ok: false, message: "La facture n’a pas pu être mise à jour : rechargez la page pour voir son état." };
  await supabase.from("observations").insert({ owner_id: user.id, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
    texte: noteEnvoi(String(f.numero), date, f.details) });
  await reglerFacturation(supabase, user.id, dossierId);
  revalidatePath(`/espace/dossiers/${dossierId}`);
  revalidatePath("/espace/factures");
  revalidatePath("/espace/facturer-plateformes");
  return { ok: true, message: factureParPortailOpticien(f.details) ? "Facturation sur la plateforme enregistrée." : "Envoi enregistré." };
}
