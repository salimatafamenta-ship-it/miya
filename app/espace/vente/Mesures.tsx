import { Fragment } from "react";

const MESURES = [["sphere", "Sphère"], ["cylindre", "Cylindre"], ["axe", "Axe"], ["addition", "Addition"]] as const;

/**
 * Une ligne OD et une ligne OG (sphère, cylindre, axe, addition). Les champs s'appellent `${prefixe}od_sphere`…
 * `sphereRequise` : la sphère de chaque œil est exigée (paire commandée avec une correction différente).
 * `valeurs` : valeurs de départ par nom sans le préfixe (« od_sphere »…), pour une paire déjà enregistrée.
 */
export function Mesures({ prefixe, sphereRequise = false, valeurs }: { prefixe: string; sphereRequise?: boolean; valeurs?: Readonly<Record<string, string>> }) {
  return (
    <div className="vente-mesures">
      <span aria-hidden />
      {MESURES.map(([, nom]) => <span key={nom} className="vente-mesures-tete" aria-hidden>{nom}</span>)}
      {(["od", "og"] as const).map((oeil) => (
        <Fragment key={oeil}>
          <span className="vente-mesures-oeil">{oeil.toUpperCase()}</span>
          {MESURES.map(([champ, nom]) => (
            <input key={champ} name={`${prefixe}${oeil}_${champ}`} aria-label={`${oeil.toUpperCase()} ${nom.toLocaleLowerCase("fr")}`}
              required={sphereRequise && champ === "sphere"} inputMode={champ === "axe" ? "numeric" : "decimal"}
              maxLength={champ === "axe" ? 3 : 20} placeholder={champ === "sphere" ? "-2,25" : ""} autoComplete="off"
              defaultValue={valeurs?.[`${oeil}_${champ}`]} />
          ))}
        </Fragment>
      ))}
    </div>
  );
}
