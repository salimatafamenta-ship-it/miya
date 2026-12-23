"use server";
// « Confier une tâche à Miya » : envoi des formulaires « Dossier existant » et « Tâche du magasin », et départ
// immédiat d'une mission prévue. Chaque action commence par requireUser() et reste limitée au magasin connecté.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { cleDuParcours, erreurPerimetre, estResultat, lirePerimetre } from "@/lib/tache-confier";
import { avecReponsesDejaDonnees, reponsesDejaDonnees, reponsesRetenues, type PecResume } from "@/lib/tache-questions";
import { reponsesDepuis } from "@/lib/inscription";
import { FREQUENCES, jourValide, lireLancement, maintenantParis, premierJour, type Frequence, type Lancement } from "@/lib/tache-lancement";
import { creerMissionTache, demarrerPrevue, type DemandeTache } from "@/lib/tache-serveur";
import { cleDuGenre, lireReponsesTache } from "@/lib/formulaire-taches";
import { tacheRegleePubliee } from "@/lib/formulaire-taches-serveur";

export type EtatConfier = { erreur: string } | null;

const txt = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Plus loin qu'un an : refusé (une date si lointaine est presque toujours une faute de frappe). */
const UN_AN = 366;

/** Le moment choisi : maintenant (null), une date, ou une répétition (tâche du magasin seulement). */
function lireQuand(form: FormData, genre: "dossier" | "magasin", aujourdhui: string): { lancement: Lancement | null } | { erreur: string } {
  const quand = txt(form, "quand") || "maintenant";
  if (quand === "maintenant") return { lancement: null };
  const limite = new Date(`${aujourdhui}T12:00:00Z`);
  limite.setUTCDate(limite.getUTCDate() + UN_AN);
  const max = limite.toISOString().slice(0, 10);
  if (quand === "date") {
    const le = txt(form, "le");
    if (!jourValide(le)) return { erreur: "Choisissez la date de départ." };
    if (le < aujourdhui) return { erreur: "La date choisie est déjà passée." };
    if (le > max) return { erreur: "Choisissez une date dans l’année qui vient." };
    return { lancement: { le } };
  }
  const frequence = FREQUENCES.find((f) => f === quand) as Frequence | undefined;
  if (!frequence || genre !== "magasin") return { erreur: "Choisissez quand Miya doit faire cette tâche." };
  const jourSemaine = Number(txt(form, "jour_semaine")) || 1;
  const jourMois = Number(txt(form, "jour_mois")) || 1;
  if (jourSemaine < 1 || jourSemaine > 7 || jourMois < 1 || jourMois > 28) return { erreur: "Vérifiez le jour choisi." };
  const le = premierJour(frequence, aujourdhui, { jourSemaine, jourMois });
  return { lancement: { le, frequence, ...(frequence === "hebdomadaire" ? { jour_semaine: jourSemaine } : {}), ...(frequence === "mensuel" ? { jour_mois: jourMois } : {}) } };
}

