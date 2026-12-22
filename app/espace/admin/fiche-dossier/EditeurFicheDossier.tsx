"use client";
// Éditeur de la fiche du dossier : une rubrique à la fois (pastilles), la liste de ses champs à gauche, « Régler ce
// champ » ou « Ajouter un champ » à droite. Chaque enregistrement part aussitôt (actions.ts) ; la page se recharge.
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronUp, Plus } from "lucide-react";
import {
  SECTIONS_CHAMP, TYPES_CHAMP_DOSSIER, TYPES_DOSSIER_CHAMP, type ChampDossier, type SectionChamp, type TypeChampDossier, type TypeDossierChamp,
} from "@/lib/champs-dossier";
import { basculerChampDossier, deplacerChampDossier, enregistrerChampDossier, type Issue } from "./actions";

const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
type Brouillon = { cle?: string; nom: string; type: TypeChampDossier; options: string; section: SectionChamp; dossiers: TypeDossierChamp; consigne: string };
const vide = (section: SectionChamp): Brouillon => ({ nom: "", type: "texte", options: "", section, dossiers: "tous", consigne: "" });
const depuisChamp = (c: ChampDossier): Brouillon => ({
  cle: c.cle, nom: c.nom, type: c.type, options: c.options.join("\n"), section: c.section,
  dossiers: c.types.includes("tous") || c.types.length !== 1 ? "tous" : c.types[0], consigne: c.consigne,
});
const OU: Record<SectionChamp, string> = {
  equipement: "Onglet « Équipement » de la fiche", prise_en_charge: "Onglet « Prise en charge » de la fiche", commande: "Onglet « Équipement », partie « Commande »",
  facturation: "Onglet « Facturation » de la fiche", autre: "Vue d’ensemble, « Informations administratives »",
};
const SECTIONS = Object.keys(SECTIONS_CHAMP) as SectionChamp[];

