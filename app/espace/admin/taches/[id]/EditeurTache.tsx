"use client";

import { ArrowDown, ArrowUp, ListTree, Plus, SlidersHorizontal, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { DECLENCHEURS, procedureDepuisEtapes, sitesComplementairesDe, type Etape, type MiniTache } from "@/lib/taches-miya";
import { CONDITIONS_VENTE } from "@/lib/vente";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { dedoublonnerSites, SelecteurSite, type AccesOption } from "@/components/SelecteurSite";
import { creerBriqueProcessus, enregistrerTacheMiya, type TacheMiyaSaisie } from "../../../actions";
import { AlignerParcours, QuestionsParcours, type ActionDispo, type DonneesChaine } from "./EtapesParcours";

function Repli({ actif, titre, children }: { actif: boolean; titre: string; children: React.ReactNode }) {
  return actif ? <details className="depliable"><summary>{titre}</summary><div className="depliable-corps stack">{children}</div></details> : <>{children}</>;
}

/** Écrire une tâche détail par détail : une étape = une action à l'écran, avec ses points d'attention. */
export function EditeurTache({ id, acces, minis, initial, tempsEtapes = "regles", replie = false, pied, chaine }: {
  id: string; acces: AccesOption[]; minis: ActionDispo[]; initial: TacheMiyaSaisie; tempsEtapes?: string; replie?: boolean;
  /** Parcours : ce qui s’affiche à côté de « Enregistrer » au temps 3 (le « Tout est bon »). */
  pied?: React.ReactNode;
  /** Parcours : de quoi montrer au temps 2 la chaîne complète que reçoit le robot (lecture seule). */
  chaine?: DonneesChaine;
}) {
  const parId = new Map(minis.map((m) => [m.id, m]));
  const [t, setT] = useState<TacheMiyaSaisie>(initial.etapes.length ? initial : { ...initial, etapes: [{ texte: "" }] });
  const [message, setMessage] = useState("");
  const [optionsOuvertes, setOptionsOuvertes] = useState<Record<number, boolean>>({});
  const [enCours, demarrer] = useTransition();
  const estParcours = initial.declencheur !== "etape";

  const maj = (p: Partial<TacheMiyaSaisie>) => { setT((x) => ({ ...x, ...p })); setMessage(""); };
  const majEtape = (i: number, p: Partial<Etape>) => maj({ etapes: t.etapes.map((e, k) => (k === i ? { ...e, ...p } : e)) });
  const sitesUniques = dedoublonnerSites(acces, t.acces_id ?? "");
  const autresSitesChoisis = sitesComplementairesDe(t.etapes, t.acces_id);
  const basculerAutreSite = (siteId: string) => {
    const presents = new Set(t.etapes[0]?.autres_acces_ids ?? []);
    if (presents.has(siteId)) presents.delete(siteId);
    else presents.add(siteId);
    const liste = [...presents].filter((x) => x !== t.acces_id);
    const etapes = t.etapes.length
      ? t.etapes.map((e, k) => (k === 0 ? { ...e, autres_acces_ids: liste.length ? liste : undefined } : e))
      : [{ texte: "", autres_acces_ids: liste.length ? liste : undefined }];
    maj({ etapes });
  };
  const deplacer = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= t.etapes.length) return;
    const l = [...t.etapes];
    [l[i], l[j]] = [l[j], l[i]];
    maj({ etapes: l });
  };
  const enregistrer = () => demarrer(async () => setMessage((await enregistrerTacheMiya(id, t)).message));

  return (
    <div className="grille-editeur editeur-tache">
      <section className="card stack editeur-formulaire">
        <div className="stack" id="general" data-temps="nom">
        <h2>Son nom et à quoi elle sert</h2>
        <label>Son nom<input value={t.titre} onChange={(e) => maj({ titre: e.target.value })} /></label>
        <SelecteurSite
          acces={acces}
          name="acces_id_editeur"
          value={t.acces_id ?? ""}
          onChange={(v) => maj({ acces_id: v || null })}
          libelle={initial.declencheur === "etape" ? "Son logiciel ou site d’origine" : "Logiciel ou site principal"}
          placeholderVide="Multi-logiciels / aucun site imposé"
        />
        {sitesUniques.length > 1 && initial.declencheur !== "etape" && (
          <div className="stack">
            <span className="muted">Autres logiciels ou portails utilisés dans ce parcours (facultatif — Miya peut aussi basculer intuitivement) :</span>
            <div className="filtres">
              {sitesUniques.filter((s) => s.id !== t.acces_id).map((s) => {
                const actif = autresSitesChoisis.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    className={`filtre${actif ? " actif" : ""}`}
                    aria-pressed={actif}
                    onClick={() => basculerAutreSite(s.id)}
                  >
                    {actif ? "✓ " : "+ "}{s.nom}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {initial.declencheur !== "etape" && <label>Quand Miya doit-elle le faire ?
          <select value={t.declencheur} onChange={(e) => maj({ declencheur: e.target.value })}>
            {DECLENCHEURS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select>
        </label>}
        <label>À quoi ça sert ? (en une phrase simple)
          <textarea rows={3} value={t.description} onChange={(e) => maj({ description: e.target.value })}
            placeholder="Ce que fait la tâche et ce qu'il faut avoir avant (ex. carte mutuelle scannée, devis signé)." />
        </label>

        </div>
        {estParcours && (
          <div className="stack" data-temps="aligner">
            <h2>J’aligne ses actions{chaine ? "" : ` · ${t.etapes.filter((e) => e.brique).length}`}</h2>
            <AlignerParcours id={id} etapes={t.etapes} maj={(etapes) => maj({ etapes })} actions={minis} chaine={chaine}
              modifie={JSON.stringify(t.etapes) !== JSON.stringify(initial.etapes.length ? initial.etapes : [{ texte: "" }])} />
          </div>
        )}
        {estParcours && (
          <div className="stack" data-temps="regles">
            <h2>Miya me questionne</h2>
            <QuestionsParcours etapes={t.etapes} maj={(etapes) => maj({ etapes })} actions={minis} />
          </div>
        )}
        {!estParcours && <div className="stack" id="etapes" data-temps={tempsEtapes}>
        <Repli actif={replie} titre={`Écrire ou corriger ses étapes à la main · ${t.etapes.filter((e) => e.texte.trim() || e.brique).length}`}>
        {!replie && <h2>Ses étapes, dans l’ordre · {t.etapes.filter((e) => e.texte.trim() || e.brique).length}</h2>}
        {t.declencheur === "etape"
          ? <p className="muted">Ce sont les clics de cette version. Rien à écrire si vous préférez montrer : Miya les note en vous regardant.</p>
          : !!minis.length && <p className="muted">Écrivez chaque geste simplement, ou réutilisez une action déjà apprise (même sur un autre site).</p>}
        {t.declencheur !== "etape" && <details className="depliable">
          <summary>+ Créer une nouvelle action réutilisable</summary>
          <div className="depliable-corps">
            <FormulaireActionProtegee action={creerBriqueProcessus} libelle="Créer l’action réutilisable" attente="Création…">
              <input type="hidden" name="type" value="mini" />
              <label>Nom<input name="titre" required maxLength={120} /></label>
              <SelecteurSite
                acces={acces}
                name="acces_id"
                libelle="Logiciel ou site (facultatif)"
                placeholderVide="Utilisable sur plusieurs logiciels"
              />
              <label>Étapes déjà connues<textarea name="instructions" rows={2} /></label>
            </FormulaireActionProtegee>
          </div>
        </details>}
        <ol className="tache-etapes">
          {t.etapes.map((e, i) => {
            const aOption = Boolean(e.attention?.trim()) || (e.mode && e.mode !== "obligatoire") || Boolean(e.condition) || Boolean(e.acces_id);
            const afficherOptions = aOption || Boolean(optionsOuvertes[i]);
            return (
            <li key={i} className={`tache-etape${e.brique ? " tache-etape-brique" : ""}`}>
              <div className="tache-etape-tete"><span className="tache-numero">{i + 1}</span><strong>{e.brique ? "Action réutilisable" : "Étape"}</strong>{e.brique && <ListTree size={20} strokeWidth={1.75} aria-hidden />}</div>
              {!!minis.length && (
                <select value={e.brique ?? ""} aria-label={`Action réutilisable de l'étape ${i + 1}`}
                  onChange={(ev) => {
                    const m = parId.get(ev.target.value);
                    majEtape(i, m ? { brique: m.id, texte: m.titre } : { brique: undefined, texte: "" });
                  }}>
                  <option value="">Étape écrite librement</option>
                  {minis.map((m) => <option key={m.id} value={m.id}>Réutiliser l’action : {m.titre}</option>)}
                </select>
              )}
              {e.brique
                ? <p className="muted pre">{parId.get(e.brique)?.etapes.map((x, k) => `${k + 1}. ${x.texte}`).join("\n") || "Action réutilisable introuvable."}</p>
                : <textarea rows={2} value={e.texte} onChange={(ev) => majEtape(i, { texte: ev.target.value })}
                    placeholder="Écrivez simplement un geste : « Cliquer sur Clients », « Taper le nom du client », « Cliquer sur Rechercher »…"
                    aria-label={`Étape ${i + 1}`} />}
              {afficherOptions && (
                <div className="stack etape-options-avancees">
                  <SelecteurSite
                    acces={acces}
                    name={`etape_acces_${i}`}
                    value={e.acces_id ?? ""}
                    onChange={(v) => majEtape(i, { acces_id: v || undefined })}
                    libelle="Logiciel ou portail pour cette étape (facultatif)"
                    placeholderVide="Même site que le parcours"
                  />
                  <label>Piège à éviter ou consigne particulière (facultatif)
                    <input value={e.attention ?? ""} onChange={(ev) => majEtape(i, { attention: ev.target.value })}
                      placeholder="Ex. Si plusieurs clients portent le même nom, s’arrêter et demander"
                      aria-label={`Piège à éviter de l'étape ${i + 1}`} />
                  </label>
                  <div className="champs-2">
                    <label>Condition d’exécution<select value={e.mode ?? "obligatoire"} onChange={(v) => majEtape(i, { mode: v.target.value as Etape["mode"], condition: undefined })}>
                      <option value="obligatoire">Toujours faire cette étape</option><option value="facultative">Optionnelle</option>
                      <option value="si">Seulement si une condition est vraie</option><option value="sinon">Sinon (cas alternatif)</option>
                      <option value="attente">S’arrêter et attendre l’opticien</option>
                    </select></label>
                    {(e.mode === "si" || e.mode === "sinon") && <label>Quelle condition ?<select value={e.condition ?? ""}
                      onChange={(v) => majEtape(i, { condition: v.target.value as Etape["condition"] })}>
                      <option value="">Choisir…</option>
                      {Object.entries(CONDITIONS_VENTE).map(([id, libelle]) => <option key={id} value={id}>{libelle}</option>)}
                    </select></label>}
                  </div>
                </div>
              )}
              <div className="tache-etape-actions">
                <button type="button" className="btn fantome tache-action-icone" disabled={i === 0} onClick={() => deplacer(i, -1)} aria-label={`Monter l'étape ${i + 1}`} title="Monter"><ArrowUp size={20} strokeWidth={1.75} aria-hidden /></button>
                <button type="button" className="btn fantome tache-action-icone" disabled={i === t.etapes.length - 1} onClick={() => deplacer(i, 1)} aria-label={`Descendre l'étape ${i + 1}`} title="Descendre"><ArrowDown size={20} strokeWidth={1.75} aria-hidden /></button>
                <button type="button" className="btn fantome" onClick={() => setOptionsOuvertes((o) => ({ ...o, [i]: !afficherOptions }))}>
                  <SlidersHorizontal size={16} aria-hidden />{afficherOptions ? "Masquer les options" : "+ Précision ou condition"}
                </button>
                <button type="button" className="btn fantome" onClick={() => maj({ etapes: [...t.etapes.slice(0, i + 1), { texte: "" }, ...t.etapes.slice(i + 1)] })}><Plus size={20} strokeWidth={1.75} aria-hidden />Insérer après</button>
                <button type="button" className="btn fantome danger-texte tache-action-icone" onClick={() => maj({ etapes: t.etapes.filter((_, k) => k !== i) })} aria-label={`Supprimer l'étape ${i + 1}`} title="Supprimer"><Trash2 size={20} strokeWidth={1.75} aria-hidden /></button>
              </div>
            </li>
            );
          })}
        </ol>
        <button type="button" className="btn secondaire" onClick={() => maj({ etapes: [...t.etapes, { texte: "" }] })}><Plus size={20} strokeWidth={1.75} aria-hidden />Ajouter une étape</button>
        </Repli>
        </div>}
        <div className="row editeur-enregistrer">
          <button type="button" className="btn primaire" onClick={enregistrer} disabled={enCours} aria-busy={enCours || undefined}>{enCours ? "Enregistrement…" : "Enregistrer"}</button>
          {message && <span className="muted" role="status">{message}</span>}
          {pied && <span className="editeur-pied" data-temps="regles">{pied}</span>}
        </div>
      </section>

      <section className="card stack apercu-robot" data-temps={estParcours ? "lu" : tempsEtapes}>
        <h2>Résumé lu par Miya</h2>
        <pre className="pre procedure tache-procedure">{procedureDepuisEtapes(t.etapes, parId) || "Écrivez les étapes pour afficher la procédure."}</pre>
        <p className="muted">Pensez à enregistrer avant de tester.</p>
      </section>
    </div>
  );
}
