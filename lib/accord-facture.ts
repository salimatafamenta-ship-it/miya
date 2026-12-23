// « Moi faut que l'accord corresponde à la facture » (opticienne, 23/12) : la part mutuelle de la facture doit être
// ÉGALE, au centime, au montant accordé par la prise en charge. Mention courte pour la liste « À facturer sur les
// plateformes » et la note du classement : un écart est dit, un montant inconnu est « à vérifier ». Rien n'est corrigé
// ni deviné. Fonctions pures, testées dans tests/accord-facture.test.ts.

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Un montant lu (nombre, ou texte « 120,50 » / « 120.50 € ») ; null s'il est absent, illisible, nul ou négatif. */
export function montantLu(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null;
  const brut = texte(v).replace(/[\s\u00a0\u202f€]/g, "");
  if (!brut) return null;
  const s = brut.includes(",") ? brut.replace(/\./g, "").replace(",", ".") : brut;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 ? n : null;
}

const euros = (n: number) => `${n.toFixed(2).replace(".", ",")} €`;

/** Ce que la ligne dit de l'accord : rien quand la part mutuelle est égale à l'accord, sinon l'écart ou « montant à vérifier ». */
export type MentionAccord = { texte: string; ecart: number | null } | null;

/**
 * La part mutuelle de la facture comparée au montant accordé, au centime. Les deux connus et égaux : null. Les deux
 * connus et différents : « Écart de 12,50 € avec l'accord ». L'un des deux inconnu : « montant à vérifier ».
 */
export function mentionAccord(montantAccorde: number | null, partMutuelle: number | null): MentionAccord {
  if (montantAccorde == null || partMutuelle == null) return { texte: "montant à vérifier", ecart: null };
  const ecart = Math.round((partMutuelle - montantAccorde) * 100) / 100;
  if (Math.abs(ecart) < 0.005) return null;
  return { texte: `Écart de ${euros(Math.abs(ecart))} avec l'accord`, ecart };
}

type PecLue = { statut?: string | null; montant_accorde?: unknown; plateforme?: string | null; organisme?: string | null; created_at?: string | null };

/**
 * Le montant accordé pour le dossier. Plateforme de la facture connue (`meme` dit si une demande est sur cette
 * plateforme, comparaison de noms faite par l'appelant) : la demande accordée la plus récente sur CETTE plateforme,
 * sinon le « Montant accordé » de la fiche du dossier ; jamais l'accord d'une autre plateforme. Plateforme inconnue :
 * la demande accordée la plus récente, sinon le montant de la fiche. null s'il n'est pas connu (« montant à vérifier »).
 */
export function montantAccordeDuDossier(pecs: readonly PecLue[], champs: unknown, meme?: (p: PecLue) => boolean): number | null {
  const accordees = [...pecs].filter((p) => texte(p.statut) === "accordee" && montantLu(p.montant_accorde) != null)
    .sort((a, b) => texte(b.created_at).localeCompare(texte(a.created_at)));
  const p = meme ? accordees.find(meme) : accordees[0];
  return p ? montantLu(p.montant_accorde) : montantLu(objet(champs).montant_accorde);
}

/**
 * La part mutuelle de la facture : sa colonne quand elle est connue (positive, ou notée connue), sinon le montant pris
 * en charge relevé pour le portail (`details.portail.montant`). null sinon.
 */
export function partMutuelleFacture(f: { part_mutuelle?: unknown; details?: unknown }): number | null {
  return montantLu(f.part_mutuelle) ?? montantLu(objet(objet(f.details).portail).montant);
}
