// Élagage de la conversation du robot (captures d'écran, PDF). Module pur, testé dans tests/ia.test.ts.
import type Anthropic from "@anthropic-ai/sdk";

export const CAPTURES_GARDEES = 3;

/**
 * N'envoie à l'IA que les dernières captures d'écran : les plus anciennes sont remplacées par une
 * mention (le texte de la conversation reste). Sans ça, chaque envoi grossit jusqu'à dépasser la limite
 * de taille du serveur et le robot reste bloqué ; c'est aussi bien moins coûteux.
 */
export function oublierAnciennesCaptures(messages: Anthropic.MessageParam[]) {
  let vues = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const contenu = messages[i].content;
    if (typeof contenu === "string") continue;
    for (const bloc of contenu) {
      if (bloc.type !== "tool_result" || !Array.isArray(bloc.content)) continue;
      if (!bloc.content.some((c) => c.type === "image")) continue;
      vues++;
      if (vues > CAPTURES_GARDEES) bloc.content = bloc.content.map((c) => c.type === "image"
        ? { type: "text", text: "[capture d'écran plus ancienne retirée]" } : c);
    }
  }
}

// Élagage par lots : la conversation reste identique d'un tour à l'autre (le cache de l'IA la relit à 5 %
// du prix) ; on ne retire les anciennes captures qu'au-delà d'un seuil, puis on garde les 3 dernières.
export const SEUIL_CAPTURES = 12;      // bien en dessous de 20 images par requête (au-delà, limites plus strictes)
export const SEUIL_OCTETS = 3_000_000; // le relais du serveur refuse les envois de plus de ~4,5 Mo

// Phase 3 : lectures de page (texte) volumineuses. Au-delà du seuil, seules les 2 dernières restent entières.
export const LECTURE_LONGUE = 2_000;        // caractères : en dessous, un résultat d'outil n'est jamais retiré
export const LECTURES_GARDEES = 2;
export const SEUIL_LECTURES = 150_000;      // caractères cumulés des lectures longues (~40 000 tokens)
const estLectureLongue = (bloc: { type: string; content?: unknown }) =>
  bloc.type === "tool_result" && typeof bloc.content === "string" && bloc.content.length > LECTURE_LONGUE;

/** Nombre de captures encore envoyées, volume des lectures de page longues et taille de la conversation. */
export function mesurer(messages: Anthropic.MessageParam[]) {
  let captures = 0, lectures = 0;
  for (const msg of messages) {
    if (typeof msg.content === "string") continue;
    for (const bloc of msg.content) {
      if (bloc.type === "tool_result" && Array.isArray(bloc.content) && bloc.content.some((c) => c.type === "image")) captures++;
      if (estLectureLongue(bloc)) lectures += (bloc as { content: string }).content.length;
    }
  }
  return { captures, lectures, octets: JSON.stringify(messages).length };
}

/** Remplace les anciennes lectures de page longues par une mention (les 2 dernières restent entières). */
export function oublierAnciennesLectures(messages: Anthropic.MessageParam[]) {
  let vues = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const contenu = messages[i].content;
    if (typeof contenu === "string") continue;
    for (const bloc of contenu) {
      if (!estLectureLongue(bloc)) continue;
      vues++;
      if (vues > LECTURES_GARDEES) (bloc as { content: string }).content = "[ancienne lecture de la page retirée]";
    }
  }
}

/** Retire d'un coup les anciennes captures (et les anciens PDF joints) quand un seuil est dépassé. Renvoie true si retiré. */
export function elaguerParLots(messages: Anthropic.MessageParam[], seuilCaptures = SEUIL_CAPTURES): boolean {
  const { captures, lectures, octets } = mesurer(messages);
  if (captures <= SEUIL_CAPTURES && lectures <= SEUIL_LECTURES && octets <= SEUIL_OCTETS) {
    if (captures <= seuilCaptures) return false;
    oublierAnciennesCaptures(messages);
    return true;
  }
  // Un seul retrait groupé (le cache est réécrit une fois) : captures ET lectures anciennes
  oublierAnciennesCaptures(messages);
  oublierAnciennesLectures(messages);
  if (mesurer(messages).octets > SEUIL_OCTETS) {
    // Les PDF déjà lus (sauf le dernier message) : leur contenu a été exploité, on garde la mention ; de même pour une
    // image d'un document de la mission lue par son nom (lire_document, jointe hors des résultats d'outil)
    for (let i = 0; i < messages.length - 1; i++) {
      const c = messages[i].content;
      if (typeof c === "string") continue;
      messages[i].content = c.map((bloc) => bloc.type === "document"
        ? { type: "text" as const, text: `[document « ${(bloc as Anthropic.DocumentBlockParam).title ?? "PDF"} » déjà lu, retiré]` }
        : bloc.type === "image" ? { type: "text" as const, text: "[image d'un document déjà lue, retirée]" }
        : bloc);
    }
  }
  return true;
}
