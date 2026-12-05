import { NextResponse } from "next/server";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { alerterCreateur } from "@/lib/alerte-createur";
import { createAdminClient } from "@/lib/supabase/admin";
import { estimerRequete } from "@/lib/ia/estimation";
import { estBudgetAtteint, finaliser, reserver, type Suivi } from "@/lib/ia/budget";

/**
 * Relais IA du Robot Miya : le robot du magasin n'a jamais la clé de l'IA. Il présente son jeton,
 * le serveur vérifie le robot et l'abonnement, réserve la dépense sur le budget IA, puis transmet
 * la requête avec la clé du serveur et enregistre le coût réel (compteurs seulement, jamais le contenu).
 */
export const maxDuration = 300;

const MODELES = new Set(["claude-opus-5-5"]);
const FORMAT = (message: string, statut: number, code?: string) =>
  NextResponse.json({ type: "error", error: { type: "miya_error", message, ...(code ? { code } : {}) } }, { status: statut });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ROUTES = new Set(["robot:tour", "robot:rediger", "robot:apprendre"]);
const nettoyer = (v: string | null, motif: RegExp) => (v && motif.test(v) ? v : null);

export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return FORMAT(robot.erreur, robot.statut);
  const corps = await req.text();
  let params: { model?: string; max_tokens?: number; system?: unknown; messages?: unknown; tools?: unknown; output_config?: { effort?: string } };
  try { params = JSON.parse(corps); } catch { return FORMAT("Requête illisible.", 400); }
  const modele = params.model ?? "";
  if (!MODELES.has(modele)) return FORMAT("Modèle non autorisé.", 400);

  // Rattachement au budget : en-têtes envoyés par les robots à jour (les anciens n'ont que le budget de campagne)
  const db = createAdminClient();
  let missionId = nettoyer(req.headers.get("x-miya-mission"), UUID);
  if (missionId) {
    const { data: m } = await db.from("missions").select("id").eq("id", missionId).eq("owner_id", robot.ownerId).maybeSingle();
    if (!m) missionId = null;
  }
  const suivi: Suivi = {
    ownerId: robot.ownerId,
    missionId,
    operationId: missionId ? nettoyer(req.headers.get("x-miya-operation"), UUID) : null,
    route: ROUTES.has(req.headers.get("x-miya-route") ?? "") ? req.headers.get("x-miya-route")! : "robot:ancien",
    categorie: nettoyer(req.headers.get("x-miya-categorie"), /^(decouverte|mission:[a-z_]{1,40})$/),
  };
  const prefixe = Number(req.headers.get("x-miya-prefixe") ?? 0);
  const estimation = estimerRequete({ ...params, model: modele }, suivi.route, Number.isFinite(prefixe) ? prefixe : 0);
  let reservation;
  try {
    reservation = await reserver(db, suivi, estimation.usd);
  } catch (e) {
    if (!estBudgetAtteint(e)) throw e;
    // 402 : jamais réessayé automatiquement par le robot (contrairement à 429 et 5xx)
    return FORMAT(e.raison === "operation" ? e.message : "Service Miya momentanément indisponible : l'équipe Miya a été prévenue.",
      402, e.raison === "operation" ? "budget_operation" : "budget_campagne");
  }

  const entetes: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
    "anthropic-version": req.headers.get("anthropic-version") ?? "2023-06-01",
  };
  const beta = req.headers.get("anthropic-beta");
  if (beta) entetes["anthropic-beta"] = beta;

  const debut = Date.now();
  let rep: Response;
  try {
    rep = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: entetes, body: corps });
  } catch {
    // Coupure réseau : l'appel a pu être facturé, on retient l'estimation
    await finaliser(db, reservation, suivi, { modele, effort: params.output_config?.effort, usage: null, dureeMs: Date.now() - debut, succes: false, erreur: "reseau" });
    return FORMAT("Service Miya indisponible (réseau).", 503);
  }
  if (!rep.ok) {
    const detail = await rep.text();
    await finaliser(db, reservation, suivi, {
      modele, effort: params.output_config?.effort, usage: null, dureeMs: Date.now() - debut, succes: false,
      erreur: `http_${rep.status}`, coutSiInconnu: 0,
    });
    console.error(`Relais IA robot ${robot.robotId} : ${rep.status} ${detail.slice(0, 500)}`);
    if (/credit balance/i.test(detail) || rep.status === 401) {
      await alerterCreateur("IA indisponible : crédits épuisés ou clé invalide", `Robot Miya : ${detail.slice(0, 300)}\nRechargez les crédits sur console.anthropic.com (Billing).`);
    }
    // Message neutre pour le magasin (le détail reste dans les journaux du serveur)
    const message = /credit balance/i.test(detail)
      ? "Service Miya momentanément indisponible : l'équipe Miya a été prévenue."
      : rep.status === 429 ? "Miya est très sollicitée, nouvel essai dans un instant." : `Service Miya indisponible (${rep.status}).`;
    return FORMAT(message, rep.status === 429 ? 429 : rep.status >= 500 ? 503 : 400);
  }
  const texte = await rep.text();
  let reponse: { model?: string; usage?: Record<string, unknown>; stop_reason?: string } = {};
  try { reponse = JSON.parse(texte); } catch { /* compté à l'estimation */ }
  await finaliser(db, reservation, suivi, {
    modele: reponse.model ?? modele, effort: params.output_config?.effort, usage: reponse.usage ?? null,
    dureeMs: Date.now() - debut, succes: reponse.stop_reason !== "refusal", arret: reponse.stop_reason ?? null,
  });
  return new NextResponse(texte, { status: 200, headers: { "content-type": "application/json" } });
}
