import type { ReactNode } from "react";
import { CHAMPS_VENTE, type IdChamp } from "@/lib/vente-formulaire";

/** Un champ repris d'une habitude du magasin : « reprise » tant que la valeur est la même, « exception » sinon. */
export type MarqueHabitude = "reprise" | "exception" | null | undefined;

/**
 * Habillage commun à tous les champs de Nouvelle vente : libellé, aide et champ, repérés par leur identifiant stable
 * (`data-champ`, registre lib/vente-formulaire.ts). Le champ lui-même (input, select…) est passé en enfant et garde
 * son nom d'envoi. Formes : « champ » (libellé au-dessus), « groupe » (plusieurs contrôles), « case » (case à cocher).
 */
export function ChampVente({ id, forme = "champ", libelle, aide, habitude, className, children }: {
  id: IdChamp;
  forme?: "champ" | "groupe" | "case";
  /** Libellé propre à la situation (ex. « Nouvelle correction » pour un renouvellement adapté). */
  libelle?: string;
  /** Aide propre à la situation ; `null` pour ne pas afficher celle du registre. */
  aide?: ReactNode | null;
  habitude?: MarqueHabitude;
  className?: string;
  children: ReactNode;
}) {
  const def: { libelle: string; aide?: string } = CHAMPS_VENTE[id];
  const titre = libelle ?? def.libelle;
  const texteAide = aide === undefined ? def.aide : aide;
  const marque = habitude && (
    <span className={`chip vente-habitude${habitude === "exception" ? " attention" : ""}`}>
      {habitude === "exception" ? "Exception pour cette vente" : "Habitude du magasin"}
    </span>
  );
  const classes = (base: string) => [base, className].filter(Boolean).join(" ");
  if (forme === "groupe") {
    return (
      <fieldset className={classes("vente-champ vente-groupe")} data-champ={id}>
        <legend className="vente-libelle">{titre}{marque}</legend>
        {texteAide && <p className="vente-aide">{texteAide}</p>}
        {children}
      </fieldset>
    );
  }
  if (forme === "case") {
    return (
      <label className={classes("vente-case vente-champ")} data-champ={id}>
        {children}
        <span><strong>{titre}</strong>{texteAide && <small>{texteAide}</small>}</span>
        {marque}
      </label>
    );
  }
  return (
    <label className={classes("vente-champ")} data-champ={id}>
      <span className="vente-libelle">{titre}{marque}</span>
      {children}
      {texteAide && <small className="vente-aide">{texteAide}</small>}
    </label>
  );
}
