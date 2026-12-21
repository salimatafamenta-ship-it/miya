"use client";

import { ArrowLeft, ArrowRight, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Etape, MiniTache } from "@/lib/taches-miya";
import { CONDITIONS_VENTE } from "@/lib/vente";
import { estReglesParcours, etiquetteMode } from "@/lib/parcours";
import type { ActionCatalogue, LienVersion } from "@/lib/departs-createur";
import {
  chaineParcours, etatEcriture, etatEssai, etatVersion, phraseCompte, resumeVersions, texteRobotCommun, type MaillonChaine,
} from "@/lib/parcours-chaine";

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

/**
 * Ce qu'il faut pour montrer la chaîne complète, comme le robot la reçoit : toutes les actions (versions comprises),
 * leurs liens de version, et ce que le parcours ajoute lui-même (procédure écrite, règles validées).
 */
export type DonneesChaine = { catalogue: ActionCatalogue[]; liens: LienVersion[]; procedure: string; regles: string[] };

/** L'état d'une action dans la chaîne, avec les mots de Miya : écrite ou à former, essayée ou non, ses versions. */
function EtatsMaillon({ m }: { m: MaillonChaine }) {
  const ecrit = etatEcriture(m), essai = etatEssai(m);
  return (
    <ul className="pc-etats">
      <li className={ecrit.ok ? "ok" : "a-former"}>{ecrit.texte}</li>
      <li className={essai.ok ? "ok" : ""}>{essai.texte}</li>
      {m.versions.length > 0 && <li>{m.versions.length} version{m.versions.length > 1 ? "s" : ""}</li>}
    </ul>
  );
}

