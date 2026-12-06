import { NextResponse } from "next/server";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { alerterCreateur } from "@/lib/alerte-createur";
import { createAdminClient } from "@/lib/supabase/admin";
import { BUDGET_SORTIE_MINIMALE, categorieMission, estBudgetAtteint, finaliser, reserverAppel, type Suivi } from "@/lib/ia/budget";
import { ROUTES_RELAIS, requeteRoutable, verifierRequeteRelais } from "@/lib/ia/relais";
import { adapterParams, categoriePlafond, chaine, lireReglages, NIVEAUX, verdictTexte, type Niveau } from "@/lib/ia/routeur";
import { ENTETE_SORTIE_ADAPTATIVE, niveauTour } from "@/lib/ia/robot-strategie";

/**
 * Relais IA du Robot Miya : le robot du magasin n'a jamais la clé de l'IA. Il présente son jeton,
 * le serveur vérifie le robot, l'abonnement, la requête (modèle, options, taille de sortie) et la mission,
 * réserve la borne haute du coût sur le budget IA, transmet la requête avec la clé du serveur
 * puis enregistre le coût réel (compteurs seulement, jamais le contenu).
 *
 * Ce que le robot ne décide pas : l'opération (= la mission, plafond cumulé), la catégorie (déduite ici),
 * le montant réservé (calculé ici sur la requête réelle).
 */
export const maxDuration = 300;

const FORMAT = (message: string, statut: number, code?: string, diagnostic?: string) =>
  NextResponse.json({ type: "error", error: {
    type: "miya_error", message, ...(code ? { code } : {}), ...(diagnostic ? { diagnostic } : {}),
  } }, { status: statut });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Db = ReturnType<typeof createAdminClient>;

/** Catégorie décidée par le serveur : « découverte » si aucune procédure, consigne ni leçon n'existe pour les sites. */
async function categorieServeur(db: Db, m: { type: string; owner_id: string; acces_id: string | null; autres_acces_ids: string[] | null }) {
  if (m.type === "apprentissage") return "decouverte";
  const ids = [m.acces_id, ...(m.autres_acces_ids ?? [])].filter(Boolean) as string[];
  if (!ids.length) return categorieMission(m.type, false);
  const { data: sites } = await db.from("acces").select("id, nom, consignes").in("id", ids).eq("owner_id", m.owner_id);
  const noms = (sites ?? []).map((s) => s.nom as string);
  const [{ count: propres }, { count: partages }, { count: lecons }] = await Promise.all([
    db.from("savoir_faire").select("id", { count: "exact", head: true }).eq("statut", "valide").eq("owner_id", m.owner_id).in("acces_id", ids),
    db.from("savoir_faire").select("id", { count: "exact", head: true }).eq("statut", "valide").eq("partage", true).in("site", noms.length ? noms : [""]),
    db.from("lecons").select("id", { count: "exact", head: true }).eq("statut", "validee").in("agent_id", noms.map((n) => `robot:${n}`)),
  ]);
  const principal = (sites ?? []).find((s) => s.id === m.acces_id);
  const connu = !!(propres || partages || lecons || principal?.consignes);
  return categorieMission(m.type, !connu);
}

