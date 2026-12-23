import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

type Etat = "disponible" | "occupe" | "pause" | "arret";
type Action = "pause" | "resume" | "stop";
type Commande = { id: string; pid: number; action: Action };
/** Arrêt (« Redémarrer », « Quitter ») ou pause demandés par Miya Desktop pendant une mission, pas encore accusés. */
export type DemandeMission = { id: string; action: "stop" | "pause"; depuis: number };
const GUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

/**
 * Commande lue pendant une mission : la dernière commande de Miya Desktop l'emporte (« Reprendre » annule une pause ou
 * un arrêt pas encore faits). L'heure de la première demande est gardée tant que l'action ne change pas : c'est d'elle
 * que part le délai de 30 s de l'arrêt fait depuis l'extérieur de la mission. Une commande déjà accusée ne compte plus.
 */
export function demandePendantMission(
  commande: Pick<Commande, "id" | "action"> | null, accuse: string | null, actuelle: DemandeMission | null, maintenant: number,
): DemandeMission | null {
  if (!commande || commande.id === accuse) return actuelle;
  if (commande.action === "resume") return null;
  return { id: commande.id, action: commande.action, depuis: actuelle?.action === commande.action ? actuelle.depuis : maintenant };
}

/**
 * Canal local, inclus uniquement dans le processus du robot. Entre deux missions, chaque commande est appliquée et
 * accusée aussitôt. Pendant une mission, la commande est lue toutes les 3 s : un arrêt ou une pause devient une demande
 * (demande()) que la mission applique au prochain geste sûr ; l'accusé de réception n'est écrit qu'ensuite.
 * avantArret : fait juste avant d'accuser un arrêt (fermer le Chrome du robot).
 * enPause : robot relancé par Miya Desktop alors que le poste était en pause (redémarrage automatique) : il démarre en
 * pause, et les missions mises en pause par le poste attendent « Reprendre ».
 * L'état est publié toutes les 3 s en permanence (aussi pendant un long passage dans les dossiers du bureau ou un
 * abonnement inactif) : Miya Desktop ne prend jamais pour planté un robot qui travaille.
 */
export function creerControleDesktop({ repertoire, version, avantArret, enPause }: {
  repertoire?: string; version: string; avantArret?: () => Promise<void>; enPause?: boolean;
}) {
  // Sans Miya Desktop, les robots cloud et historiques conservent leur comportement.
  const chemin = repertoire && path.isAbsolute(repertoire) ? repertoire : null;
  let etat: Etat = enPause ? "pause" : "disponible";
  let accuse: string | null = null;
  let mission: string | null = null;
  let connecte = false;
  let demande: DemandeMission | null = null;
  let file = Promise.resolve();
  let intervalle: ReturnType<typeof setInterval> | undefined;
  let battement: ReturnType<typeof setInterval> | undefined;

  // creer : faux pour la publication régulière (un dossier de contrôle retiré n'est pas recréé)
  const publier = async (creer = true) => {
    if (!chemin) return;
    if (creer) await mkdir(chemin, { recursive: true, mode: 0o700 });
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

  /** Hors mission : publication seule (aucune commande lue ni accusée ici), toutes les 3 s, dès le premier passage. */
  const battre = () => {
    if (battement || !chemin) return;
    battement = setInterval(() => {
      void programmer(async () => { if (etat === "disponible" || etat === "pause") await publier(false); }).catch(() => {});
    }, 3_000);
    battement.unref();
  };

  /** Pendant une mission : lit la commande (sans l'accuser) puis publie l'état, toutes les 3 s. */
  const surveiller = async () => {
    if (etat !== "occupe") return;
    try { demande = demandePendantMission(await lire(), accuse, demande, Date.now()); } catch { /* lecture impossible : rien ne change */ }
    await publier().catch(() => {});
  };

  const controle = {
    actif: !!repertoire,
    connexion(ok: boolean) { connecte = ok; },
    /** Arrêt ou pause demandés pendant la mission en cours (null : rien). */
    demande(): DemandeMission | null { return etat === "occupe" ? demande : null; },
    actualiser(): Promise<Etat> {
      if (!repertoire) return Promise.resolve("disponible");
      if (!chemin) return Promise.resolve("pause");
      battre();
      return programmer(async () => {
        if (etat === "occupe") { await surveiller(); return etat; }
        try {
          const commande = await lire();
          if (etat !== "arret" && commande && commande.id !== accuse) {
            if (commande.action === "stop" && avantArret) await avantArret().catch(() => {});
            etat = commande.action === "stop" ? "arret" : commande.action === "pause" ? "pause" : "disponible";
            accuse = commande.id;
          }
          await publier();
          return etat;
        } catch { return etat === "arret" ? "arret" : "pause"; }
      });
    },
    /**
     * Arrêt fait depuis l'extérieur de la mission (aucun geste sûr atteint à temps) : la mission est déjà mise de côté et
     * Chrome fermé ; l'arrêt demandé est accusé. Sans demande d'arrêt en attente, rien n'est écrit.
     */
    async accuserArret() {
      if (!chemin) return;
      if (intervalle) clearInterval(intervalle);
      intervalle = undefined;
      await programmer(async () => {
        if (!demande || demande.action !== "stop") return;
        etat = "arret";
        accuse = demande.id;
        demande = null;
        mission = null;
        await publier().catch(() => {});
      });
    },
    async occuper(id: string) {
      if (!chemin) return;
      await programmer(async () => {
        if (etat === "arret") return;
        etat = "occupe";
        demande = null;
        mission = GUID.test(id) ? id : null;
        await publier().catch(() => {});
        intervalle = setInterval(() => { void programmer(surveiller).catch(() => {}); }, 3_000);
        intervalle.unref();
      });
    },
    async liberer() {
      if (!chemin) return;
      if (intervalle) clearInterval(intervalle);
      intervalle = undefined;
      await programmer(async () => {
        // Arrêt déjà accusé : le robot s'arrête, rien d'autre n'est publié
        if (etat === "arret") return;
        etat = "disponible";
        demande = null;
        mission = null;
        await publier().catch(() => {});
      });
    },
    /**
     * Attente hors mission (abonnement inactif…) : l'état est publié et la commande lue dès le début puis toutes les 3 s,
     * pour que Miya Desktop voie le robot vivant et que « Redémarrer » ou « Quitter » soient appliqués sans attendre la
     * fin de l'attente. Rend « arret » dès qu'un arrêt est accusé, sinon le dernier état lu.
     */
    async patienter(ms: number, pas = 3_000): Promise<Etat> {
      const fin = Date.now() + ms;
      let lu = await controle.actualiser();
      while (lu !== "arret" && Date.now() < fin) {
        await new Promise((r) => setTimeout(r, Math.max(0, Math.min(pas, fin - Date.now()))));
        lu = await controle.actualiser();
      }
      return lu;
    },
  };
  return controle;
}
