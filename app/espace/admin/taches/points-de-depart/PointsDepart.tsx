"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { DOCS_DEPART, ETAPES_DEPART_CONFIGURATION } from "@/lib/points-depart";
import { CONDITIONS_VENTE } from "@/lib/vente";
import { ETAPE_LIBELLE } from "@/lib/dossiers";
import { EMPLACEMENTS, LIBELLE_ETAT, NIVEAUX, cleChamp, composerDejaRealise, repereDepart, texteLibre, type EtatDepart, type Niveau, type Reglages } from "@/lib/departs-createur";
import { enregistrerPointDepart } from "../../../actions";
import { dupliquerPointDepart, retirerPointDepart, supprimerPointDepart, type RetourGestion } from "./actions";

export type ParcoursDepart = { id: string; titre: string; declencheur: string; publie: boolean; actions: string[]; briques: (string | null)[]; indices: string[] };
export type PointSaisi = {
  id: string; nom: string; description: string; objectif: string; requis: string[]; documents: string[]; deja_realise: string;
  processus_id: string; position: number; contexte: string; actif: boolean; publie: boolean; magasins: string[];
  condition: { champ: string; valeur: string } | null;
  /** Étape du dossier à la création ; null : celle que prévoit le parcours. */
  etape_entree?: string | null;
  /** Niveau de chaque champ et de chaque pièce (« Caché », « Facultatif », « Requis pour cette étape », « Requis si… »). */
  reglages?: Reglages;
  /** Le choix de « Où en est le dossier ? » que ce brouillon sert, s'il y en a un. */
  relie?: string | null;
  /** Brouillon jamais utilisé par un dossier ni relié à un choix : il peut être supprimé. */
  supprimable?: boolean;
};
export type ChoixVue = {
  id: string; numero: number; label: string; aide: string; garde: string; groupe: "creation" | "deja_commence";
  /** Départ d'origine de Miya (Devis, PEC à faire, À facturer) : lecture seule. */
  origine: boolean;
  /** Ce qui n'est pas proposé dans « Nouvelle vente » au magasin regardé, et pourquoi (choixPourMagasin). */
  raisons: string[]; disponible: boolean;
  variantes: {
    cle: string; quand: string; etat: EtatDepart; raison: string;
    parcours: { id: string; titre: string; publie: boolean } | null;
    avant: { id: string; titre: string } | null;
    brouillon: { id: string; trouve: boolean } | null;
    /** Étape du dossier à sa création (etapeDuChoix). */
    etape: string;
    /** Brouillon : l'action où Miya commence (null : début du parcours, chaque action vérifiée). */
    commence?: string | null;
    /** Garde-fous écrits au robot pour ce cas (consignesDuChoix). */
    consignes: string[];
  }[];
};
type Vue = "choix" | "opticien" | "magasin" | "former";

const INFOS: [string, string][] = [["telephone", "Téléphone"], ["mutuelle", "Mutuelle"], ["plateforme", "Plateforme"], ["notes", "Notes"]];
/** « Déjà fait » s'écrit tout seul à partir de l'action choisie, après le texte de la créatrice ; on le relit pour retrouver cette action. */
const texteDejaFait = (actions: string[], debut: number, libre = "") => (!actions.length ? libre : composerDejaRealise(libre, actions, debut));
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
/** Les niveaux d'un départ : ses réglages enregistrés, sinon ses requis (un ancien départ n'a que ceux-là). */
const niveauxDe = (p: Pick<PointSaisi, "reglages" | "requis" | "documents">): Reglages => p.reglages ?? Object.fromEntries([
  ...p.requis.map((n) => [cleChamp("info", n), { niveau: "requis" as const }]), ...p.documents.map((n) => [cleChamp("doc", n), { niveau: "requis" as const }]),
]);
const requisDe = (r: Reglages, genre: "info" | "doc") => Object.entries(r).filter(([cle, v]) => cle.startsWith(`${genre}:`) && v.niveau === "requis").map(([cle]) => cle.slice(genre.length + 1));
const libelleEmplacement = (id: string) => EMPLACEMENTS.find((e) => e.id === id)?.label ?? "Les deux";
const etatPoint = (x: Pick<PointSaisi, "actif" | "publie">) => (!x.actif ? "retiré" : x.publie ? "visible par les opticiens" : "brouillon · les opticiens ne le voient pas");

