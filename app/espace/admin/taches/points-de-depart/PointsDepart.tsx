"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { DOCS_DEPART } from "@/lib/points-depart";
import { enregistrerPointDepart } from "../../../actions";

export type ParcoursDepart = { id: string; titre: string; declencheur: string; publie: boolean; actions: string[]; briques: (string | null)[]; indices: string[] };
export type PointSaisi = {
  id: string; nom: string; description: string; objectif: string; requis: string[]; documents: string[]; deja_realise: string;
  processus_id: string; position: number; contexte: string; actif: boolean; publie: boolean; magasins: string[];
  condition: { champ: string; valeur: string } | null;
};
type Historique = { id: string; nom: string };

const INFOS: [string, string][] = [["telephone", "Téléphone"], ["mutuelle", "Mutuelle"], ["plateforme", "Plateforme"], ["notes", "Notes"]];
const MARQUE = "Miya commence à : ";
/** « Déjà fait » s'écrit tout seul à partir de l'action choisie ; on le relit pour retrouver cette action. */
const texteDejaFait = (actions: string[], debut: number) => !actions.length ? "" : `${debut ? `Déjà fait : ${actions.slice(0, debut).join(" ; ")}. ` : ""}${MARQUE}${actions[debut]}.`.slice(0, 1500);
const debutDepuis = (texte: string, actions: string[]) => { const i = actions.findIndex((a) => texte.includes(`${MARQUE}${a}.`)); return i < 0 ? 0 : i; };
const NOUVEAU = "nouveau";
/** Les pièces que Miya propose : celles dont parlent les actions qui restent à faire. Rien d'inventé, tout se relit. */
const MOTS: { cle: "requis" | "documents"; valeur: string; mots: RegExp }[] = [
  { cle: "documents", valeur: "Ordonnance", mots: /ordonnance/ }, { cle: "documents", valeur: "Carte mutuelle", mots: /carte (de )?mutuelle|carte de tiers/ },
  { cle: "documents", valeur: "Attestation Vitale", mots: /vitale|attestation/ }, { cle: "documents", valeur: "Devis signé", mots: /devis sign|signature du devis/ },
  { cle: "documents", valeur: "Accord PEC", mots: /accord/ }, { cle: "requis", valeur: "mutuelle", mots: /mutuelle|adh[ée]rent/ },
  { cle: "requis", valeur: "plateforme", mots: /plateforme|portail|tiers payant/ }, { cle: "requis", valeur: "telephone", mots: /pr[ée]veni(r|s) le client|t[ée]l[ée]phone|sms/ },
];
function proposer(pc: ParcoursDepart | undefined, debut: number) {
  const texte = (pc?.indices ?? []).slice(debut).join(" ");
  const pris = MOTS.filter((m) => m.mots.test(texte));
  return { requis: pris.filter((m) => m.cle === "requis").map((m) => m.valeur), documents: pris.filter((m) => m.cle === "documents").map((m) => m.valeur) };
}
const nomPropose = (pc: ParcoursDepart, debut: number) => (debut ? `${pc.titre.replace(/\s*\(.*\)\s*$/, "")} · à partir de « ${pc.actions[debut]} »` : `${pc.titre.replace(/\s*\(.*\)\s*$/, "")} · depuis le début`).slice(0, 120);

