"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";

export { cleSiteNormalisee, dedoublonnerSites, type AccesOption } from "@/lib/sites";
import { dedoublonnerSites, type AccesOption } from "@/lib/sites";

/** Sélecteur de logiciel ou site avec recherche instantanée et liste nettoyée des doublons. */
export function SelecteurSite({
  acces,
  name = "acces_id",
  value,
  defaultValue = "",
  onChange,
  required = false,
  placeholderVide = "Multi-logiciels / aucun site imposé",
  libelle = "Logiciel ou site utilisé",
}: {
  acces: AccesOption[];
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (id: string) => void;
  required?: boolean;
  placeholderVide?: string;
  libelle?: string;
}) {
  const [interne, setInterne] = useState(defaultValue);
  const [recherche, setRecherche] = useState("");
  const [afficherDoublons, setAfficherDoublons] = useState(false);

  const actif = value !== undefined ? value : interne;
  const propres = useMemo(() => dedoublonnerSites(acces, actif), [acces, actif]);
  const nbDoublons = Math.max(0, acces.length - propres.length);
  const base = afficherDoublons ? acces : propres;
  const filtres = useMemo(() => {
    const q = recherche.trim().toLocaleLowerCase("fr");
    if (!q) return base;
    return base.filter((a) =>
      a.nom.toLocaleLowerCase("fr").includes(q)
      || (a.url ?? "").toLocaleLowerCase("fr").includes(q),
    );
  }, [base, recherche]);

  const choisir = (id: string) => {
    if (value === undefined) setInterne(id);
    onChange?.(id);
  };

  return (
    <div className="selecteur-site stack">
      <span className="selecteur-site-label">{libelle}</span>
      {acces.length > 10 && (
        <label className="champ-recherche champ-recherche-compact">
          <Search size={16} aria-hidden />
          <input
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Filtrer (ex. MyEasy, Cosium, Almerys…)"
            aria-label={`Filtrer la liste : ${libelle}`}
          />
        </label>
      )}
      <select
        name={name}
        value={actif}
        required={required}
        onChange={(e) => choisir(e.target.value)}
        aria-label={libelle}
      >
        <option value="">{placeholderVide}</option>
        {filtres.map((a) => (
          <option key={a.id} value={a.id}>
            {a.nom}
          </option>
        ))}
      </select>
      {nbDoublons > 0 && (
        <button
          type="button"
          className="btn-lien-discret"
          onClick={() => setAfficherDoublons((v) => !v)}
        >
          {afficherDoublons
            ? "Masquer les doublons d’import Chrome"
            : `${nbDoublons} doublon${nbDoublons > 1 ? "s" : ""} masqué${nbDoublons > 1 ? "s" : ""} automatiquement (voir tout)`}
        </button>
      )}
    </div>
  );
}