/** Les boutons de gestion d'un départ : « Modifier », « Dupliquer », « Retirer » ou « Remettre », « Supprimer ». */
function Gestion({ point, modifier, choisir }: { point: PointSaisi; modifier: () => void; choisir: (id: string) => void }) {
  const [pending, start] = useTransition();
  const [retour, setRetour] = useState<RetourGestion | null>(null);
  const [confirmer, setConfirmer] = useState(false);
  const [confirmerRetrait, setConfirmerRetrait] = useState(false);
  const lancer = (f: () => Promise<RetourGestion>, suite?: (r: RetourGestion) => void) => start(async () => {
    setRetour(null);
    try { const r = await f(); setRetour(r); if (r.ok) suite?.(r); }
    catch { setRetour({ ok: false, message: "L’action n’a pas abouti. Rechargez la page avant de réessayer." }); }
  });
  return (
    <div className="pt-gestion">
      <div className="pt-boutons">
        <button type="button" className="btn primaire petit" onClick={modifier} disabled={pending}>Modifier</button>
        <button type="button" className="btn secondaire petit" disabled={pending} onClick={() => lancer(() => dupliquerPointDepart(point.id), (r) => r.id && choisir(r.id))}>Dupliquer</button>
        <button type="button" className="btn secondaire petit" disabled={pending} onClick={() => (point.actif ? setConfirmerRetrait(true) : lancer(() => retirerPointDepart(point.id, false)))}>{point.actif ? "Retirer" : "Remettre"}</button>
        {point.supprimable && !confirmer && <button type="button" className="btn secondaire petit pt-danger" disabled={pending} onClick={() => setConfirmer(true)}>Supprimer</button>}
      </div>
      {confirmerRetrait && point.actif && (
        <div className="pt-confirmer" role="alertdialog" aria-label="Confirmer le retrait">
          <span>Retirer « {point.nom} » ? Il ne sera plus proposé pour les prochaines ventes, dans tous les magasins. Les dossiers déjà créés ne changent pas.</span>
          <div className="pt-boutons">
            <button type="button" className="btn primaire petit pt-danger" disabled={pending} onClick={() => { setConfirmerRetrait(false); lancer(() => retirerPointDepart(point.id, true)); }}>Oui, retirer</button>
            <button type="button" className="btn secondaire petit" disabled={pending} onClick={() => setConfirmerRetrait(false)}>Annuler</button>
          </div>
        </div>
      )}
      {confirmer && (
        <div className="pt-confirmer" role="alertdialog" aria-label="Confirmer la suppression">
          <span>Supprimer définitivement le brouillon « {point.nom} » ? Il n’a jamais servi à un dossier.</span>
          <div className="pt-boutons">
            <button type="button" className="btn primaire petit pt-danger" disabled={pending} onClick={() => lancer(() => supprimerPointDepart(point.id), () => choisir("c:devis"))}>Oui, supprimer</button>
            <button type="button" className="btn secondaire petit" disabled={pending} onClick={() => setConfirmer(false)}>Annuler</button>
          </div>
        </div>
      )}
      {point.actif ? <small className="muted">« Retirer » masque {point.relie ? `le ${point.relie} sur « Nouvelle vente »` : "ce départ"} pour les prochaines ventes. Les dossiers déjà créés ne changent pas.</small>
        : <small className="muted">Retiré : il n’est plus proposé. « Remettre » le propose de nouveau selon son état.</small>}
      {retour && <p className={retour.ok ? "action-protegee-info" : "error"} role={retour.ok ? "status" : "alert"}>{retour.message}</p>}
    </div>
  );
}

