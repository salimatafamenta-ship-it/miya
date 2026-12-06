import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

type Etat = "disponible" | "occupe" | "pause" | "arret";
type Action = "pause" | "resume" | "stop";
type Commande = { id: string; pid: number; action: Action };
const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/** Canal local, inclus uniquement dans le processus du robot. Aucune commande pendant une mission. */
export function creerControleDesktop({ repertoire, version }: { repertoire?: string; version: string }) {
  // Sans Miya Desktop, les robots cloud et historiques conservent leur comportement.
  const chemin = repertoire && path.isAbsolute(repertoire) ? repertoire : null;
  let etat: Etat = "disponible";
  let accuse: string | null = null;
  let mission: string | null = null;
  let connecte = false;
  let file = Promise.resolve();
  let intervalle: ReturnType<typeof setInterval> | undefined;

  const publier = async () => {
    if (!chemin) return;
    await mkdir(chemin, { recursive: true, mode: 0o700 });
    const temporaire = path.join(chemin, `state-${process.pid}.tmp`);
    try {
      await writeFile(temporaire, JSON.stringify({
        pid: process.pid, ack: accuse, etat, mission, connecte, version,
        vuLe: new Date().toISOString(),
      }), { mode: 0o600 });
      await rename(temporaire, path.join(chemin, "state.json"));
    } finally { await rm(temporaire, { force: true }); }
  };

  const programmer = <T>(faire: () => Promise<T>) => {
    const operation = file.then(faire);
    file = operation.then(() => {}, () => {});
    return operation;
  };

  const lire = async (): Promise<Commande | null> => {
    const fichier = path.join(chemin!, "command.json");
    try {
      if ((await stat(fichier)).size > 1_024) return null;
      const valeur = JSON.parse(await readFile(fichier, "utf8")) as Partial<Commande> | null;
      if (!valeur || valeur.pid !== process.pid || typeof valeur.id !== "string" || !GUID.test(valeur.id)
        || (valeur.action !== "pause" && valeur.action !== "resume" && valeur.action !== "stop")) return null;
      return valeur as Commande;
    } catch (e) {
      if (e instanceof SyntaxError || (e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  };

  return {
    actif: !!repertoire,
    connexion(ok: boolean) { connecte = ok; },
    actualiser(): Promise<Etat> {
      if (!repertoire) return Promise.resolve("disponible");
      if (!chemin) return Promise.resolve("pause");
      return programmer(async () => {
        if (etat === "occupe") return etat;
        try {
          const commande = await lire();
          if (etat !== "arret" && commande && commande.id !== accuse) {
            etat = commande.action === "stop" ? "arret" : commande.action === "pause" ? "pause" : "disponible";
            accuse = commande.id;
          }
          await publier();
          return etat;
        } catch { return etat === "arret" ? "arret" : "pause"; }
      });
    },
    async occuper(id: string) {
      if (!chemin) return;
      await programmer(async () => {
        etat = "occupe";
        mission = GUID.test(id) ? id : null;
        await publier().catch(() => {});
        intervalle = setInterval(() => { void programmer(publier).catch(() => {}); }, 3_000);
        intervalle.unref();
      });
    },
    async liberer() {
      if (!chemin) return;
      if (intervalle) clearInterval(intervalle);
      intervalle = undefined;
      await programmer(async () => {
        etat = "disponible";
        mission = null;
        await publier().catch(() => {});
      });
    },
  };
}
