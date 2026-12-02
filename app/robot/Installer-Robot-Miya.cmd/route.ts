/** Fichier à double-cliquer : lance l'installateur du Robot Miya (aucun droit administrateur). */
export async function GET(req: Request) {
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? new URL(req.url).origin).replace(/\/$/, "");
  const cmd = [
    "@echo off",
    "title Installation du robot Miya",
    `powershell -NoProfile -ExecutionPolicy Bypass -Command "irm ${site}/robot/installer.ps1 | iex"`,
    "echo.",
    "pause",
    "",
  ].join("\r\n");
  return new Response(cmd, {
    headers: {
      "content-type": "application/octet-stream",
      "content-disposition": 'attachment; filename="Installer-Robot-Miya.cmd"',
      "cache-control": "no-store",
    },
  });
}
