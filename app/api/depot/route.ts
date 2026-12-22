import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { executerAgent, type Fichier } from "@/lib/agents/run";
import { creerTache } from "@/lib/taches-ecriture";
import { estRefus, robotDepuisRequete } from "@/lib/robot-miya";

/**
 * Dépôt depuis les dossiers du bureau du magasin (« Miya\PEC A FAIRE », « DEVIS »…).
 * Le robot du magasin envoie les scans dans le stockage temporaire puis appelle cette route :
 * on lance l'agent qui correspond au dossier où le scan a été déposé, puis on efface les fichiers
 * (les originaux restent sur le PC du magasin, l'ordonnance n'est pas hébergée).
 */
export const maxDuration = 300;

const PAR_DOSSIER: Record<string, { agent: string; input: (note: string) => Record<string, string> }> = {
  "PEC A FAIRE": {
    agent: "prise_en_charge",
    input: (note) => ({ operation: "Demande de prise en charge", client: "voir l'ordonnance jointe", mutuelle: "voir la carte mutuelle jointe", devis: note }),
  },
  DEVIS: {
    agent: "devis",
    input: (note) => ({ client: "voir l'ordonnance jointe", correction: "voir l'ordonnance jointe", mutuelle: "voir la carte mutuelle jointe", souhaits: note }),
  },
  "A FACTURER": {
    agent: "facturation",
    input: (note) => ({ client: "voir les documents joints", couverture: "Autre / je ne sais pas", vente: note || "voir les documents joints (devis signé, accord de prise en charge)" }),
  },
  RA: {
    agent: "adaptation",
    // La nouvelle correction vient de la note déposée avec les scans (fichier texte)
    input: (note) => ({ client: "voir l'ordonnance jointe", od: note || "non fournie", og: note ? "voir la note" : "non fournie", commentaire: note }),
  },
};

const TYPES: Record<string, string> = {
  pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
};

function autorise(req: NextRequest) {
  const attendu = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`);
  const recu = Buffer.from(req.headers.get("authorization") ?? "");
  return !!process.env.CRON_SECRET && attendu.length === recu.length && timingSafeEqual(attendu, recu);
}

export async function POST(req: NextRequest) {
  // Robot Miya (jeton de jumelage : le magasin vient du jeton) ou ancien robot (secret serveur)
  let ownerDuRobot: string | null = null;
  if (!autorise(req)) {
    const robot = await robotDepuisRequete(req);
    if (estRefus(robot)) return NextResponse.json({ error: robot.erreur }, { status: robot.statut });
    ownerDuRobot = robot.ownerId;
  }
  const corps = (await req.json()) as { owner_id: string; dossier: string; chemins: string[]; note?: string };
  const { dossier, chemins, note } = corps;
  const ownerId = ownerDuRobot ?? corps.owner_id;
  const cible = PAR_DOSSIER[dossier];
  if (!ownerId || !cible || !Array.isArray(chemins) || !chemins.length) {
    return NextResponse.json({ error: "dépôt invalide" }, { status: 400 });
  }
  // Seuls les fichiers du magasin, dans sa zone de dépôt temporaire
  if (chemins.some((c) => !c.startsWith(`${ownerId}/depot/`) || c.includes(".."))) {
    return NextResponse.json({ error: "chemin refusé" }, { status: 400 });
  }

  const admin = createAdminClient();
  const nettoyer = () => admin.storage.from("documents").remove(chemins);
  try {
    const { data: mag } = await admin.from("magasins").select("mode_demo").eq("owner_id", ownerId).maybeSingle();
    if (!mag) return NextResponse.json({ error: "magasin inconnu" }, { status: 404 });

    // Mode démo : aucun crédit Claude, on signale simplement le nouveau dossier
    if (mag.mode_demo) {
      await creerTache(admin, ownerId, {
        type: "depot", source: "agent",
        titre: `Nouveau scan dans « ${dossier} » (mode démo)`,
        detail: `${chemins.length} fichier(s) déposé(s). En mode réel, Miya aurait créé le dossier et lancé la suite.`,
      });
      return NextResponse.json({ ok: true, demo: true });
    }

    const fichiers: Fichier[] = [];
    for (const chemin of chemins) {
      const { data } = await admin.storage.from("documents").download(chemin);
      if (!data) continue;
      const ext = chemin.split(".").pop()?.toLowerCase() ?? "";
      if (!TYPES[ext]) continue;
      fichiers.push({
        nom: chemin.split("/").pop()!.replace(/^[0-9a-f-]{36}-/, ""), type: TYPES[ext],
        base64: Buffer.from(await data.arrayBuffer()).toString("base64"),
      });
    }
    if (!fichiers.length) return NextResponse.json({ error: "aucun scan lisible" }, { status: 400 });

    const res = await executerAgent(admin, ownerId, cible.agent, cible.input((note ?? "").slice(0, 2000)), fichiers,
      { source: "scan", conserver: false });
    return NextResponse.json(res.ok ? { ok: true, missionId: res.missionId ?? null } : { ok: false, error: res.error });
  } finally {
    await nettoyer();
  }
}