/** Les points de départ : un choix du formulaire « Nouvelle vente » → les pièces à avoir → le parcours et l'action où Miya commence. */
export function PointsDepart({ points, parcours, historiques, compatibilite, erreur, depuis }: {
  points: PointSaisi[]; parcours: ParcoursDepart[]; historiques: Historique[]; compatibilite: ReactNode; erreur: boolean;
  /** Arrivée depuis un parcours ou une action : Miya remplit le point de départ toute seule. */
  depuis: { parcours: string; debut: number } | null;
}) {
  const racine = useRef<HTMLDivElement>(null);
  const [haut, setHaut] = useState(0);
  const [onglet, setOnglet] = useState<"points" | "magasin">("points");
  useLayoutEffect(() => {
    const mesurer = () => setHaut(Math.max(0, Math.round((racine.current?.getBoundingClientRect().top ?? 0) + window.scrollY)));
    mesurer();
    if (window.location.hash === "#formation") setOnglet("magasin");
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);
  const [sel, setSel] = useState<string>(depuis ? NOUVEAU : points[0]?.id ?? `h:${historiques[0]?.id ?? ""}`);
  const vide = (): PointSaisi => ({ id: NOUVEAU, nom: "", description: "", objectif: "", requis: [], documents: [], deja_realise: "", processus_id: parcours[0]?.id ?? "", position: points.length, contexte: "tous", actif: true, publie: false, magasins: [], condition: null });
  const rempli = (pc: ParcoursDepart, debut: number): PointSaisi => ({ ...vide(), nom: nomPropose(pc, debut), processus_id: pc.id, deja_realise: texteDejaFait(pc.actions, debut), ...proposer(pc, debut) });
  const [brouillons, setBrouillons] = useState<Record<string, PointSaisi>>(() => {
    const pc = depuis && parcours.find((x) => x.id === depuis.parcours);
    const depart: Record<string, PointSaisi> = {};
    if (pc && depuis) depart[NOUVEAU] = rempli(pc, depuis.debut);
    return depart;
  });
  // Tant que vous n'avez rien corrigé à la main, Miya refait sa proposition quand le parcours ou l'action de départ change
  const [corrige, setCorrige] = useState(false);
  const auto = sel === NOUVEAU && !corrige;
  const reproposer = (pc: ParcoursDepart | undefined, debut: number) => pc && setBrouillons({ ...brouillons, [NOUVEAU]: { ...rempli(pc, debut), description: brouillons[NOUVEAU]?.description ?? "" } });
  const base = sel === NOUVEAU ? vide() : points.find((p) => p.id === sel);
  const p = base ? brouillons[sel] ?? base : undefined;
  const maj = (x: Partial<PointSaisi>) => p && setBrouillons({ ...brouillons, [sel]: { ...p, ...x } });
  const hist = sel.startsWith("h:") ? historiques.find((h) => `h:${h.id}` === sel) : undefined;
  const leParcours = hist ? parcours.find((x) => x.declencheur === hist.id) : parcours.find((x) => x.id === p?.processus_id);
  const actions = leParcours?.actions ?? [];
  const debut = p ? debutDepuis(p.deja_realise, actions) : 0;
  const basculer = (cle: "requis" | "documents", v: string) => { if (!p) return; setCorrige(true); maj({ [cle]: p[cle].includes(v) ? p[cle].filter((x) => x !== v) : [...p[cle], v] }); };
  const etat = !p ? "" : !p.actif ? "retire" : p.publie ? "visible" : "brouillon";
  const autres = p ? p.requis.filter((r) => !INFOS.some(([cle]) => cle === r)) : [];

  return (
    <div ref={racine} className="pa accueil-actions points-depart" style={{ height: `calc(100dvh - ${haut}px)` }}>
      <div className="pa-tete">
        <div className="pa-fil"><Link href="/espace/admin/taches">Actions &amp; Parcours</Link> · Points de départ</div>
        <div className="pd-onglets" role="tablist">
          <button type="button" role="tab" aria-selected={onglet === "points"} onClick={() => setOnglet("points")}>Points de départ</button>
          <button type="button" role="tab" aria-selected={onglet === "magasin"} onClick={() => setOnglet("magasin")}>Prêt ou pas, par magasin</button>
        </div>
      </div>
      <div className="pa-deux">
        <main className="pa-main">
          {onglet === "magasin" ? <section className="aa-col pd-compat">{compatibilite}</section> : (
            <>
              <div className="aa-intro">
                {auto && p?.nom
                  ? <p className="pd-auto">Miya a rempli ce point de départ toute seule, à partir du parcours : son nom, et les pièces dont parlent les actions qui restent à faire. Relisez, puis cliquez sur « Créer ».</p>
                  : <p className="muted">Un point de départ, c’est un choix de l’opticien dans « Nouvelle vente ». Il dit à Miya ce qu’il faut avoir, quel parcours suivre, et à quelle action commencer.</p>}
                {erreur && <p role="alert" className="error">Les points de départ ne sont pas disponibles pour le moment.</p>}
              </div>
              <div className="aa-cols pd-cols">
                <section className="aa-col" aria-labelledby="pd-liste">
                  <div className="aa-colt"><h2 id="pd-liste"><span className="pd-num">1</span>Les points de départ</h2></div>
                  <p className="muted aa-cs">Ceux qui existent, et les vôtres.</p>
                  <ul>
                    {historiques.map((h) => (
                      <li key={h.id}><button type="button" className="aa-parc" aria-pressed={sel === `h:${h.id}`} onClick={() => setSel(`h:${h.id}`)}>
                        <span className="aa-nom"><strong>{h.nom}</strong><small>existe déjà · {parcours.find((x) => x.declencheur === h.id)?.titre ?? "parcours à créer"}</small></span>
                      </button></li>
                    ))}
                    {points.map((x) => (
                      <li key={x.id}><button type="button" className="aa-parc" aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>
                        <span className="aa-nom"><strong>{x.nom}</strong><small>{!x.actif ? "retiré" : x.publie ? "visible par les opticiens" : "brouillon"} · {parcours.find((y) => y.id === x.processus_id)?.titre ?? "parcours introuvable"}</small></span>
                      </button></li>
                    ))}
                    <li><button type="button" className="aa-parc pd-plus" aria-pressed={sel === NOUVEAU} onClick={() => { setSel(NOUVEAU); if (!brouillons[NOUVEAU] && parcours[0]) { setCorrige(false); reproposer(parcours[0], 0); } }}>+ Nouveau point de départ</button></li>
                  </ul>
                </section>

                {hist ? (
                  <>
                    <section className="aa-col" aria-labelledby="pd-avoir">
                      <div className="aa-colt"><h2 id="pd-avoir"><span className="pd-num">2</span>Ce qu’il faut avoir</h2></div>
                      <p className="pd-nom-fixe">{hist.nom}</p>
                      <p className="muted">Ce point de départ fait partie de Miya. L’opticien remplit le formulaire « Nouvelle vente » tel qu’il est : client, équipement, prise en charge, pièces jointes.</p>
                      <p className="muted">Pour demander d’autres pièces ou commencer plus loin dans un parcours, créez un nouveau point de départ.</p>
                    </section>
                    <section className="aa-col" aria-labelledby="pd-suite">
                      <div className="aa-colt"><h2 id="pd-suite"><span className="pd-num">3</span>Le parcours que Miya suit</h2></div>
                      {leParcours ? (
                        <>
                          <div className="pd-parc"><span>{leParcours.titre}</span><Link href={`/espace/admin/taches/${leParcours.id}`} className="btn secondaire petit">Ouvrir le parcours</Link></div>
                          <ol className="pd-actions">{actions.map((a, i) => <li key={i} className={i === 0 ? "ici" : ""}><span>{i + 1}</span><em>{a}</em><small>{i === 0 ? "Miya commence ici" : "ensuite"}</small></li>)}</ol>
                        </>
                      ) : <p className="muted">Aucun parcours n’est relié à ce point de départ.</p>}
                    </section>
                  </>
                ) : p ? (
                  <FormulaireActionProtegee key={sel} action={enregistrerPointDepart.bind(null, sel === NOUVEAU ? null : sel)} libelle={sel === NOUVEAU ? "Créer le point de départ" : "Enregistrer"} attente="Enregistrement…" className="pd-form">
                    <section className="aa-col" aria-labelledby="pd-avoir">
                      <div className="aa-colt"><h2 id="pd-avoir"><span className="pd-num">2</span>Ce qu’il faut avoir</h2></div>
                      <label>Le nom que lit l’opticien<input name="nom" required maxLength={120} value={p.nom} onChange={(e) => { setCorrige(true); maj({ nom: e.target.value }); }} placeholder="Ex. Accord reçu, verres à commander" /></label>
                      <input name="description" maxLength={300} value={p.description} onChange={(e) => maj({ description: e.target.value })} aria-label="Une phrase sous le nom" placeholder="Une phrase sous le nom (facultatif)" />
                      <small className="pa-sur">Informations · cliquez celles que Miya doit avoir</small>
                      <div className="pd-pieces">{INFOS.map(([cle, nom]) => <button type="button" key={cle} className="pd-piece" aria-pressed={p.requis.includes(cle)} onClick={() => basculer("requis", cle)}>{nom}</button>)}</div>
                      <small className="pa-sur">Documents</small>
                      <div className="pd-pieces">{DOCS_DEPART.map((d) => <button type="button" key={d} className="pd-piece" aria-pressed={p.documents.includes(d)} onClick={() => basculer("documents", d)}>{d}</button>)}</div>
                      {autres.length > 0 && <small className="muted">Aussi demandé : {autres.join(", ")}.</small>}
                      <textarea name="requis" hidden readOnly value={p.requis.join("\n")} />
                      <textarea name="documents" hidden readOnly value={p.documents.join("\n")} />
                      <textarea name="deja_realise" hidden readOnly value={texteDejaFait(actions, debut)} />
                      <input type="hidden" name="objectif" value={p.objectif} /><input type="hidden" name="processus" value={p.processus_id} />
                      <input type="hidden" name="position" value={p.position} /><input type="hidden" name="contexte" value={p.contexte} />
                      <input type="hidden" name="condition_champ" value={p.condition?.champ ?? ""} /><input type="hidden" name="condition_valeur" value={p.condition?.valeur ?? ""} />
                      {p.magasins.map((m) => <input key={m} type="hidden" name="magasins" value={m} />)}
                      {p.actif && <input type="hidden" name="actif" value="1" />}{p.publie && <input type="hidden" name="publie" value="1" />}
                    </section>
                    <section className="aa-col" aria-labelledby="pd-suite">
                      <div className="aa-colt"><h2 id="pd-suite"><span className="pd-num">3</span>Le parcours, et où Miya commence</h2></div>
                      <div className="pd-parc"><span>Parcours</span>
                        <select aria-label="Parcours que Miya suit" value={p.processus_id} onChange={(e) => (auto ? reproposer(parcours.find((x) => x.id === e.target.value), 0) : maj({ processus_id: e.target.value, deja_realise: "" }))}>
                          {parcours.map((x) => <option key={x.id} value={x.id}>{x.titre}</option>)}
                        </select>
                      </div>
                      <p className="muted aa-cs">Cliquez sur l’action où Miya doit commencer. Celles d’avant sont « déjà faites ».</p>
                      <ol className="pd-actions">{actions.map((a, i) => (
                        <li key={i} className={i < debut ? "fait" : i === debut ? "ici" : ""}>
                          <button type="button" onClick={() => (auto ? reproposer(leParcours, i) : maj({ deja_realise: texteDejaFait(actions, i) }))}><span>{i + 1}</span><em>{a}</em><small>{i < debut ? "déjà fait" : i === debut ? "Miya commence ici" : "ensuite"}</small></button>
                        </li>
                      ))}</ol>
                      {!actions.length && <p className="muted">Ce parcours n’a pas encore d’action.</p>}
                      {leParcours && <Link href={`/espace/admin/taches/${leParcours.id}`} className="pd-lien">Ouvrir le parcours « {leParcours.titre} »</Link>}
                      <label className="pd-etat">Où il en est
                        <select value={etat} onChange={(e) => maj({ actif: e.target.value !== "retire", publie: e.target.value === "visible" })}>
                          <option value="brouillon">Brouillon · les opticiens ne le voient pas</option>
                          <option value="visible" disabled={!leParcours?.publie}>Visible par les opticiens{leParcours?.publie ? "" : " · mettez d’abord le parcours en service"}</option>
                          <option value="retire">Retiré</option>
                        </select>
                      </label>
                    </section>
                  </FormulaireActionProtegee>
                ) : <section className="aa-col"><p className="muted">Choisissez un point de départ à gauche.</p></section>}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