/** Envoi d'un des deux formulaires : une mission, jamais deux identiques ; une tâche du magasin ne crée aucun dossier. */
export async function confierTache(_: EtatConfier, form: FormData): Promise<EtatConfier> {
  const { supabase, user } = await requireUser();
  const genre = txt(form, "genre") === "magasin" ? "magasin" : "dossier";
  const mode = (["attente", "preparer", "confier"] as const).find((m) => m === txt(form, "mode"));
  if (!mode) return { erreur: "Choisissez « Enregistrer en attente », « Préparer sans envoyer » ou « Confier à Miya »." };
  const tache = txt(form, "tache");
  const libre = txt(form, "libre").slice(0, 2000);
  if (!tache) return { erreur: "Choisissez la tâche à confier." };
  if (tache === "libre" ? !libre : !UUID.test(tache)) return { erreur: tache === "libre" ? "Écrivez ce que Miya doit faire." : "Choisissez la tâche à confier." };
  const dossierId = genre === "dossier" ? txt(form, "dossier_id") : "";
  if (genre === "dossier" && !UUID.test(dossierId)) return { erreur: "Choisissez d’abord le dossier." };

  const aujourdhui = maintenantParis().date;
  const quand = lireQuand(form, genre, aujourdhui);
  if ("erreur" in quand) return quand;
  // « Enregistrer en attente » ne garde ni date ni répétition : on ne les efface pas sans le dire
  if (mode === "attente" && quand.lancement) {
    return { erreur: "« Enregistrer en attente » ne garde pas de date : choisissez « Maintenant », ou « Confier à Miya » pour qu’elle parte à la date choisie." };
  }

  // Réponses aux questions utiles : seulement celles du parcours, et une demande de prise en charge de ce dossier
  let pecs: PecResume[] = [];
  let brutes: Record<string, unknown> = {};
  for (const [k, v] of form.entries()) {
    if (!k.startsWith("q:") || typeof v !== "string") continue;
    const id = k.slice(2);
    brutes[id] = brutes[id] === undefined ? v : [...(Array.isArray(brutes[id]) ? brutes[id] as string[] : [brutes[id] as string]), v];
  }
  const parcours = tache === "libre" ? null : cleDuParcours(tache);
  if (genre === "dossier") {
    const [{ data }, { data: dossier }, { data: mag }] = await Promise.all([
      supabase.from("prises_en_charge").select("id, organisme, plateforme, numero_pec, statut, motif, created_at")
        .eq("owner_id", user.id).eq("dossier_id", dossierId).order("created_at", { ascending: false }),
      supabase.from("dossiers").select("champs").eq("id", dossierId).eq("owner_id", user.id).maybeSingle(),
      supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle(),
    ]);
    pecs = (data ?? []) as PecResume[];
    // Les réponses déjà données pour ce dossier et montrées « Déjà connu » partent aussi avec la mission
    const champs = (dossier?.champs && typeof dossier.champs === "object" ? dossier.champs : {}) as Record<string, unknown>;
    const saisies = Object.fromEntries(Object.entries(brutes).filter(([, v]) => typeof v === "string")) as Record<string, string>;
    brutes = avecReponsesDejaDonnees(brutes, reponsesDejaDonnees(parcours, {
      vente: (champs.vente && typeof champs.vente === "object" ? champs.vente : null) as Record<string, unknown> | null,
      pecs, magasin: reponsesDepuis((mag?.parametres as Record<string, unknown> | null) ?? null).reponses,
      dossier: (champs.reponses_taches && typeof champs.reponses_taches === "object" ? champs.reponses_taches : {}) as Record<string, unknown>,
      saisies,
    }));
  }

  let perimetre = null, resultat = null;
  if (genre === "magasin") {
    perimetre = lirePerimetre({
      periode: txt(form, "p_periode"), du: txt(form, "p_du"), au: txt(form, "p_au"), sources: form.getAll("p_sources").map(String),
      plateforme: txt(form, "p_plateforme"), mutuelle: txt(form, "p_mutuelle"), fournisseur: txt(form, "p_fournisseur"),
      type: txt(form, "p_type"), etat: txt(form, "p_etat"), montantMin: txt(form, "p_montant"), ancienneteJours: txt(form, "p_anciennete"),
      quantite: txt(form, "p_quantite"), documents: txt(form, "p_documents"), consigne: txt(form, "p_consigne"),
    });
    const e = erreurPerimetre(perimetre);
    if (e) return { erreur: e };
    const r = txt(form, "resultat");
    if (!estResultat(r)) return { erreur: "Choisissez le résultat attendu." };
    resultat = r;
  }
  // Questions ajoutées par la créatrice (version publiée, consignes comprises) : une question requise sans réponse bloque l'envoi
  const cle = cleDuGenre(genre);
  const ajouts = lireReponsesTache(form, cle, await tacheRegleePubliee(cle, { pourOpticien: false }));
  if ("erreur" in ajouts) return { erreur: ajouts.erreur };
  const demande: DemandeTache = {
    genre, savoirFaireId: tache === "libre" ? null : tache, libre: tache === "libre" ? libre : undefined,
    dossierId: genre === "dossier" ? dossierId : null, reponses: reponsesRetenues(parcours, brutes, pecs),
    perimetre, resultat, mode, priorite: txt(form, "priorite") === "urgente" ? "urgente" : "normale",
    consigne: txt(form, "consigne").slice(0, 1500) || undefined,
    ...(ajouts.reponses.length ? { questionsAjoutees: ajouts.reponses } : {}),
  };
  // Une tâche non publiée n'est lançable que par la créatrice, sur un dossier de son propre magasin (revérifié par creerMissionTache)
  const createur = user.app_metadata?.role === "admin";
  const issue = await creerMissionTache(supabase, user.id, demande, quand.lancement, { createur });
  if (issue.genre === "refus") return { erreur: issue.message };
  revalidatePath("/espace/missions");
  revalidatePath("/espace", "layout");
  if (dossierId) revalidatePath(`/espace/dossiers/${dossierId}`);
  redirect(`/espace/missions/${issue.missionId}${issue.genre === "existante" ? "?deja=1" : ""}`);
}

/** « Lancer maintenant » une mission prévue : l'opticien la fait partir avant sa date ; la suivante d'une répétition est préparée. */
export async function lancerPrevueMaintenant(id: string) {
  const { supabase, user } = await requireUser();
  const { data: m } = await supabase.from("missions").select("id, owner_id, statut, donnees, dossier_id, instructions, titre")
    .eq("id", id).eq("owner_id", user.id).maybeSingle();
  const l = m ? lireLancement(m.donnees) : null;
  if (!m || m.statut !== "a_valider" || !l || l.parti_le) return;
  // Le clic de l'opticien vaut feu vert : la mission part « en attente » même si le magasin valide d'abord ; les
  // autorisations du jour restent écrites pour le robot (une opération « je valide » attend toujours la validation)
  await demarrerPrevue(supabase, { id: m.id as string, owner_id: user.id, donnees: m.donnees, instructions: m.instructions, dossier_id: m.dossier_id, titre: m.titre },
    new Date(), { feuVert: true });
  revalidatePath("/espace/missions");
  revalidatePath(`/espace/missions/${id}`);
  if (m.dossier_id) revalidatePath(`/espace/dossiers/${m.dossier_id}`);
}
