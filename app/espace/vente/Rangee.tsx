import { Children, isValidElement, type ComponentPropsWithoutRef, type ElementType, type ReactNode } from "react";
import { ChampVente } from "./ChampVente";
import { useVenteReglee } from "./contexte-vente";

const idDe = (n: ReactNode): string | null =>
  isValidElement<{ id?: unknown }>(n) && n.type === ChampVente && typeof n.props.id === "string" ? n.props.id : null;

/**
 * L'ordre réglé par la créatrice, appliqué aux champs d'un même conteneur. Un champ réglé emmène avec lui les champs
 * non réglables qui le suivent (la précision du classement suit « Quand classer ») ; tout autre élément (texte, bouton,
 * groupe de champs) garde sa place. Sans ordre réglé, les enfants sont rendus tels quels.
 */
export function ranger(enfants: ReactNode, rangs: Readonly<Record<string, number>> | undefined): ReactNode {
  if (!rangs || !Object.keys(rangs).length) return enfants;
  const liste = Children.toArray(enfants);
  if (!liste.some((n) => { const id = idDe(n); return id !== null && id in rangs; })) return enfants;
  type Unite = { rang: number; elements: ReactNode[] };
  const places: (Unite | ReactNode)[] = [];
  const unites: Unite[] = [];
  let courante: Unite | null = null;
  for (const n of liste) {
    const id = idDe(n);
    if (id !== null && id in rangs) { courante = { rang: rangs[id], elements: [n] }; unites.push(courante); places.push(courante); }
    else if (id !== null && courante) courante.elements.push(n);
    else { courante = null; places.push(n); }
  }
  const triees = [...unites].sort((a, b) => a.rang - b.rang);
  let i = 0;
  return places.flatMap((p) => (unites.includes(p as Unite) ? triees[i++].elements : [p as ReactNode]));
}

/** Un conteneur de champs (« champs-2 », fieldset…) dont les champs suivent l'ordre réglé. */
export function Rangee<T extends ElementType = "div">({ as, children, ...props }: { as?: T; children: ReactNode } & Omit<ComponentPropsWithoutRef<T>, "as" | "children">) {
  const reglee = useVenteReglee();
  const Balise: ElementType = as ?? "div";
  return <Balise {...props}>{ranger(children, reglee?.rangs)}</Balise>;
}
