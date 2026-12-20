// Question posée par le robot à l'opticien : une question ne bloque pas tout le magasin.
// Le robot attend la réponse un court moment, écran ouvert ; sans réponse, il enregistre où il en est, met la
// mission en attente de réponse et libère la file pour les autres dossiers. La réponse écrite dans la
// conversation du dossier relance la même mission. Fonctions pures, testées dans tests/robot-question.test.ts.

/** Attente, écran ouvert, d'une réponse que l'opticien n'a pas commencé à donner. */
export const ATTENTE_REPONSE_MS = 2 * 60_000;

export type Question = { texte: string; etape: string; posee_le: string };
export type SuiteAttente = "attendre" | "rendre" | "liberer";

/**
 * Pendant la prise en main demandée pour une question :
 * - une réponse écrite suffit à rendre la main au robot, sauf si l'opticien est en train d'agir lui-même à l'écran ;
 * - sans aucun signe de l'opticien après ATTENTE_REPONSE_MS, la mission est libérée ;
 * - dès qu'il agit (clic, saisie, pause, prise de main), il garde la main jusqu'à « Rendre la main ».
 * Hors question (démonstration, prise de main volontaire, formation par la créatrice) : rien ne change.
 */
export function suiteAttente(e: { question: boolean; ecouleMs: number; activite: boolean; reponse: boolean; enPause: boolean }): SuiteAttente {
  if (!e.question || e.enPause) return "attendre";
  if (e.reponse && !e.activite) return "rendre";
  if (!e.activite && !e.reponse && e.ecouleMs >= ATTENTE_REPONSE_MS) return "liberer";
  return "attendre";
}

/** L'étape exacte où la mission s'arrête : celle que l'IA nomme, sinon le site et la page ouverts. */
export function etapeDeLaQuestion(e: { etape?: unknown; site: string; titrePage?: string | null }): string {
  const dite = typeof e.etape === "string" ? e.etape.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  const page = (e.titrePage ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const lieu = page ? `${e.site}, page « ${page} »` : e.site;
  return dite ? `${dite} (${lieu})` : lieu;
}

/** Ce que l'opticien lit pendant que la mission attend sa réponse. */
export function textesQuestion(q: Question, titreMission: string) {
  return {
    raison: `Miya attend votre réponse pour continuer.\nQuestion : ${q.texte}\nÉtape : ${q.etape}`,
    tacheTitre: `${titreMission} : Miya attend votre réponse`,
    tacheDetail: `${q.texte}\nÉtape : ${q.etape}\nRépondez dans la conversation du dossier : Miya reprend la même demande, là où elle s'est arrêtée. ` +
      "Ce qui est déjà fait est conservé. Les autres dossiers continuent pendant ce temps.",
    note: `J'ai une question pour continuer « ${titreMission} » : ${q.texte}\nÉtape : ${q.etape}\nRépondez ici : je reprends la même demande, là où je me suis arrêtée.`,
  };
}

/** À la reprise : la question posée, rappelée à l'IA avec la réponse de l'opticien si elle est arrivée. */
export function rappelQuestion(q: Question | null | undefined, reponses: readonly string[]): string {
  if (!q?.texte) return "";
  const base = `Avant la pause, tu avais posé cette question à l'opticien (étape : ${q.etape}) : « ${q.texte} »\n`;
  return reponses.length
    ? `${base}Sa réponse : ${reponses.map((r) => `« ${r} »`).join(" ; ")}\nReprends la mission à cette étape avec sa réponse, sans refaire ce qui est déjà fait.\n`
    : `${base}Il a relancé la mission sans réponse écrite : vérifie si l'information est maintenant disponible ; sinon repose la question une seule fois.\n`;
}