/** Ses versions par plateforme ou par logiciel, chacune avec son état, et de quoi l'ouvrir. */
function VersionsMaillon({ m, ouvrir }: { m: MaillonChaine; ouvrir: (titre: string, id: string) => void }) {
  if (!m.versions.length) return <small className="muted">Aucune version par plateforme ou par logiciel : la même action partout.</small>;
  return (
    <>
      <small className="pa-sur">{m.titre} : {resumeVersions(m.versions).replace(/ : .*/, "")}</small>
      <ul className="pc-versions">
        {m.versions.map((v) => (
          <li key={v.methodeId}>
            <button type="button" className="pc-lien" onClick={() => ouvrir(`Action « ${m.titre} » · version ${v.plateforme}`, v.methodeId)}>{v.plateforme}</button>
            <small>{etatVersion(v)}</small>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Temps 2 d'un parcours : ses actions, alignées dans l'ordre. Rien à écrire : on choisit, on déplace. */
export function AlignerParcours({ id, etapes, maj, actions, chaine, modifie = false }: Props & {
  id: string;
  /** Pour montrer, sous chaque action reliée, les actions qu'elle appelle (lecture seule) et le texte reçu par le robot. */
  chaine?: DonneesChaine;
  /** Des changements ne sont pas encore enregistrés : le robot reçoit encore l'ancienne version. */
  modifie?: boolean;
}) {
  const parId = new Map(actions.map((a) => [a.id, a]));
  const [vu, setVu] = useState(() => Math.max(0, etapes.findIndex((e) => !estReglesParcours(e))));
  // Une action appelée par une autre, choisie dans la chaîne (par son numéro) : son détail remplace celui de l'étape
  const [appelee, setAppelee] = useState<string | null>(null);
  const [appeleesVisibles, setAppeleesVisibles] = useState(true);
  const detail = useRef<HTMLDivElement>(null);
  // La chaîne complète, recalculée à chaque changement, avec la même fonction que la liste et « Points de départ »
  const catalogue = useMemo(() => new Map((chaine?.catalogue ?? []).map((a) => [a.id, a])), [chaine]);
  const calcul = useMemo(() => (chaine ? chaineParcours({ id, etapes }, catalogue, chaine.liens) : null), [chaine, catalogue, id, etapes]);
  const texteRobot = useMemo(() => (chaine ? texteRobotCommun({ id, etapes, procedure: chaine.procedure, regles: chaine.regles }, catalogue, chaine.liens) : ""), [chaine, catalogue, id, etapes]);
  const maillons = calcul?.maillons ?? [];
  const reliee = (i: number) => maillons.find((m) => m.niveau === 0 && m.etape === i);
  const appeleesDe = (i: number) => maillons.filter((m) => m.niveau > 0 && m.etape === i);
  const directes = (i: number) => appeleesDe(i).filter((m) => m.niveau === 1).length;
  const choisie = appelee ? maillons.find((m) => m.niveau > 0 && m.rang === appelee) : undefined;
  // Le numéro que le robot lit pour chaque étape du parcours (les étapes vides ne sont pas lues)
  const rangs: (number | null)[] = [];
  etapes.reduce((n, x) => { const lue = Boolean(x.texte.trim() || x.brique); rangs.push(lue ? n + 1 : null); return lue ? n + 1 : n; }, 0);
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
  const ajouter = () => { maj([...etapes, { texte: "" }]); setVu(etapes.length); setAppelee(null); };
  const retirer = () => { maj(etapes.filter((_, k) => k !== vu)); setVu(Math.max(0, vu - 1)); setAppelee(null); };
  const choisir = (i: number) => { setVu(i); setAppelee(null); };
  const ouvrir = (titre: string, idAction: string) => setFenetre({ titre, adresse: `/espace/admin/taches/${idAction}` });
  const action = e?.brique ? parId.get(e.brique) : undefined;
  const relieeVue = reliee(vu);
  return (
    <div className="pc-deux">
      <div className="pc-chaine-zone">
        {calcul && calcul.compte.enTout > 0 && (
          <div className="pc-compte">
            <strong>{phraseCompte(calcul.compte)}</strong>
            <small className="muted">Dans l’ordre où le robot les reçoit, numérotées comme il les lit. Les actions appelées se corrigent dans leur action.</small>
            {calcul.compte.appelees > 0 && (
              <button type="button" className="pc-lien pc-basculer" aria-expanded={appeleesVisibles} onClick={() => setAppeleesVisibles((v) => !v)}>
                {appeleesVisibles ? "Masquer les actions appelées" : `Montrer les ${calcul.compte.appelees} actions appelées`}
              </button>
            )}
          </div>
        )}
        <ol className={`pc-chaine${calcul ? " pc-arbre" : ""}`}>
          {etapes.map((x, i) => {
            const regles = estReglesParcours(x);
            const a = x.brique ? parId.get(x.brique) : undefined;
            const m = etiquetteMode(x);
            const sous = appeleesVisibles ? appeleesDe(i) : [];
            return (
              <li key={i}>
                <button type="button" className={`pc-carte${regles ? " regles" : x.brique ? " action" : " libre"}`} aria-pressed={vu === i && !appelee} onClick={() => choisir(i)}>
                  <span className="pc-rang">{regles ? "§" : rangs[i] ?? "·"}</span>
                  <span className="pc-corps">
                    <strong>{regles ? "Règles du parcours" : a?.titre ?? (x.brique ? "Action introuvable" : x.texte.trim() || "Étape à remplir")}</strong>
                    <small>{regles ? `se relisent au temps 3${rangs[i] ? ` · n° ${rangs[i]} pour le robot` : ""}` : a ? `action · ${ETATS[a.etat ?? "ecrite"]}` : x.brique ? "à remplacer" : rangs[i] ? "étape écrite, sans action" : "étape vide : le robot ne la reçoit pas"}</small>
                  </span>
                  {m && <span className={`pc-mode ${m.ton}`}>{m.texte}</span>}
                </button>
                {sous.length > 0 && (
                  <ol className="pc-appelees" aria-label={`Actions appelées par « ${a?.titre ?? x.texte} »`}>
                    {sous.map((s) => (
                      <li key={s.rang} className={`pc-appelee${s.arret ? " arret" : ""}`} style={{ marginLeft: `${(s.niveau - 1) * 18}px` }}>
                        <button type="button" className="pc-sous" aria-pressed={appelee === s.rang} onClick={() => {
                          setVu(i); setAppelee(s.rang);
                          // Sur une seule colonne, le détail est sous la chaîne : on l'amène à l'écran
                          if (window.matchMedia("(max-width: 980px)").matches) requestAnimationFrame(() => detail.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
                        }}>
                          <span className="pc-rang">{s.rang}</span>
                          <span className="pc-corps">
                            <strong>{s.titre}</strong>
                            <small>appelée par « {s.appeleePar?.titre} »{s.arret ? "" : ` · ${etatEcriture(s).texte} · ${etatEssai(s).texte}${s.versions.length ? ` · ${s.versions.length} version${s.versions.length > 1 ? "s" : ""}` : ""}`}</small>
                            {s.arret && <small className="pc-arret">{s.arret}</small>}
                          </span>
                        </button>
                        {s.id && <button type="button" className="pc-lien" onClick={() => ouvrir(`Action « ${s.titre} »`, s.id!)}>Ouvrir cette action</button>}
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
          <li><button type="button" className="pc-carte ajouter" onClick={ajouter}><Plus size={18} aria-hidden /> Ajouter une action</button></li>
        </ol>
        <button type="button" className="pc-lien" onClick={() => setFenetre({ titre: "Nouvelle action", adresse: "/espace/admin/taches?action=creer&type=mini" })}>+ Créer une action qui n’existe pas encore</button>
        {chaine && (
          <details className="depliable pc-texte-robot">
            <summary>Voir le texte que le robot reçoit</summary>
            <div className="depliable-corps stack">
              <p className="muted">Version commune : aucun magasin n’est choisi ici, chaque action est suivie telle qu’elle est écrite. Pour un dossier, Miya prend la version de la plateforme ou du logiciel quand elle existe et qu’elle a des étapes ; le texte d’un magasin précis se lit dans <a href="/espace/admin/taches/points-de-depart?vue=opticien">Points de départ · Voir comme l’opticien</a>. Au lancement, le robot reçoit en plus les informations du dossier et les autorisations du magasin. Aucun accès, identifiant ou consigne d’accès ne figure dans ce texte.</p>
              {modifie && <p className="notice attention"><span>Des changements ne sont pas encore enregistrés : ce texte est celui que le robot recevra après « Enregistrer ». Jusque-là, il reçoit l’ancienne version.</span></p>}
              <pre className="pre procedure pc-texte">{texteRobot || "Aucune étape : le robot ne reçoit rien."}</pre>
            </div>
          </details>
        )}
      </div>
      <div className="pc-detail" ref={detail}>
        {choisie ? (
          <>
            <div className="pc-detail-tete">
              <span className="regles-q">{choisie.titre}</span>
              {choisie.id && <button type="button" className="btn primaire petit" onClick={() => ouvrir(`Action « ${choisie.titre} »`, choisie.id!)}>Ouvrir cette action</button>}
            </div>
            <p className="muted pc-note">N° {choisie.rang} pour le robot · appelée par « {choisie.appeleePar?.titre} » ({choisie.appeleePar?.rang}). Lecture seule ici : elle se corrige dans son action, et la correction vaut partout où elle sert.</p>
            {choisie.mode && <small className="muted">{choisie.mode === "si" || choisie.mode === "sinon" ? `${choisie.mode === "si" ? "Seulement si" : "Sinon"} : ${choisie.condition ?? "condition à choisir"}` : choisie.mode === "attente" ? "Miya attend avant de continuer" : "Étape facultative"}</small>}
            {choisie.arret ? <p className="notice attention"><span>{choisie.arret}</span></p> : <EtatsMaillon m={choisie} />}
            {!choisie.arret && <VersionsMaillon m={choisie} ouvrir={ouvrir} />}
            <button type="button" className="pc-lien" onClick={() => setAppelee(null)}>Revenir à « {reliee(vu)?.titre ?? "l’étape du parcours"} »</button>
          </>
        ) : !e ? <p className="muted">Ce parcours n’a pas encore d’action. Cliquez sur « Ajouter une action ».</p> : estReglesParcours(e) ? (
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
            {relieeVue && !relieeVue.arret && (
              <div className="pc-etat-reliee">
                <small className="muted">N° {relieeVue.rang} pour le robot{directes(vu) ? ` · appelle ${directes(vu)} action${directes(vu) > 1 ? "s" : ""}` : ""}</small>
                <EtatsMaillon m={relieeVue} />
                {relieeVue.versions.length > 0 && <small className="muted">{resumeVersions(relieeVue.versions)}</small>}
              </div>
            )}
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
