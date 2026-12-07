"use client";

import Link from "next/link";
import { Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { planifierSavoirFaire } from "../../actions";

const JOURS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

export type TacheAutomatisable = {
  id: string;
  titre: string;
  site: string | null;
  declencheur: string | null;
  publie: boolean | null;
};

/** Formulaire simple et direct pour automatiser une tâche existante sans cul-de-sac. */
export function FormulaireAutomatisation({ taches }: { taches: TacheAutomatisable[] }) {
  const [recherche, setRecherche] = useState("");
  const [tacheId, setTacheId] = useState(taches[0]?.id ?? "");
  const [frequence, setFrequence] = useState<"quotidien" | "hebdomadaire" | "mensuel">("quotidien");

  const filtrees = useMemo(() => {
    const q = recherche.trim().toLocaleLowerCase("fr");
    if (!q) return taches;
    return taches.filter((t) =>
      t.titre.toLocaleLowerCase("fr").includes(q)
      || (t.site ?? "").toLocaleLowerCase("fr").includes(q),
    );
  }, [taches, recherche]);

  const selection = taches.find((t) => t.id === tacheId);

  if (!taches.length) {
    return (
      <section className="carte stack">
        <h2>Aucune tâche disponible pour le moment</h2>
        <p className="muted">Créez d’abord une action ou un parcours, puis revenez l’automatiser ici en 2 clics.</p>
        <div>
          <Link href="/espace/admin/taches?action=creer" className="btn primaire">
            <Plus size={18} aria-hidden /> Apprendre une tâche à Miya
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="carte stack">
      <h2>Nouvelle automatisation en 2 étapes</h2>
      <p className="muted">Choisissez directement la tâche que Miya doit exécuter, puis à quel rythme. Vous pouvez aussi créer une nouvelle tâche si elle n’existe pas encore.</p>

      <FormulaireActionProtegee action={planifierSavoirFaire} libelle="Activer cette automatisation" attente="Enregistrement…">
        <div className="stack">
          <strong>1. Quelle tâche ou quel parcours automatiser ?</strong>
          {taches.length > 6 && (
            <label className="champ-recherche champ-recherche-compact">
              <Search size={16} aria-hidden />
              <input
                type="search"
                value={recherche}
                onChange={(e) => setRecherche(e.target.value)}
                placeholder="Rechercher une tâche ou un logiciel…"
                aria-label="Filtrer les tâches à automatiser"
              />
            </label>
          )}
          <label>
            Tâche à lancer automatiquement
            <select
              name="savoir_faire_id"
              required
              value={tacheId}
              onChange={(e) => setTacheId(e.target.value)}
            >
              {filtrees.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.titre}
                  {t.site ? ` · ${t.site}` : ""}
                  {t.publie ? " (Active)" : " (En préparation)"}
                </option>
              ))}
            </select>
          </label>
          {selection && !selection.publie && (
            <p className="muted">
              Note : cette tâche est encore <strong>en préparation</strong>. Pensez à la tester et la valider dans sa fiche avant de compter dessus en production.
            </p>
          )}
        </div>

        <div className="stack">
          <strong>2. Quand Miya doit-elle la lancer ? (heure de Paris)</strong>
          <div className="champs-2">
            <label>
              Fréquence
              <select
                name="frequence"
                value={frequence}
                onChange={(e) => setFrequence(e.target.value as "quotidien" | "hebdomadaire" | "mensuel")}
              >
                <option value="quotidien">Tous les jours</option>
                <option value="hebdomadaire">Chaque semaine</option>
                <option value="mensuel">Chaque mois</option>
              </select>
            </label>

            {frequence === "hebdomadaire" && (
              <label>
                Jour de la semaine
                <select name="jour_semaine" defaultValue="1">
                  {JOURS.map((j, i) => <option key={j} value={i + 1}>Le {j}</option>)}
                </select>
              </label>
            )}

            {frequence === "mensuel" && (
              <label>
                Jour du mois
                <select name="jour_mois" defaultValue="1">
                  {Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>Le {i + 1} du mois</option>)}
                </select>
              </label>
            )}

            <label>
              Heure de lancement
              <select name="heure" defaultValue="9">
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>à {String(h).padStart(2, "0")} h 00</option>)}
              </select>
            </label>
          </div>
        </div>
      </FormulaireActionProtegee>

      <div className="actions-ligne">
        <Link href="/espace/admin/taches?action=creer" className="btn fantome petit">
          <Plus size={16} aria-hidden /> Créer une nouvelle tâche à automatiser
        </Link>
      </div>
    </section>
  );
}
