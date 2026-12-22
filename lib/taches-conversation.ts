// La conversation du dossier ne crée plus de rafales de tâches : au plus UNE tâche par réponse de Miya (plusieurs
// étapes = une tâche, la liste dans le détail), sans reprendre ce qui est déjà ouvert sur le dossier. Elle va dans
// « Pour information », sauf si l'opticien a demandé un rappel (lien.rappel). Module pur.
import { titreNormalise } from "./taches-priorite";

const TITRE_MAX = 160;

/** L'opticien demande-t-il explicitement un rappel ou une tâche dans son message ? */
export function rappelDemande(commentaire: string): boolean {
  // Pas de \b devant « à faire » : sans le drapeau u, « à » n'est pas une lettre pour \b
  return /\brappel(?:le|lez|er)?[- ]?(?:moi|nous)\b|\bfai(?:s|tes)[- ](?:moi|nous)[- ]penser\b|\bpense[rz]? à (?:me|nous) (?:le )?(?:rappeler|dire)\b|\b(?:me|nous) (?:le |la |les |l['’]|en )?rappeler\b|\bn['’]oubli(?:e|ez) pas\b|\b(?:ajoute|ajoutez|crée|créez|mets|mettez|note|notez)\b[^.!?\n]{0,30}(?:\btâche\b|\brappel\b|à faire\b|\btodo\b)|\b(?:une|en) tâche\b|\bun rappel\b/i
    .test(commentaire);
}

/** Une tâche issue de la conversation, prête à créer (type « autre », source « agent », dossier de la conversation). */
export type TacheConversation = { titre: string; detail: string; lien: { origine: "conversation"; rappel: boolean } };

const couper = (t: string) => (t.length > TITRE_MAX ? `${t.slice(0, TITRE_MAX - 1).trimEnd()}…` : t);

/**
 * Les tâches proposées par Miya pour une réponse, réunies en une seule : les points vides, en double ou déjà ouverts
 * sur le dossier (« ouvertes » : titres des tâches à faire du dossier) sont retirés. Rend null s'il ne reste rien.
 */
export function tacheDeConversation(proposees: readonly string[], commentaire: string, ouvertes: readonly string[] = []): TacheConversation | null {
  const deja = new Set(ouvertes.map(titreNormalise));
  const points: string[] = [];
  for (const brut of proposees) {
    const p = brut.replace(/\s+/g, " ").trim();
    const cle = titreNormalise(p);
    if (!cle || deja.has(cle)) continue;
    deja.add(cle);
    points.push(p);
  }
  if (!points.length) return null;
  const lien = { origine: "conversation" as const, rappel: rappelDemande(commentaire) };
  if (points.length === 1) return { titre: couper(points[0]), detail: "", lien };
  const autres = points.length - 1;
  return {
    titre: couper(`${points[0]} (et ${autres} autre${autres > 1 ? "s" : ""} point${autres > 1 ? "s" : ""})`),
    detail: `Points notés par Miya dans la conversation :\n${points.map((p) => `- ${p}`).join("\n")}`,
    lien,
  };
}