/** Les points de départ : les sept choix de « Où en est le dossier ? », les brouillons qu'ils suivent, et les vôtres. */
export function PointsDepart({ points, parcours, choix, publies, vues, vueInitiale, reglagesFins, nbAFormer, erreur, depuis }: {
  points: PointSaisi[]; parcours: ParcoursDepart[]; choix: ChoixVue[];
  /** Vos départs publiés que l'opticien voit sous « J'ai déjà commencé dans mon logiciel », dans son ordre. */
  publies: { id: string; numero: number; label: string }[];
  /** Rubriques calculées sur le serveur, en lecture seule. */
  vues: Record<Exclude<Vue, "choix">, ReactNode>; vueInitiale: Vue;
  /** « Nouvelle vente » sait lire « Facultatif » et « Requis si… » sans bloquer la vente. */
  reglagesFins: boolean; nbAFormer: number; erreur: boolean;
  /** Arrivée depuis un parcours ou une action : Miya remplit le point de départ toute seule. */
  depuis: { parcours: string; debut: number } | null;
}) {
  const racine = useRef<HTMLDivElement>(null);
  const [haut, setHaut] = useState(0);
  const [onglet, setOnglet] = useState<Vue>(vueInitiale);
  const [sel, setSel] = useState<string>(depuis ? NOUVEAU : `c:${choix[0]?.id ?? ""}`);
  const [edition, setEdition] = useState(Boolean(depuis));
  useLayoutEffect(() => {
    const mesurer = () => setHaut(Math.max(0, Math.round((racine.current?.getBoundingClientRect().top ?? 0) + window.scrollY)));
    mesurer();
    if (window.location.hash === "#formation") setOnglet("magasin");
    if (window.location.hash === "#nouveau") { setOnglet("choix"); setSel(NOUVEAU); setEdition(true); }
    window.addEventListener("resize", mesurer);
    return () => window.removeEventListener("resize", mesurer);
  }, []);
  const vide = (): PointSaisi => ({ id: NOUVEAU, nom: "", description: "", objectif: "", requis: [], documents: [], deja_realise: "", processus_id: parcours[0]?.id ?? "", position: points.length, contexte: "tous", actif: true, publie: false, magasins: [], condition: null, etape_entree: null });
  const rempli = (pc: ParcoursDepart, debut: number): PointSaisi => {
    const propose = proposer(pc, debut);
    return { ...vide(), nom: nomPropose(pc, debut), processus_id: pc.id, deja_realise: texteDejaFait(pc.actions, debut), ...propose, reglages: niveauxDe({ ...propose, reglages: undefined }) };
  };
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
  const leChoix = sel.startsWith("c:") ? choix.find((c) => `c:${c.id}` === sel) : undefined;
  const base = sel === NOUVEAU ? vide() : points.find((p) => p.id === sel);
  const p = base ? brouillons[sel] ?? base : undefined;
  const maj = (x: Partial<PointSaisi>) => p && setBrouillons({ ...brouillons, [sel]: { ...p, ...x } });
  const leParcours = parcours.find((x) => x.id === p?.processus_id);
  const actions = leParcours?.actions ?? [];
  const repere = repereDepart(p?.deja_realise ?? "", actions);
  const debut = repere.debut ?? 0;
  const libre = texteLibre(p?.deja_realise ?? "");
  const etat = !p ? "" : !p.actif ? "retire" : p.publie ? "visible" : "brouillon";
  const niveaux = p ? niveauxDe(p) : {};
  // « Facultatif » et « Requis si… » ne sont enregistrés que si le départ a une condition, ou si « Nouvelle vente » sait les lire.
  const finsPossibles = reglagesFins || Boolean(p?.condition);
  const fixerNiveau = (cle: string, niveau: Niveau, si?: string) => {
    if (!p) return;
    setCorrige(true);
    const r: Reglages = { ...niveaux, [cle]: niveau === "requis_si" ? { niveau, si: (si ?? niveaux[cle]?.si ?? "lunettes") as keyof typeof CONDITIONS_VENTE } : { niveau } };
    maj({ reglages: r, requis: requisDe(r, "info"), documents: requisDe(r, "doc") });
  };
  // Tous les champs et pièces présentés : les quatre informations, les six documents, et ce que le départ demande déjà en plus.
  const lignesChamps: { cle: string; nom: string }[] = [
    ...INFOS.map(([cle, nom]) => ({ cle: cleChamp("info", cle), nom })),
    ...Object.keys(niveaux).filter((cle) => cle.startsWith("info:") && !INFOS.some(([x]) => cleChamp("info", x) === cle)).map((cle) => ({ cle, nom: cle.slice(5) })),
  ];
  const lignesPieces: { cle: string; nom: string }[] = [
    ...DOCS_DEPART.map((d) => ({ cle: cleChamp("doc", d), nom: d })),
    ...Object.keys(niveaux).filter((cle) => cle.startsWith("doc:") && !DOCS_DEPART.some((d) => cleChamp("doc", d) === cle)).map((cle) => ({ cle, nom: cle.slice(4) })),
  ];
  const presentes = Object.fromEntries([...lignesChamps, ...lignesPieces].map(({ cle }) => [cle, niveaux[cle] ?? { niveau: "cache" as const }]));
  // Sur un écran étroit, le détail est sous la liste : on l'amène à l'écran.
  const montrerDetail = () => requestAnimationFrame(() => {
    if (window.matchMedia("(max-width: 980px)").matches) racine.current?.querySelector(".pd-cols > :nth-child(2)")?.scrollIntoView({ block: "start", behavior: "smooth" });
  });
  const choisir = (id: string) => { setSel(id); setEdition(false); montrerDetail(); };
  const autres = points.filter((x) => !x.relie);
  const parId = (id: string) => points.find((x) => x.id === id);

  const ligneNiveau = ({ cle, nom }: { cle: string; nom: string }) => {
    const n = presentes[cle];
    return (
      <div key={cle} className="pt-niveau">
        <span>{nom}</span>
        <select aria-label={`Niveau pour ${nom}`} value={n.niveau} onChange={(e) => fixerNiveau(cle, e.target.value as Niveau)}>
          {NIVEAUX.map((x) => {
            const bloque = !finsPossibles && (x.id === "facultatif" || x.id === "requis_si") && n.niveau !== x.id;
            return <option key={x.id} value={x.id} disabled={bloque}>{x.label}{bloque ? " · pas encore possible" : ""}</option>;
          })}
        </select>
        {n.niveau === "requis_si" && (
          <select aria-label={`Condition pour ${nom}`} value={n.si} onChange={(e) => fixerNiveau(cle, "requis_si", e.target.value)}>
            {Object.entries(CONDITIONS_VENTE).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        )}
      </div>
    );
  };

  const onglets: [Vue, string][] = [["choix", "Où en est le dossier ?"], ["opticien", "Voir comme l’opticien"], ["magasin", "Prêt ou pas, par magasin"], ["former", `Actions à former (${nbAFormer})`]];
  return (
    <div ref={racine} className="pa accueil-actions points-depart" style={{ height: `calc(100dvh - ${haut}px)` }}>
      <div className="pa-tete pt-tete">
        <div className="pa-fil"><Link href="/espace/admin/taches">Actions &amp; Parcours</Link> · Points de départ</div>
        <div className="pd-onglets pt-onglets" role="tablist">
          {onglets.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={onglet === id} onClick={() => setOnglet(id)}>{label}</button>)}
        </div>
      </div>
      <div className="pa-deux">
        <main className="pa-main">
          {onglet !== "choix" ? <div className="pt-rubrique">{vues[onglet]}</div> : (
            <>
              <div className="aa-intro">
                {auto && edition && p?.nom
                  ? <p className="pd-auto">Miya a rempli ce point de départ toute seule, à partir du parcours : son nom, et les pièces dont parlent les actions qui restent à faire. Relisez, puis cliquez sur « Créer ».</p>
                  : <p className="muted">Les sept réponses de l’opticien à « Où en est le dossier ? », dans l’ordre où il les voit. Chacune dit ce que Miya récupère, le parcours qu’elle suit et ce qui se passe vraiment.</p>}
                {erreur && <p role="alert" className="error">Les points de départ ne sont pas disponibles pour le moment.</p>}
              </div>
              <div className="aa-cols pd-cols">
                <section className="aa-col" aria-labelledby="pd-liste">
                  <div className="aa-colt"><h2 id="pd-liste">Où en est le dossier ?</h2></div>
                  <small className="pa-sur">Sur une création</small>
                  <ul>{choix.filter((c) => c.groupe === "creation").map((c) => <LigneChoix key={c.id} c={c} actif={sel === `c:${c.id}`} onClick={() => choisir(`c:${c.id}`)} />)}</ul>
                  <small className="pa-sur">J’ai déjà commencé dans mon logiciel</small>
                  <ul>{choix.filter((c) => c.groupe !== "creation").map((c) => <LigneChoix key={c.id} c={c} actif={sel === `c:${c.id}`} onClick={() => choisir(`c:${c.id}`)} />)}
                    {publies.map((x) => (
                      <li key={x.id}><button type="button" className="aa-parc" aria-pressed={sel === x.id} onClick={() => choisir(x.id)}>
                        <span className="aa-rang">{x.numero}</span>
                        <span className="aa-nom"><strong>{x.label}</strong><small>Votre départ publié · {LIBELLE_ETAT.preparation}</small></span>
                      </button></li>
                    ))}</ul>
                  <small className="pa-sur">Vos autres départs</small>
                  <ul>
                    {autres.map((x) => (
                      <li key={x.id}><button type="button" className={`aa-parc${x.actif ? "" : " eteint"}`} aria-pressed={sel === x.id} onClick={() => choisir(x.id)}>
                        <span className="aa-nom"><strong>{x.nom}</strong><small>{etatPoint(x)} · {parcours.find((y) => y.id === x.processus_id)?.titre ?? "parcours introuvable"}</small></span>
                      </button></li>
                    ))}
                    <li><button type="button" className="aa-parc pd-plus" aria-pressed={sel === NOUVEAU} onClick={() => { setSel(NOUVEAU); setEdition(true); montrerDetail(); if (!brouillons[NOUVEAU] && parcours[0]) { setCorrige(false); reproposer(parcours[0], 0); } }}>+ Nouveau point de départ</button></li>
                  </ul>
                </section>

                {leChoix ? (
                  <section className="aa-col pt-detail" aria-labelledby="pt-choix">
                    <div className="aa-colt"><h2 id="pt-choix"><span className="pd-num">{leChoix.numero}</span>{leChoix.label}</h2>
                      <span className="chip">{leChoix.origine ? "Départ d’origine · lecture seule" : "Suit un brouillon relié"}</span></div>
                    {leChoix.raisons.length > 0 && <p className="pt-alerte">{leChoix.disponible ? "En partie proposé" : "Pas proposé"} dans « Nouvelle vente » : {leChoix.raisons.join(" ; ")}.</p>}
                    <dl className="pt-def">
                      <dt>Aide affichée à l’opticien</dt><dd>{leChoix.aide}</dd>
                      <dt>Ce que Miya ne fait jamais</dt><dd>{leChoix.garde}</dd>
                    </dl>
                    {leChoix.variantes.map((v) => {
                      const b = v.brouillon && parId(v.brouillon.id);
                      return (
                        <div key={v.cle || "seul"} className="pt-variante">
                          <div className="pt-variante-tete">{v.quand ? <strong>{v.quand}</strong> : <strong>Ce que Miya lance</strong>}<span className={`chip ${v.etat === "mission" ? "succes" : v.etat === "preparation" ? "attention" : "danger"}`}>{LIBELLE_ETAT[v.etat]}</span></div>
                          {v.avant && <p>Dérogation à obtenir d’abord, depuis le dossier : <Link href={`/espace/admin/taches/${v.avant.id}`}>{v.avant.titre}</Link></p>}
                          <p>Parcours relié : {v.parcours ? <><Link href={`/espace/admin/taches/${v.parcours.id}`}>{v.parcours.titre}</Link>{v.parcours.publie ? "" : " (pas encore mis en service)"}</> : <em>aucun</em>}</p>
                          {v.brouillon && (b
                            ? <p>Brouillon utilisé : <button type="button" className="link" onClick={() => choisir(b.id)}>{b.nom}</button> <small className="muted">({etatPoint(b)})</small></p>
                            : <p className="pt-alerte">Le brouillon relié à ce choix est introuvable dans votre catalogue.</p>)}
                          {v.commence !== undefined && <p>Miya commence à : {v.commence ?? <em>début du parcours, chaque action vérifiée avant d’être faite</em>}</p>}
                          {v.etape && <p>Étape du dossier à la création : {v.etape}</p>}
                          <small className="muted">{v.raison}</small>
                          {v.consignes.length > 0 && <details><summary>Garde-fous écrits au robot</summary><ul>{v.consignes.map((x) => <li key={x}>{x}</li>)}</ul></details>}
                        </div>
                      );
                    })}
                    <Link className="pd-lien" href={`/espace/admin/taches/points-de-depart?vue=opticien&choix=${leChoix.id}`}>Voir comme l’opticien</Link>
                  </section>
                ) : p && !edition && sel !== NOUVEAU ? (
                  <section className="aa-col pt-detail" aria-labelledby="pt-point">
                    <div className="aa-colt"><h2 id="pt-point">{p.nom}</h2><span className="chip">{etatPoint(p)}</span></div>
                    {p.relie && <p className="pt-relie">Sert au {p.relie}. Les opticiens ne voient pas ce brouillon : ils voient le choix.</p>}
                    <dl className="pt-def">
                      {p.description && <><dt>Aide courte</dt><dd>{p.description}</dd></>}
                      <dt>Emplacement</dt><dd>{libelleEmplacement(p.contexte)}</dd>
                      <dt>Parcours</dt><dd>{leParcours ? <Link href={`/espace/admin/taches/${leParcours.id}`}>{leParcours.titre}</Link> : "introuvable"}</dd>
                      <dt>Miya commence à</dt><dd>{actions[debut] ?? "—"}</dd>
                      {p.etape_entree && <><dt>Étape du dossier à la création</dt><dd>{ETAPE_LIBELLE[p.etape_entree] ?? p.etape_entree}</dd></>}
                      <dt>Champs et pièces demandés</dt>
                      <dd>{Object.entries(niveaux).filter(([, n]) => n.niveau !== "cache").map(([cle, n]) => `${cle.slice(cle.indexOf(":") + 1)} · ${NIVEAUX.find((x) => x.id === n.niveau)?.label}${n.si ? ` ${CONDITIONS_VENTE[n.si]}` : ""}`).join(" ; ") || "Rien de plus que « Nouvelle vente »"}</dd>
                    </dl>
                    {p.publie && p.actif && !p.relie && <Link className="pd-lien" href={`/espace/admin/taches/points-de-depart?vue=opticien&choix=point:${p.id}`}>Voir comme l’opticien</Link>}
                    <Gestion key={p.id} point={p} modifier={() => { setEdition(true); montrerDetail(); }} choisir={choisir} />
                  </section>
                ) : p ? (
                  <FormulaireActionProtegee key={sel} action={enregistrerPointDepart.bind(null, sel === NOUVEAU ? null : sel)} libelle={sel === NOUVEAU ? "Créer le point de départ" : "Enregistrer"} attente="Enregistrement…" className="pd-form">
                    <section className="aa-col" aria-labelledby="pd-avoir">
                      <div className="aa-colt"><h2 id="pd-avoir"><span className="pd-num">2</span>Ce qu’il faut avoir</h2>
                        {sel !== NOUVEAU && <button type="button" className="link pt-fermer" onClick={() => setEdition(false)}>Fermer</button>}</div>
                      {p.relie && <p className="pt-relie">Sert au {p.relie}. « Nouvelle vente » en lit le libellé, l’aide, l’emplacement, les niveaux, le parcours, l’action de reprise, le texte « déjà fait » et l’étape.</p>}
                      <label>Libellé<input name="nom" required maxLength={120} value={p.nom} onChange={(e) => { setCorrige(true); maj({ nom: e.target.value }); }} placeholder="Ex. Accord reçu, verres à commander" /></label>
                      <label>Aide courte<input name="description" maxLength={300} value={p.description} onChange={(e) => maj({ description: e.target.value })} placeholder="Une phrase sous le libellé (facultatif)" /></label>
                      <label>Emplacement<select name="contexte" value={p.contexte} onChange={(e) => maj({ contexte: e.target.value })}>
                        {EMPLACEMENTS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
                      </select></label>
                      <small className="pa-sur">Informations · le niveau de chacune pour cette étape</small>
                      <div className="pt-niveaux">{lignesChamps.map(ligneNiveau)}</div>
                      <small className="pa-sur">Documents</small>
                      <div className="pt-niveaux">{lignesPieces.map(ligneNiveau)}</div>
                      {!finsPossibles && <small className="muted">« Facultatif » et « Requis si… » ne peuvent pas encore être choisis : « Nouvelle vente » ne sait pas les lire sans bloquer la vente. Aujourd’hui, seuls « Caché » et « Requis pour cette étape » sont enregistrés et changent ce que l’opticien doit fournir.</small>}
                      <input type="hidden" name="reglages" value={JSON.stringify(presentes)} />
                      <textarea name="requis" hidden readOnly value={p.requis.join("\n")} />
                      <textarea name="documents" hidden readOnly value={p.documents.join("\n")} />
                      <textarea name="deja_realise" hidden readOnly value={p.deja_realise} />
                      <input type="hidden" name="objectif" value={p.objectif} /><input type="hidden" name="processus" value={p.processus_id} />
                      <input type="hidden" name="position" value={p.position} />
                      <input type="hidden" name="condition_champ" value={p.condition?.champ ?? ""} /><input type="hidden" name="condition_valeur" value={p.condition?.valeur ?? ""} />
                      {p.magasins.map((m) => <input key={m} type="hidden" name="magasins" value={m} />)}
                      {p.actif && <input type="hidden" name="actif" value="1" />}{p.publie && <input type="hidden" name="publie" value="1" />}
                    </section>
                    <section className="aa-col" aria-labelledby="pd-suite">
                      <div className="aa-colt"><h2 id="pd-suite"><span className="pd-num">3</span>Le parcours, et où Miya reprend</h2></div>
                      <div className="pd-parc"><span>Parcours</span>
                        <select aria-label="Parcours que Miya suit" value={p.processus_id} onChange={(e) => (auto ? reproposer(parcours.find((x) => x.id === e.target.value), 0) : maj({ processus_id: e.target.value, deja_realise: libre }))}>
                          {parcours.map((x) => <option key={x.id} value={x.id}>{x.titre}</option>)}
                        </select>
                      </div>
                      <p className="muted aa-cs">Cliquez sur l’action de reprise : celle où Miya commence. Celles d’avant sont « déjà faites ».</p>
                      <ol className="pd-actions">{actions.map((a, i) => (
                        <li key={i} className={i < debut ? "fait" : i === debut ? "ici" : ""}>
                          <button type="button" aria-pressed={repere.debut === i} onClick={() => (auto ? reproposer(leParcours, i) : maj({ deja_realise: texteDejaFait(actions, i, libre) }))}><span>{i + 1}</span><em>{a}</em><small>{repere.debut === null ? "" : i < debut ? "déjà fait" : i === debut ? "Miya commence ici" : "ensuite"}</small></button>
                        </li>
                      ))}</ol>
                      {!actions.length && <p className="muted">Ce parcours n’a pas encore d’action.</p>}
                      {repere.orpheline && <p className="pt-alerte">La phrase « Miya commence à … » enregistrée ne cite aucune action de ce parcours : Miya ne saura pas où commencer. Cliquez sur l’action de reprise.</p>}
                      {actions.length > 0 && repere.debut === null && !repere.orpheline && <p className="muted">Aucune action de reprise choisie : Miya part du début du parcours et vérifie chaque action avant de la faire.</p>}
                      <label>Ce que le magasin a déjà fait (en plus des actions ci-dessus)
                        <textarea rows={3} maxLength={1200} value={libre} placeholder="Ex. La demande a été envoyée depuis le logiciel ; la référence est sur la fiche du client."
                          onChange={(e) => maj({ deja_realise: composerDejaRealise(e.target.value, actions, repere.debut) })} /></label>
                      {p.deja_realise && <p className="pt-phrase"><strong>Lu par Miya au lancement :</strong> {p.deja_realise}</p>}
                      {leParcours && <Link href={`/espace/admin/taches/${leParcours.id}`} className="pd-lien">Ouvrir le parcours « {leParcours.titre} »</Link>}
                      <label>Étape du dossier à la création<select name="etape_entree" value={p.etape_entree ?? ""} onChange={(e) => maj({ etape_entree: e.target.value || null })}>
                        <option value="">Celle que prévoit le parcours</option>
                        {ETAPES_DEPART_CONFIGURATION.map((x) => <option key={x} value={x}>{ETAPE_LIBELLE[x] ?? x}</option>)}
                      </select></label>
                      <small className="muted">Sans réglage, le dossier est rangé selon la réponse de l’opticien à « Où en est le dossier ? ».</small>
                      <label className="pd-etat">Où il en est
                        <select value={etat} onChange={(e) => maj({ actif: e.target.value !== "retire", publie: e.target.value === "visible" })}>
                          <option value="brouillon">Brouillon · les opticiens ne le voient pas</option>
                          <option value="visible" disabled={!leParcours?.publie || Boolean(p.relie)}>Visible par les opticiens{p.relie ? " · ce brouillon passe par son choix" : leParcours?.publie ? "" : " · mettez d’abord le parcours en service"}</option>
                          <option value="retire">Retiré</option>
                        </select>
                      </label>
                    </section>
                  </FormulaireActionProtegee>
                ) : <section className="aa-col"><p className="muted">Choisissez un choix ou un départ à gauche.</p></section>}
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function LigneChoix({ c, actif, onClick }: { c: ChoixVue; actif: boolean; onClick: () => void }) {
  const etats = [...new Set(c.variantes.map((v) => v.etat))];
  return (
    <li><button type="button" className="aa-parc" aria-pressed={actif} onClick={onClick}>
      <span className="aa-rang">{c.numero}</span>
      <span className="aa-nom"><strong>{c.label}</strong><small>{!c.disponible ? "Pas proposé à ce magasin" : etats.length === 1 ? LIBELLE_ETAT[etats[0]] : "Selon le cas"}{c.origine ? " · lecture seule" : ""}</small></span>
    </button></li>
  );
}
