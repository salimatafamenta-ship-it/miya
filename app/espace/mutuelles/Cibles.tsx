import { CATEGORIES_REGLE, type CategorieRegle } from "@/lib/mutuelles";

type Entree = { id: string; nom: string };

/** Cases à cocher : une règle écrite une fois, appliquée à plusieurs mutuelles / plateformes. Rien coché = toutes. */
export function ChoixCibles({ mutuelles, plateformes, mutuellesCochees = [], plateformesCochees = [] }: {
  mutuelles: Entree[]; plateformes: Entree[]; mutuellesCochees?: string[]; plateformesCochees?: string[];
}) {
  return (
    <div className="mutuelles-cibles">
      <fieldset>
        <legend>Plateformes concernées</legend>
        <div className="mutuelles-cases">
          {plateformes.map((p) => (
            <label key={p.id} className="choix"><input type="checkbox" name="plateformes" value={p.id} defaultChecked={plateformesCochees.includes(p.id)} />{p.nom}</label>
          ))}
          {!plateformes.length && <span className="muted">Aucune plateforme.</span>}
        </div>
      </fieldset>
      <fieldset>
        <legend>Mutuelles concernées</legend>
        <div className="mutuelles-cases">
          {mutuelles.map((m) => (
            <label key={m.id} className="choix"><input type="checkbox" name="mutuelles" value={m.id} defaultChecked={mutuellesCochees.includes(m.id)} />{m.nom}</label>
          ))}
          {!mutuelles.length && <span className="muted">Aucune mutuelle.</span>}
        </div>
      </fieldset>
      <p className="muted">Rien de coché : la règle vaut pour toutes les mutuelles.</p>
    </div>
  );
}

/** sansNavigation : le type « Sur le site » (navigation) est réservé aux règles communes de la créatrice. */
export function ChampsRegle({ titre = "", texte = "", categorie = "general", sansNavigation = false }: { titre?: string; texte?: string; categorie?: CategorieRegle; sansNavigation?: boolean }) {
  return (
    <>
      <div className="row">
        <label>Titre<input name="titre" defaultValue={titre} required maxLength={160} placeholder="ex. Ordonnance de moins de 3 ans" /></label>
        <label>Type<select name="categorie" defaultValue={sansNavigation && categorie === "navigation" ? "general" : categorie}>
          {Object.entries(CATEGORIES_REGLE).filter(([v]) => !sansNavigation || v !== "navigation").map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      </div>
      <label>Règle<textarea name="texte" rows={3} defaultValue={texte} maxLength={4000} placeholder="Ce que Miya doit faire ou vérifier, en une ou deux phrases." /></label>
    </>
  );
}

export function nomsDe(ids: string[], noms: Map<string, string>) {
  const l = ids.map((i) => noms.get(i)).filter(Boolean);
  return l.length ? l.join(", ") : "Toutes les mutuelles";
}
