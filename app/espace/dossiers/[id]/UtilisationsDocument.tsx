import "./documents-utilisations.css";
import { lignesUtilisations } from "@/lib/utilisations-document";

/**
 * Sous chaque document : ce que Miya en a fait (joint, envoyé, lu, déposé dans le logiciel), la plus récente d'abord,
 * trois lignes au plus. Rien d'inscrit (ou base pas encore à jour) : rien n'est affiché.
 */
export function UtilisationsDocument({ utilisations }: { utilisations?: unknown }) {
  const { lignes, autres } = lignesUtilisations(utilisations);
  if (!lignes.length) return null;
  return <ul className="doc-utilisations" aria-label="Ce que Miya a fait de ce document">
    {lignes.map((l, i) => <li key={i}>{l}</li>)}
    {autres > 0 && <li>et {autres} {autres > 1 ? "autres" : "autre"}</li>}
  </ul>;
}