export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return FORMAT(robot.erreur, robot.statut);
  const corps = await req.text();
  let params: Record<string, unknown> & { model: string; max_tokens: number; output_config?: { effort?: string } };
  try { params = JSON.parse(corps); } catch { return FORMAT("Requête illisible.", 400); }
  const beta = req.headers.get("anthropic-beta");
  const verdict = verifierRequeteRelais(params, beta);
  if (!verdict.ok) return FORMAT(verdict.erreur, 400);

  // Chaque appel est rattaché à une mission EN COURS de ce magasin : opération = mission (plafond cumulé, reprises comprises)
  const db = createAdminClient();
  const missionId = req.headers.get("x-miya-mission") ?? "";
  if (!UUID.test(missionId)) return FORMAT("Robot Miya à mettre à jour : redémarrez-le pour installer la dernière version.", 400, "robot_ancien");
  const { data: m } = await db.from("missions").select("id, owner_id, type, statut, acces_id, autres_acces_ids")
    .eq("id", missionId).eq("owner_id", robot.ownerId).maybeSingle();
  if (!m || !["en_cours", "prise_en_main"].includes(m.statut as string)) return FORMAT("Mission inconnue ou terminée.", 400, "mission");

  const { data: execution, error: erreurExecution } = await db.from("robot_executions")
    .select("robot_id").eq("mission_id", m.id).eq("owner_id", robot.ownerId).maybeSingle();
  // La table est additive. Seule son absence autorise la compatibilité avec une installation antérieure.
  if (erreurExecution && !["42P01", "PGRST205"].includes(erreurExecution.code ?? "")) {
    return FORMAT("Contrôle du poste temporairement indisponible.", 503);
  }
  if (execution && execution.robot_id !== robot.robotId) return FORMAT("Mission attribuée à un autre poste.", 403, "robot_execution");

  const { data: op } = await db.from("ia_operations").select("categorie").eq("operation_id", m.id).maybeSingle();
  const route = req.headers.get("x-miya-route") ?? "";
  const suivi: Suivi = {
    ownerId: robot.ownerId, missionId: m.id, operationId: m.id,
    route: ROUTES_RELAIS.has(route) ? route : "robot:tour",
    categorie: (op?.categorie as string | undefined) ?? await categorieServeur(db, m as Parameters<typeof categorieServeur>[1]),
  };
  const entetes: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
    "anthropic-version": req.headers.get("anthropic-version") ?? "2023-06-01",
  };
  if (beta) entetes["anthropic-beta"] = beta;

  // Routeur (phase 2) : pour une rédaction en texte simple, le SERVEUR choisit le modèle selon le réglage de la
  // créatrice (Opus par défaut) et passe au modèle suivant si la réponse est vide ou tronquée. Jamais sur un refus.
  // Le robot n'a rien à changer : il demande toujours Opus.
  const reglages = await lireReglages(db as unknown as Parameters<typeof lireReglages>[0]);
  let rangTour = 0; // boucle du robot : nombre de niveaux montés depuis le réglage de départ
  let niveaux: (Niveau | null)[] = requeteRoutable(suivi.route, params, beta) ? chaine(suivi.route, reglages.routage) : [null];
  // Phase 3 : boucle du robot. Modèle de départ selon la catégorie de la mission (réglage de la créatrice, Opus par
  // défaut) ; le robot peut seulement demander un modèle PLUS fort (x-miya-niveau, après une escalade), jamais moins.
  // Un robot d'avant la phase 3 (sans en-tête x-miya-strategie) ne sait pas escalader : il reste sur Opus.
  if (suivi.route === "robot:tour" && req.headers.get("x-miya-strategie") === "3") {
    const demande = req.headers.get("x-miya-niveau") ?? "";
    const plancher = (NIVEAUX as string[]).includes(demande) ? (demande as Niveau) : undefined;
    const cat = categoriePlafond(suivi.categorie ?? "standard", reglages.categories);
    const n = niveauTour(cat, reglages.routage, plancher);
    rangTour = NIVEAUX.indexOf(n) - NIVEAUX.indexOf(niveauTour(cat, reglages.routage));
    niveaux = [n === "opus" ? null : n]; // Opus : requête transmise telle quelle (aucun changement)
  }
  const sortieAdaptative = req.headers.get(ENTETE_SORTIE_ADAPTATIVE) === "1";
  let derniere: NextResponse | null = null;
  for (let i = 0; i < niveaux.length; i++) {
    const p = niveaux[i] ? adapterParams(params, niveaux[i]!) : params;
    const essai = await envoyer(db, robot.robotId, { ...suivi, escalade: i + rangTour }, p, entetes, sortieAdaptative);
    if ("erreur" in essai) return essai.erreur;
    derniere = new NextResponse(essai.texte, { status: 200, headers: {
      "content-type": "application/json", ...(essai.sortieReduite ? { [ENTETE_SORTIE_ADAPTATIVE]: "1" } : {}),
    } });
    if (verdictTexte(essai.reponse) !== "escalader") break;
  }
  return derniere!;
}

