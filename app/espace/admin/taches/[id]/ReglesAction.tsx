"use client";

import { useRef, useState } from "react";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { SUJETS, type Regles } from "@/lib/versions-action";
import { SECTIONS_CHAMP } from "@/lib/champs-dossier";
import { ajouterLigne, champsCites, regleNoterChamp, type ChampPropose } from "@/lib/regles-champs";
import { enregistrerRegles } from "./versions-actions";
import "./regles-champs.css";

/**
 * « Noter dans le champ… » : la créatrice choisit un champ de la fiche du dossier, la règle s'ajoute au sujet affiché
 * avec le nom et la clé du champ (celle de l'outil noter_dossier de Miya) ; elle la complète. Hors du <label> du sujet.
 */
function NoterDansChamp({ champs, texte, ajouter }: { champs: ChampPropose[]; texte: string; ajouter: (ligne: string) => void }) {
  const [cle, setCle] = useState("");
  if (!champs.length) return null;
  const choisi = champs.find((c) => c.cle === cle);
  const cites = champsCites(texte, champs);
  const rubriques = Object.entries(SECTIONS_CHAMP).map(([id, nom]) => ({ id, nom, champs: champs.filter((c) => c.section === id) })).filter((r) => r.champs.length);
  return <div className="regles-champ">
    <div className="regles-champ-ligne">
      <label className="regles-champ-choix">Noter dans le champ…
        <select value={cle} onChange={(e) => setCle(e.target.value)} aria-describedby="regles-champ-aide">
          <option value="">Choisir un champ</option>
          {rubriques.map((r) => <optgroup key={r.id} label={r.nom}>{r.champs.map((c) => <option key={c.cle} value={c.cle}>{c.nom}</option>)}</optgroup>)}
        </select>
      </label>
      <button type="button" className="btn secondaire" disabled={!choisi} onClick={() => { if (choisi) { ajouter(regleNoterChamp(choisi)); setCle(""); } }}>Ajouter la règle</button>
    </div>
    <small id="regles-champ-aide" className="muted">{choisi?.consigne ? `Ce que Miya sait déjà de ce champ : ${choisi.consigne} ` : ""}La règle s’ajoute à ce sujet : complétez-la (où lire la valeur, quand la noter). Miya la note dans la fiche du dossier.</small>
    {cites.length > 0 && <p className="regles-champ-cites">Champs cités dans ce sujet : {cites.map((c) => c.nom).join(", ")}.</p>}
  </div>;
}

/** Temps 3 : un sujet à la fois, comme un formulaire. Miya a déjà rempli ce qui était écrit ; le reste, elle le demandera. */
export function ReglesAction({ id, regles, proposees, validees, champs = [] }: {
  id: string; regles: Regles; proposees: Regles; validees: boolean;
  /** Les champs de la fiche du dossier (« Noter dans le champ… »). */
  champs?: ChampPropose[];
}) {
  const enregistrees = Object.keys(regles).length > 0;
  const depart = Object.fromEntries(SUJETS.map((s) => [s.id, (enregistrees ? regles[s.id] ?? [] : proposees[s.id] ?? []).join("\n")]));
  const [textes, setTextes] = useState<Record<string, string>>(depart);
  const [vu, setVu] = useState<string>(SUJETS.find((s) => depart[s.id])?.id ?? SUJETS[0].id);
  const compte = (id: string) => textes[id].split("\n").filter((l) => l.trim()).length;
  const rang = SUJETS.findIndex((s) => s.id === vu);
  const zones = useRef<Record<string, HTMLTextAreaElement | null>>({});
  // La règle s'ajoute à la fin du sujet affiché ; le curseur s'y place pour la compléter
  const ajouter = (ligne: string) => {
    const nouveau = ajouterLigne(textes[vu], ligne);
    setTextes({ ...textes, [vu]: nouveau });
    requestAnimationFrame(() => { const z = zones.current[vu]; if (z) { z.focus(); z.setSelectionRange(nouveau.length, nouveau.length); } });
  };
  return (
    <FormulaireActionProtegee action={enregistrerRegles.bind(null, id)} libelle="Enregistrer et valider les règles" attente="Enregistrement…" className="regles-form">
      <input type="hidden" name="valider" value="1" />
      <div className="regles-deux">
        <ul className="regles-menu">
          {SUJETS.map((s) => {
            const n = compte(s.id);
            const relire = n > 0 && (!validees || textes[s.id] !== depart[s.id] || !enregistrees);
            return (
              <li key={s.id}>
                <button type="button" className={`regles-item ${n ? (relire ? "relire" : "ok") : ""}`} aria-pressed={vu === s.id} onClick={() => setVu(s.id)}>
                  <strong>{s.nom}</strong><small>{n ? `${n} règle${n > 1 ? "s" : ""}${relire ? " à relire" : ""}` : "Miya demandera"}</small>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="regles-ecran">
          {SUJETS.map((s) => (
            <label key={s.id} hidden={vu !== s.id} className="regles-sujet">
              <span className="regles-q">{s.nom}</span>
              <small className="muted">{s.aide}{!enregistrees && depart[s.id] ? " Miya a rangé ici ce qui était déjà écrit dans les étapes : relisez." : ""}</small>
              <textarea ref={(z) => { zones.current[s.id] = z; }} name={s.id} rows={6} value={textes[s.id]} onChange={(e) => setTextes({ ...textes, [s.id]: e.target.value })}
                placeholder="Rien à écrire : Miya posera la question le jour où elle en a besoin. Sinon, une règle par ligne." />
            </label>
          ))}
          <NoterDansChamp champs={champs} texte={textes[vu]} ajouter={ajouter} />
          <div className="actions-ligne">
            <button type="button" className="btn fantome petit" disabled={rang <= 0} onClick={() => setVu(SUJETS[rang - 1].id)}>← Sujet d’avant</button>
            <small className="muted">Sujet {rang + 1} sur {SUJETS.length}</small>
            <button type="button" className="btn fantome petit" disabled={rang >= SUJETS.length - 1} onClick={() => setVu(SUJETS[rang + 1].id)}>Sujet suivant →</button>
          </div>
        </div>
      </div>
    </FormulaireActionProtegee>
  );
}
