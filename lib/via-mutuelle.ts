// « Par quelle plateforme passe cette mutuelle ? » (réponse `via` de sa fiche dans « La norme »), lue de la même façon
// partout : La norme, l'inscription, la règle « Qui facture sur le portail » des missions (regleFacturationPortail)
// et le classement « À facturer sur les plateformes ».
// Quand la réponse `via` n'a jamais été écrite, les plateformes reliées à la mutuelle dans le catalogue (table
// mutuelle_plateformes) la remplacent, comme La norme et l'inscription le faisaient déjà. Effacée par l'ancien
// enregistrement des « Habitudes de base » (confirmée sans réponse) : rien ne la remplace avant validation. Aucun nom d'organisme ici. Fonctions pures, testées dans tests/via-mutuelle.test.ts.
import { PROPRE_PORTAIL, SELON_CARTE, SEP } from "./norme";

const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Un lien du catalogue entre une mutuelle et une plateforme (table mutuelle_plateformes). */
export type LienMutuellePlateforme = { mutuelle_id: string | null; plateforme_id: string | null };

/**
 * La réponse `via` telle que les plateformes reliées à la mutuelle la donnent (« Plateforme A ; Plateforme B »), dans
 * l'ordre des liens, sans doublon ; "" si aucun lien n'a de plateforme connue.
 */
export function viaDesLiens(mutuelleId: string, liens: readonly LienMutuellePlateforme[], nomPlateforme: ReadonlyMap<string, string>): string {
  const noms = liens.filter((l) => l.mutuelle_id === mutuelleId && l.plateforme_id)
    .map((l) => texte(nomPlateforme.get(l.plateforme_id as string)))
    .filter((n, i, t) => n && t.indexOf(n) === i);
  return noms.join(SEP);
}

/**
 * La réponse `via` de la fiche, ou à défaut celle des liens du catalogue (viaDesLiens), seulement si `via` n'a jamais
 * été répondue. Une réponse confirmée puis effacée par l'ancien enregistrement (`via` dans `confirmes`, sans valeur) ne
 * se remplace pas par les liens : ils perdent « Son propre portail » et « Ça dépend de la carte » (poserReponse ne les
 * garde pas), et une seule plateforme reliée donnerait à tort sa règle « l'opticien facture lui-même ». La norme la
 * montre « Réponse perdue », proposée d'après le catalogue, à valider par la créatrice ; rien n'en est tiré avant.
 */
export function viaDeLaMutuelle(reponses: Record<string, unknown>, mutuelleId: string, liens: readonly LienMutuellePlateforme[], nomPlateforme: ReadonlyMap<string, string>,
  confirmes?: readonly string[] | null): string {
  const v = reponses.via;
  const brut = Array.isArray(v) ? v.map(String).map((x) => x.trim()).filter(Boolean).join(SEP) : texte(v);
  if (brut) return brut;
  return Array.isArray(confirmes) && confirmes.includes("via") ? "" : viaDesLiens(mutuelleId, liens, nomPlateforme);
}

/** La réponse `via` découpée : les plateformes nommées, « Son propre portail », « Ça dépend de la carte ». */
export function plateformesVia(reponses: Record<string, unknown>): { plateformes: string[]; propre: boolean; selon: boolean } {
  const v = reponses.via;
  const items = (Array.isArray(v) ? v.map(String) : texte(v).split(/\s*;\s*/)).map((x) => x.trim()).filter(Boolean);
  const est = (x: string, y: string) => sansAccent(x) === sansAccent(y);
  return {
    plateformes: items.filter((x) => !est(x, PROPRE_PORTAIL) && !est(x, SELON_CARTE)),
    propre: items.some((x) => est(x, PROPRE_PORTAIL)), selon: items.some((x) => est(x, SELON_CARTE)),
  };
}

/**
 * La seule plateforme par laquelle passe la mutuelle, sinon null : aucune, plusieurs, son propre portail ou « ça
 * dépend de la carte » (Miya ne choisit pas à la place du dossier).
 */
export function plateformeUniqueVia(reponses: Record<string, unknown>): string | null {
  const via = plateformesVia(reponses);
  return !via.selon && !via.propre && via.plateformes.length === 1 ? via.plateformes[0] : null;
}
