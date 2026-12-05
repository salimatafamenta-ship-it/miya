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
      if (vues > CAPTURES_GARDEES) bloc.content = [{ type: "text", text: "[capture d'écran plus ancienne retirée]" }];
    }
  }
}

// Élagage par lots : la conversation reste identique d'un tour à l'autre (le cache de l'IA la relit à 5 %
// du prix) ; on ne retire les anciennes captures qu'au-delà d'un seuil, puis on garde les 3 dernières.
export const SEUIL_CAPTURES = 12;      // bien en dessous de 20 images par requête (au-delà, limites plus strictes)
export const SEUIL_OCTETS = 3_000_000; // le relais du serveur refuse les envois de plus de ~4,5 Mo

/** Nombre de captures encore envoyées et taille de la conversation. */
export function mesurer(messages: Anthropic.MessageParam[]) {
  let captures = 0;
  for (const msg of messages) {
    if (typeof msg.content === "string") continue;
    for (const bloc of msg.content) {
      if (bloc.type === "tool_result" && Array.isArray(bloc.content) && bloc.content.some((c) => c.type === "image")) captures++;
    }
  }
  return { captures, octets: JSON.stringify(messages).length };
}

/** Retire d'un coup les anciennes captures (et les anciens PDF joints) quand un seuil est dépassé. Renvoie true si retiré. */
export function elaguerParLots(messages: Anthropic.MessageParam[]): boolean {
  const { captures, octets } = mesurer(messages);
  if (captures <= SEUIL_CAPTURES && octets <= SEUIL_OCTETS) return false;
  oublierAnciennesCaptures(messages);
  if (mesurer(messages).octets > SEUIL_OCTETS) {
    // Les PDF déjà lus (sauf le dernier message) : leur contenu a été exploité, on garde la mention
    for (let i = 0; i < messages.length - 1; i++) {
      const c = messages[i].content;
      if (typeof c === "string") continue;
      messages[i].content = c.map((bloc) => bloc.type === "document"
        ? { type: "text" as const, text: `[document « ${(bloc as Anthropic.DocumentBlockParam).title ?? "PDF"} » déjà lu, retiré]` }
        : bloc);
    }
  }
  return true;
}