export function EditeurFicheDossier({ champs, modifiable }: { champs: ChampDossier[]; modifiable: boolean }) {
  const router = useRouter();
  const [section, setSection] = useState<SectionChamp>("equipement");
  const [brouillon, setBrouillon] = useState<Brouillon | null>(null);
  const [message, setMessage] = useState<{ texte: string; erreur: boolean } | null>(null);
  const [enCours, lancer] = useTransition();
  const reglage = useRef<HTMLElement>(null);
  const cleOuverte = brouillon ? brouillon.cle ?? "nouveau" : "";
  // Sur téléphone, le réglage est sous la liste : il est ramené à l'écran quand on choisit un champ
  useEffect(() => {
    if (cleOuverte && window.matchMedia("(max-width: 900px)").matches) reglage.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [cleOuverte]);

  const liste = champs.filter((c) => c.section === section);
  const choisi = brouillon?.cle ? champs.find((c) => c.cle === brouillon.cle) ?? null : null;
  const agir = (f: () => Promise<Issue>, apres?: (r: Issue) => void) => lancer(async () => {
    try {
      const r = await f();
      if (r.message) setMessage({ texte: r.message, erreur: !r.ok });
      if (r.ok) { apres?.(r); router.refresh(); }
    } catch { setMessage({ texte: "L’enregistrement n’a pas marché. Réessayez dans un instant.", erreur: true }); }
  });
  const poser = (o: Partial<Brouillon>) => setBrouillon((b) => (b ? { ...b, ...o } : b));
  const ouvrir = (b: Brouillon | null) => { setBrouillon(b); setMessage(null); };

  const enregistrer = () => {
    if (!brouillon) return;
    const b = brouillon;
    agir(() => enregistrerChampDossier({
      cle: b.cle, nom: b.nom, type: b.type, options: b.options.split("\n"), section: b.section, types: [b.dossiers], consigne: b.consigne,
    }), (r) => { setSection(b.section); setBrouillon(r.cle ? { ...b, cle: r.cle } : null); });
  };

  return (
    <div className="fd">
      <nav className="fd-rubriques" aria-label="Rubriques de la fiche">
        {SECTIONS.map((s) => {
          const n = champs.filter((c) => c.section === s && c.actif).length;
          return <button key={s} type="button" className={`secondaire fd-pastille${s === section ? " actif" : ""}`} aria-pressed={s === section}
            onClick={() => { setSection(s); ouvrir(null); }}>{SECTIONS_CHAMP[s]} <span className="fd-nombre">{n}</span></button>;
        })}
      </nav>
      <div className="fd-corps">
        <section className="carte fd-liste" aria-label={`Champs de la rubrique ${SECTIONS_CHAMP[section]}`}>
          <div className="fd-liste-tete">
            <div><h2>{SECTIONS_CHAMP[section]}</h2><p className="muted">{OU[section]}</p></div>
            {modifiable && <button type="button" className="btn secondaire petit" onClick={() => ouvrir(vide(section))}><Plus {...I} />Ajouter un champ</button>}
          </div>
          {liste.length ? <ul className="fd-lignes">
            {liste.map((c, i) => (
              <li key={c.cle} className={`fd-ligne${brouillon?.cle === c.cle ? " actif" : ""}${c.actif ? "" : " masque"}`}>
                <button type="button" className="secondaire fd-choisir" onClick={() => ouvrir(depuisChamp(c))} aria-label={`Régler « ${c.nom} »`}>
                  <span className="fd-nom">{c.nom}</span>
                  <span className="fd-pastilles">
                    <span className="chip">{TYPES_CHAMP_DOSSIER[c.type]}</span>
                    {!c.types.includes("tous") && <span className="chip">{c.types.map((t) => TYPES_DOSSIER_CHAMP[t]).join(", ")}</span>}
                    {!c.actif && <span className="chip danger">masqué</span>}
                    {!c.consigne && c.actif && <span className="chip attention">sans consigne</span>}
                  </span>
                </button>
                {modifiable && <span className="fd-ordre">
                  <button type="button" className="icone-btn" disabled={enCours || i === 0} aria-label={`Monter « ${c.nom} »`} onClick={() => agir(() => deplacerChampDossier(c.cle, -1))}><ChevronUp {...I} /></button>
                  <button type="button" className="icone-btn" disabled={enCours || i === liste.length - 1} aria-label={`Descendre « ${c.nom} »`} onClick={() => agir(() => deplacerChampDossier(c.cle, 1))}><ChevronDown {...I} /></button>
                </span>}
              </li>
            ))}
          </ul> : <p className="muted">Aucun champ dans cette rubrique.</p>}
        </section>

        <section ref={reglage} className="carte fd-reglage" aria-live="polite">
          {message && <p className={message.erreur ? "error" : "fd-ok"} role={message.erreur ? "alert" : "status"}>{message.texte}</p>}
          {!brouillon ? <p className="muted">Choisissez un champ pour le régler{modifiable ? ", ou ajoutez-en un" : ""}.</p> : (
            <form className="stack" onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
              <h2>{brouillon.cle ? "Régler ce champ" : "Ajouter un champ"}</h2>
              <fieldset className="stack fd-champs" disabled={!modifiable || enCours}>
                <label className="fd-champ">Nom affiché
                  <input value={brouillon.nom} maxLength={120} required onChange={(e) => poser({ nom: e.target.value })} placeholder="Ex. N° de vente du logiciel" />
                </label>
                <div className="fd-deux">
                  <label className="fd-champ">Type de valeur
                    <select value={brouillon.type} onChange={(e) => poser({ type: e.target.value as TypeChampDossier })}>
                      {Object.entries(TYPES_CHAMP_DOSSIER).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label className="fd-champ">Rubrique
                    <select value={brouillon.section} onChange={(e) => poser({ section: e.target.value as SectionChamp })}>
                      {SECTIONS.map((s) => <option key={s} value={s}>{SECTIONS_CHAMP[s]}</option>)}
                    </select>
                  </label>
                </div>
                {brouillon.type === "choix" && <label className="fd-champ">Choix proposés <small className="muted">un par ligne</small>
                  <textarea rows={4} value={brouillon.options} onChange={(e) => poser({ options: e.target.value })} />
                </label>}
                <label className="fd-champ">Dossiers concernés
                  <select value={brouillon.dossiers} onChange={(e) => poser({ dossiers: e.target.value as TypeDossierChamp })}>
                    {Object.entries(TYPES_DOSSIER_CHAMP).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label className="fd-champ">Consigne pour Miya <small className="muted">ce qu’elle doit y noter, et où le lire</small>
                  <textarea rows={4} maxLength={1000} value={brouillon.consigne} onChange={(e) => poser({ consigne: e.target.value })}
                    placeholder="Ex. Le numéro de la vente dans le logiciel, en haut de la fiche de vente. Jamais le numéro de facture." />
                </label>
                {brouillon.cle && <p className="muted fd-cle">Repère : {brouillon.cle}. Il ne change jamais : les valeurs déjà notées restent attachées au champ, même renommé ou masqué.</p>}
              </fieldset>
              {modifiable && <div className="row fd-actions">
                <button type="submit" className="btn primaire" disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</button>
                {choisi && <button type="button" className="btn secondaire" disabled={enCours}
                  onClick={() => agir(() => basculerChampDossier(choisi.cle, !choisi.actif))}>{choisi.actif ? "Masquer ce champ" : "Remettre sur la fiche"}</button>}
                <button type="button" className="btn fantome" disabled={enCours} onClick={() => ouvrir(null)}>Fermer</button>
              </div>}
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