/** UN appel facturable : réservation de la borne haute, envoi unique, enregistrement du coût réel. */
async function envoyer(
  db: Db, robotId: string, suivi: Suivi,
  params: Record<string, unknown> & { model: string; max_tokens: number; output_config?: { effort?: string } },
  entetes: Record<string, string>, sortieAdaptative: boolean,
): Promise<{ erreur: NextResponse } | { texte: string; sortieReduite: boolean; reponse: { model?: string; usage?: Record<string, unknown>; stop_reason?: string; content?: { type: string; text?: string }[] } }> {
  let appel;
  try {
    appel = await reserverAppel(db, suivi, params, { sortieAdaptative });
  } catch (e) {
    if (!estBudgetAtteint(e)) throw e;
    // 402 : jamais réessayé automatiquement par le robot (contrairement à 429 et 5xx)
    const code = e.raison === "operation" ? "budget_operation" : e.raison === "magasin" ? "budget_magasin" : "budget_campagne";
    const diagnostic = e.detail.diagnostic === BUDGET_SORTIE_MINIMALE ? BUDGET_SORTIE_MINIMALE : undefined;
    return { erreur: FORMAT(e.raison === "operation" ? e.message : "Service Miya momentanément indisponible : l'équipe Miya a été prévenue.", 402, code, diagnostic) };
  }

  const { reservation } = appel;
  const effort = params.output_config?.effort ?? null;
  const debut = Date.now();
  let rep: Response;
  try {
    // Un seul envoi : un nouvel essai du robot repasse par une nouvelle réservation
    rep = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: entetes, body: JSON.stringify(appel.params) });
  } catch {
    // Coupure réseau : l'appel a pu être facturé, on retient la borne haute
    await finaliser(db, reservation, suivi, { modele: params.model, effort, usage: null, dureeMs: Date.now() - debut, succes: false, erreur: "reseau" });
    return { erreur: FORMAT("Service Miya indisponible (réseau).", 503) };
  }
  if (!rep.ok) {
    const detail = await rep.text();
    await finaliser(db, reservation, suivi, {
      modele: params.model, effort, usage: null, dureeMs: Date.now() - debut, succes: false, erreur: `http_${rep.status}`, coutSiInconnu: 0,
    });
    console.error(`Relais IA robot ${robotId} : ${rep.status} ${detail.slice(0, 500)}`);
    if (/credit balance/i.test(detail) || rep.status === 401) {
      await alerterCreateur("IA indisponible : crédits épuisés ou clé invalide", `Robot Miya : ${detail.slice(0, 300)}\nRechargez les crédits sur console.anthropic.com (Billing).`);
    }
    // Message neutre pour le magasin (le détail reste dans les journaux du serveur)
    const message = /credit balance/i.test(detail)
      ? "Service Miya momentanément indisponible : l'équipe Miya a été prévenue."
      : rep.status === 429 ? "Miya est très sollicitée, nouvel essai dans un instant." : `Service Miya indisponible (${rep.status}).`;
    return { erreur: FORMAT(message, rep.status === 429 ? 429 : rep.status >= 500 ? 503 : 400) };
  }
  const texte = await rep.text();
  let reponse: { model?: string; usage?: Record<string, unknown>; stop_reason?: string; content?: { type: string; text?: string }[] } = {};
  try { reponse = JSON.parse(texte); } catch { /* usage inconnu : borne haute retenue */ }
  await finaliser(db, reservation, suivi, {
    modele: reponse.model ?? params.model, effort, usage: reponse.usage ?? null,
    dureeMs: Date.now() - debut, succes: reponse.stop_reason !== "refusal", arret: reponse.stop_reason ?? null,
  });
  // Réponse illisible : rendue telle quelle (on n'escalade pas à l'aveugle)
  return { texte, sortieReduite: appel.params.max_tokens < params.max_tokens, reponse: reponse.content ? reponse : { ...reponse, content: [{ type: "text", text: "?" }] } };
}
