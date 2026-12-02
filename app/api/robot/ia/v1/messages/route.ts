import { NextResponse } from "next/server";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";
import { alerterCreateur } from "@/lib/alerte-createur";

/**
 * Relais IA du Robot Miya : le robot du magasin n'a jamais la clé de l'IA. Il présente son jeton,
 * le serveur vérifie le robot et l'abonnement, puis transmet la requête avec la clé du serveur.
 */
export const maxDuration = 300;

const MODELES = new Set(["claude-opus-5-5"]);
const FORMAT = (message: string, statut: number) =>
  NextResponse.json({ type: "error", error: { type: "miya_error", message } }, { status: statut });

export async function POST(req: Request) {
  const robot = await robotDepuisRequete(req);
  if (estRefus(robot)) return FORMAT(robot.erreur, robot.statut);
  const corps = await req.text();
  let modele = "";
  try { modele = (JSON.parse(corps) as { model?: string }).model ?? ""; } catch { return FORMAT("Requête illisible.", 400); }
  if (!MODELES.has(modele)) return FORMAT("Modèle non autorisé.", 400);

  const entetes: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
    "anthropic-version": req.headers.get("anthropic-version") ?? "2023-06-01",
  };
  const beta = req.headers.get("anthropic-beta");
  if (beta) entetes["anthropic-beta"] = beta;

  const rep = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: entetes, body: corps });
  if (!rep.ok) {
    const detail = await rep.text();
    console.error(`Relais IA robot ${robot.robotId} : ${rep.status} ${detail.slice(0, 500)}`);
    if (/credit balance/i.test(detail) || rep.status === 401) {
      await alerterCreateur("⚠️ IA indisponible : crédits épuisés ou clé invalide", `Robot Miya : ${detail.slice(0, 300)}\nRechargez les crédits sur console.anthropic.com (Billing).`);
    }
    // Message neutre pour le magasin (le détail reste dans les journaux du serveur)
    const message = /credit balance/i.test(detail)
      ? "Service Miya momentanément indisponible : l'équipe Miya a été prévenue."
      : rep.status === 429 ? "Miya est très sollicitée, nouvel essai dans un instant." : `Service Miya indisponible (${rep.status}).`;
    return FORMAT(message, rep.status === 429 ? 429 : rep.status >= 500 ? 503 : 400);
  }
  return new NextResponse(await rep.text(), { status: 200, headers: { "content-type": "application/json" } });
}
