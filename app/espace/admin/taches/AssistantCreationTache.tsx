"use client";

import { CheckCircle2, FileText, Layers, MonitorPlay, Sparkles } from "lucide-react";
import { useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { SelecteurSite, type AccesOption } from "@/components/SelecteurSite";
import { DECLENCHEURS } from "@/lib/taches-miya";
import { creerTacheMiya, ecrireSavoirFaire, lancerApprentissage } from "../../actions";

type ModeCreation = "editeur" | "texte" | "montrer";
type TypeTache = "action" | "parcours";

/** Assistant unique en 3 étapes : plus besoin de deviner quelle porte d’entrée choisir. */
export function AssistantCreationTache({
  acces,
  modeInitial = "editeur",
  typeInitial = "action",
  titreInitial = "",
  accesInitial = "",
}: {
  acces: AccesOption[];
  modeInitial?: ModeCreation;
  typeInitial?: TypeTache;
  /** Pré-remplissage quand on arrive depuis « Former Miya » (pièce manquante du puzzle). */
  titreInitial?: string;
  accesInitial?: string;
}) {
  const [typeTache, setTypeTache] = useState<TypeTache>(typeInitial);
  const [mode, setMode] = useState<ModeCreation>(modeInitial);
  const [titre, setTitre] = useState(titreInitial);
  const [accesId, setAccesId] = useState(acces.some((a) => a.id === accesInitial) ? accesInitial : "");
  const [declencheur, setDeclencheur] = useState(typeInitial === "action" ? "etape" : "manuel");

  const choisirType = (t: TypeTache) => {
    setTypeTache(t);
    setDeclencheur(t === "action" ? "etape" : "manuel");
  };

  return (
    <div className="assistant-creation stack">
      <div className="etape-assistant stack">
        <div className="etape-assistant-tete">
          <span className="tache-numero">1</span>
          <div>
            <strong>Que voulez-vous apprendre à Miya ?</strong>
            <p className="muted">Choisissez si c’est un geste précis réutilisable (ex. rechercher un client) ou un parcours complet sur plusieurs sites.</p>
          </div>
        </div>
        <div className="assistant-choix-grille">
          <button
            type="button"
            className={`assistant-carte-choix${typeTache === "action" ? " actif" : ""}`}
            onClick={() => choisirType("action")}
            aria-pressed={typeTache === "action"}
          >
            <Sparkles size={18} aria-hidden />
            <strong>Action réutilisable</strong>
            <small>Un geste précis (ex. Rechercher un client, Saisir l’ordonnance), adaptable sur MyEasy, Cosium, Optimum…</small>
          </button>
          <button
            type="button"
            className={`assistant-carte-choix${typeTache === "parcours" ? " actif" : ""}`}
            onClick={() => choisirType("parcours")}
            aria-pressed={typeTache === "parcours"}
          >
            <Layers size={18} aria-hidden />
            <strong>Parcours complet</strong>
            <small>Enchaîne plusieurs actions et plusieurs sites (ex. Logiciel magasin → Mutuelle → Verrier → Facturation).</small>
          </button>
        </div>
      </div>

      <div className="etape-assistant stack">
        <div className="etape-assistant-tete">
          <span className="tache-numero">2</span>
          <div>
            <strong>Comment préférez-vous lui apprendre ?</strong>
            <p className="muted">Dans tous les cas, Miya essaiera seule sans IA payante et s’arrêtera pour que vous la corrigiez si besoin.</p>
          </div>
        </div>
        <div className="assistant-choix-grille trois">
          <button
            type="button"
            className={`assistant-carte-choix${mode === "editeur" ? " actif" : ""}`}
            onClick={() => setMode("editeur")}
            aria-pressed={mode === "editeur"}
          >
            <CheckCircle2 size={18} aria-hidden />
            <strong>Éditeur guidé</strong>
            <small>Écrire étape par étape ou assembler des actions déjà prêtes.</small>
          </button>
          <button
            type="button"
            className={`assistant-carte-choix${mode === "montrer" ? " actif" : ""}`}
            onClick={() => setMode("montrer")}
            aria-pressed={mode === "montrer"}
          >
            <MonitorPlay size={18} aria-hidden />
            <strong>Montrer à l’écran</strong>
            <small>Miya ouvre le site en direct et vous lui montrez où cliquer.</small>
          </button>
          <button
            type="button"
            className={`assistant-carte-choix${mode === "texte" ? " actif" : ""}`}
            onClick={() => setMode("texte")}
            aria-pressed={mode === "texte"}
          >
            <FileText size={18} aria-hidden />
            <strong>Coller un texte libre</strong>
            <small>Écrire ou coller directement les étapes en français simple.</small>
          </button>
        </div>
      </div>

      <div className="etape-assistant stack">
        <div className="etape-assistant-tete">
          <span className="tache-numero">3</span>
          <div>
            <strong>Nom et logiciel principal</strong>
            <p className="muted">Vous pourrez ajouter ensuite d’autres logiciels (Cosium, Optimum, mutuelles…) dans la fiche.</p>
          </div>
        </div>

        {mode === "editeur" && (
          <FormulaireActionProtegee action={creerTacheMiya} libelle="Créer et ouvrir la fiche" attente="Création…">
            <label>
              Nom clair de la tâche
              <input
                name="titre"
                required
                value={titre}
                onChange={(e) => setTitre(e.target.value)}
                placeholder={typeTache === "action" ? "Ex. Rechercher un client dans MyEasy" : "Ex. Vente complète avec prise en charge"}
              />
            </label>
            <SelecteurSite
              acces={acces}
              name="acces_id"
              value={accesId}
              onChange={setAccesId}
              libelle="Logiciel ou site principal (facultatif)"
              placeholderVide="Multi-logiciels / à préciser plus tard"
            />
            {typeTache === "parcours" ? (
              <label>
                Quand Miya doit-elle le lancer ?
                <select name="declencheur" value={declencheur} onChange={(e) => setDeclencheur(e.target.value)}>
                  {DECLENCHEURS.filter((d) => d.id !== "etape").map((d) => (
                    <option key={d.id} value={d.id}>{d.label}</option>
                  ))}
                </select>
              </label>
            ) : (
              <input type="hidden" name="declencheur" value="etape" />
            )}
          </FormulaireActionProtegee>
        )}

        {mode === "montrer" && (
          !acces.length ? (
            <p className="muted">Ajoutez d’abord votre logiciel dans « Sites &amp; accès » pour pouvoir montrer à l’écran.</p>
          ) : (
            <FormulaireActionProtegee action={lancerApprentissage} libelle="Ouvrir le site et montrer à Miya" attente="Ouverture de la démonstration…">
              <label>
                Nom de la tâche à montrer
                <input
                  name="titre"
                  required
                  value={titre}
                  onChange={(e) => setTitre(e.target.value)}
                  placeholder="Ex. Rechercher un client"
                />
              </label>
              <SelecteurSite
                acces={acces}
                name="acces_id"
                value={accesId}
                onChange={setAccesId}
                required
                libelle="Logiciel ou site à ouvrir"
                placeholderVide="Choisir le site à ouvrir…"
              />
            </FormulaireActionProtegee>
          )
        )}

        {mode === "texte" && (
          <FormulaireActionProtegee action={ecrireSavoirFaire} libelle="Enregistrer les étapes" attente="Enregistrement…">
            <label>
              Nom de la tâche
              <input
                name="titre"
                required
                value={titre}
                onChange={(e) => setTitre(e.target.value)}
                placeholder="Ex. Rechercher un client dans MyEasy"
              />
            </label>
            <SelecteurSite
              acces={acces}
              name="acces_id"
              value={accesId}
              onChange={setAccesId}
              libelle="Logiciel ou site principal (facultatif)"
              placeholderVide="Multi-logiciels / aucun site imposé"
            />
            <label>
              Écrivez les étapes simplement (1 ligne = 1 geste)
              <textarea
                name="procedure"
                rows={7}
                required
                placeholder={"1. Cliquer sur Clients dans le menu\n2. Taper le nom du client dans la barre de recherche\n3. Cliquer sur Rechercher\n4. Si plusieurs homonymes apparaissent, s’arrêter et demander"}
              />
            </label>
          </FormulaireActionProtegee>
        )}
      </div>
    </div>
  );
}
