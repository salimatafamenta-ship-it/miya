"use client";

import { ArrowLeft, ArrowRight, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { Etape, MiniTache } from "@/lib/taches-miya";
import { CONDITIONS_VENTE } from "@/lib/vente";
import { estReglesParcours, etiquetteMode } from "@/lib/parcours";

export type ActionDispo = MiniTache & { etat?: "active" | "ecrite" | "vide" };

const contientSi = (e: Etape) => /^(si |seulement |sans |sauf )/i.test(e.texte.trim());
const MODES: { id: NonNullable<Etape["mode"]>; nom: string; aide: string }[] = [
  { id: "obligatoire", nom: "Toujours", aide: "Miya fait cette étape dans tous les dossiers." },
  { id: "si", nom: "Seulement si…", aide: "Miya la fait quand la réponse du formulaire de vente le dit." },
  { id: "sinon", nom: "Sinon", aide: "Le cas contraire de l’étape « Seulement si… » juste au-dessus." },
  { id: "facultative", nom: "Si c’est possible", aide: "Miya la fait si elle peut, sans bloquer le dossier." },
  { id: "attente", nom: "Miya s’arrête et attend", aide: "Elle prévient l’opticien et reprend quand il a répondu." },
];
const ETATS = { active: "active", ecrite: "écrite", vide: "rien de montré" } as const;

/** Une action ouverte par-dessus le parcours : on la lit, on la corrige, on ferme, le parcours n'a pas bougé. */
function FenetreAction({ titre, adresse, fermer }: { titre: string; adresse: string; fermer: () => void }) {
  useEffect(() => {
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") fermer(); };
    window.addEventListener("keydown", touche);
    return () => window.removeEventListener("keydown", touche);
  }, [fermer]);
  // Posée sur la page entière, pas dans la carte du parcours
  return createPortal(
    <div className="pc-fenetre" role="dialog" aria-modal="true" aria-label={titre}>
      <div className="pc-fenetre-fond" onClick={fermer} />
      <div className="pc-fenetre-boite">
        <div className="pc-fenetre-tete">
          <strong>{titre}</strong>
          <button type="button" className="btn secondaire petit" onClick={fermer}><X size={16} aria-hidden /> Fermer et revenir au parcours</button>
        </div>
        <iframe src={adresse} title={titre} />
      </div>
    </div>,
    document.body,
  );
}

type Props = { etapes: Etape[]; maj: (etapes: Etape[]) => void; actions: ActionDispo[] };

/** Temps 2 d'un parcours : ses actions, alignées dans l'ordre. Rien à écrire : on choisit, on déplace. */
export function AlignerParcours({ id, etapes, maj, actions }: Props & { id: string }) {
  const parId = new Map(actions.map((a) => [a.id, a]));
  const [vu, setVu] = useState(() => Math.max(0, etapes.findIndex((e) => !estReglesParcours(e))));
  const routeur = useRouter();
  const [fenetre, setFenetre] = useState<{ titre: string; adresse: string } | null>(null);
  // À la fermeture, la page relit les actions : un nom corrigé ou une action créée apparaît tout de suite
  const fermer = () => { setFenetre(null); routeur.refresh(); };
  const e = etapes[vu];
  const majEtape = (p: Partial<Etape>) => maj(etapes.map((x, k) => (k === vu ? { ...x, ...p } : x)));
  const deplacer = (d: -1 | 1) => {
    const j = vu + d;
    if (j < 0 || j >= etapes.length) return;
    const l = [...etapes];
    [l[vu], l[j]] = [l[j], l[vu]];
    maj(l); setVu(j);
  };
  const ajouter = () => { maj([...etapes, { texte: "" }]); setVu(etapes.length); };
  const retirer = () => { maj(etapes.filter((_, k) => k !== vu)); setVu(Math.max(0, vu - 1)); };
  let rang = 0;
  const action = e?.brique ? parId.get(e.brique) : undefined;
  return (
    <div className="pc-deux">
      <div className="pc-chaine-zone">
        <ol className="pc-chaine">
          {etapes.map((x, i) => {
            const regles = estReglesParcours(x);
            const a = x.brique ? parId.get(x.brique) : undefined;
            const m = etiquetteMode(x);
            if (!regles) rang += 1;
            return (
              <li key={i}>
                <button type="button" className={`pc-carte${regles ? " regles" : x.brique ? " action" : " libre"}`} aria-pressed={vu === i} onClick={() => setVu(i)}>
                  <span className="pc-rang">{regles ? "§" : rang}</span>
                  <span className="pc-corps">
                    <strong>{regles ? "Règles du parcours" : a?.titre ?? (x.brique ? "Action introuvable" : x.texte.trim() || "Étape à remplir")}</strong>
                    <small>{regles ? "se relisent au temps 3" : a ? `action · ${ETATS[a.etat ?? "ecrite"]}` : x.brique ? "à remplacer" : "étape écrite, sans action"}</small>
                  </span>
                  {m && <span className={`pc-mode ${m.ton}`}>{m.texte}</span>}
                </button>
              </li>
            );
          })}
          <li><button type="button" className="pc-carte ajouter" onClick={ajouter}><Plus size={18} aria-hidden /> Ajouter une action</button></li>
        </ol>
        <button type="button" className="pc-lien" onClick={() => setFenetre({ titre: "Nouvelle action", adresse: "/espace/admin/taches?action=creer&type=mini" })}>+ Créer une action qui n’existe pas encore</button>
      </div>
      <div className="pc-detail">
        {!e ? <p className="muted">Ce parcours n’a pas encore d’action. Cliquez sur « Ajouter une action ».</p> : estReglesParcours(e) ? (
          <>
            <span className="regles-q">Règles du parcours</span>
            <p className="muted">Ce bloc n’est pas un geste : ce sont les règles que Miya garde en tête pendant tout le parcours. Elles se relisent au temps 3, « Miya me questionne ».</p>
          </>
        ) : (
          <>
            <div className="pc-detail-tete">
              <span className="regles-q">{action?.titre ?? (e.brique ? "Action introuvable" : "Étape écrite")}</span>
              {action && <button type="button" className="btn primaire petit" onClick={() => setFenetre({ titre: `Action « ${action.titre} »`, adresse: `/espace/admin/taches/${action.id}` })}>Ouvrir l’action</button>}
            </div>
            {action && <small className="muted">« Ouvrir l’action » montre ses clics, ses règles et ses versions par-dessus le parcours : vous corrigez, ajoutez ou supprimez, puis vous fermez.</small>}
            <label>Quelle action Miya fait-elle ici ?
              <select value={e.brique ?? ""} onChange={(ev) => { const a = parId.get(ev.target.value); majEtape(a ? { brique: a.id, texte: e.texte.trim() || a.titre } : { brique: undefined }); }}>
                <option value="">Pas d’action : une étape écrite</option>
                {actions.map((a) => <option key={a.id} value={a.id}>{a.titre}</option>)}
              </select>
            </label>
            <label>{e.brique ? "Ce qu’elle doit faire à ce moment du parcours (facultatif)" : "Ce que Miya fait à ce moment"}
              <textarea rows={2} value={e.texte} onChange={(ev) => majEtape({ texte: ev.target.value })}
                placeholder={e.brique ? "Rien à écrire : l’action sait déjà où cliquer." : "Ex. Noter l’accord dans le dossier."} />
            </label>
            <div className="actions-ligne">
              <button type="button" className="btn fantome petit" disabled={vu === 0} onClick={() => deplacer(-1)}><ArrowLeft size={16} aria-hidden /> Plus tôt</button>
              <button type="button" className="btn fantome petit" disabled={vu === etapes.length - 1} onClick={() => deplacer(1)}>Plus tard <ArrowRight size={16} aria-hidden /></button>
              <button type="button" className="btn fantome petit danger-texte" onClick={retirer}><Trash2 size={16} aria-hidden /> Retirer</button>
            </div>
            <a className="pc-lien" href={`/espace/admin/taches/points-de-depart?parcours=${id}&debut=${etapes.slice(0, vu).filter((x) => !estReglesParcours(x) && (x.texte.trim() || x.brique)).length}`}>Faire commencer Miya ici · créer le point de départ, rempli tout seul</a>

          </>
        )}
      </div>
      {fenetre && <FenetreAction titre={fenetre.titre} adresse={fenetre.adresse} fermer={fermer} />}
    </div>
  );
}

/** Temps 3 d'un parcours : une étape à la fois — quand Miya la fait, quand elle attend, ce qu'il ne faut pas rater. */
export function QuestionsParcours({ etapes, maj, actions }: Props) {
  const parId = new Map(actions.map((a) => [a.id, a]));
  const [vu, setVu] = useState(0);
  const i = Math.min(vu, Math.max(0, etapes.length - 1));
  const e = etapes[i];
  const majEtape = (p: Partial<Etape>) => maj(etapes.map((x, k) => (k === i ? { ...x, ...p } : x)));
  if (!e) return <p className="muted">Alignez d’abord les actions du parcours, au temps 2.</p>;
  const regles = estReglesParcours(e);
  const mode = e.mode ?? "obligatoire";
  let rang = 0;
  return (
    <div className="regles-deux">
      <ul className="regles-menu pc-menu">
        {etapes.map((x, k) => {
          const r = estReglesParcours(x);
          if (!r) rang += 1;
          const m = etiquetteMode(x);
          const consigne = Boolean(x.attention?.trim());
          return (
            <li key={k}>
              <button type="button" className={`regles-item ${m ? "relire" : consigne ? "ok" : ""}`} aria-pressed={i === k} onClick={() => setVu(k)}>
                <strong>{r ? "Règles du parcours" : `${rang}. ${(x.brique ? parId.get(x.brique)?.titre : "") || x.texte.trim() || "Étape à remplir"}`}</strong>
                <small>{m ? m.texte : r ? (consigne ? "à relire" : "vide") : consigne ? "toujours · 1 consigne" : "toujours"}</small>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="regles-ecran">
        {regles ? (
          <label className="regles-sujet">
            <span className="regles-q">Les règles de tout le parcours</span>
            <small className="muted">Ce que Miya garde en tête du début à la fin. Déjà rempli depuis ce qui était écrit : vous relisez.</small>
            <textarea rows={7} value={e.attention ?? ""} onChange={(ev) => majEtape({ attention: ev.target.value })} />
          </label>
        ) : (
          <>
            <span className="regles-q">Quand Miya fait-elle cette étape ?</span>
            <small className="muted">{(e.brique ? parId.get(e.brique)?.titre : "") || "Étape écrite"}{e.texte.trim() && e.brique ? ` — ${e.texte.trim()}` : !e.brique ? ` — ${e.texte.trim()}` : ""}</small>
            <div className="pc-choix" role="radiogroup" aria-label="Quand Miya fait cette étape">
              {MODES.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`pc-choix-item ${m.id}`} title={m.aide}
                  onClick={() => majEtape({ mode: m.id, condition: m.id === "si" || m.id === "sinon" ? e.condition : undefined })}>{m.nom}</button>
              ))}
            </div>
            <small className="muted">{MODES.find((m) => m.id === mode)?.aide}</small>
            {(mode === "si" || mode === "sinon") && (
              <label>Quelle réponse du formulaire de vente ?
                <select value={e.condition ?? ""} onChange={(ev) => majEtape({ condition: (ev.target.value || undefined) as Etape["condition"] })}>
                  <option value="">Choisir…</option>
                  {Object.entries(CONDITIONS_VENTE).map(([id, nom]) => <option key={id} value={id}>{nom}</option>)}
                </select>
              </label>
            )}
            {mode === "obligatoire" && contientSi(e) && <p className="notice attention"><span>Cette étape contient un « si » écrit en toutes lettres. Miya le lit tel quel. Si une réponse du formulaire de vente le décide, choisissez « Seulement si… ».</span></p>}
            <label>Ce qu’il ne faut pas rater à cette étape (facultatif)
              <textarea rows={3} value={e.attention ?? ""} onChange={(ev) => majEtape({ attention: ev.target.value })}
                placeholder="Rien à écrire : Miya demandera le jour où elle en a besoin." />
            </label>
          </>
        )}
        <div className="actions-ligne">
          <button type="button" className="btn fantome petit" disabled={i <= 0} onClick={() => setVu(i - 1)}>← Étape d’avant</button>
          <small className="muted">Étape {i + 1} sur {etapes.length}</small>
          <button type="button" className="btn fantome petit" disabled={i >= etapes.length - 1} onClick={() => setVu(i + 1)}>Étape suivante →</button>
        </div>
      </div>
    </div>
  );
}
