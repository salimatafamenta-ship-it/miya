import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-dynamic";

/** Retourne le manifeste (version + empreinte SHA-256) du moteur robot.mjs pour la mise à jour auto de Miya Desktop. */
export async function GET() {
  try {
    const brut = await readFile(join(process.cwd(), "public", "robot", "robot.json"), "utf8");
    const manifeste = JSON.parse(brut);
    return NextResponse.json(manifeste, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch {
    return NextResponse.json({ erreur: "Manifeste moteur indisponible." }, { status: 404 });
  }
}
