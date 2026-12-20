"use client";

import { LoaderCircle, Plus, Upload, X } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { COUVERTURES, RESPONSABLES_VERRES, TYPES_PIECE_VENTE } from "@/lib/vente";
import { bilanLot, controlerLot, EQUIPEMENTS_LOT, formulaireDeLigne, lignesAEnvoyer, MAX_LIGNES_LOT, type LigneLot, type ResultatLigne } from "@/lib/vente-lot";
import { typePieceDevine } from "@/lib/vente-formulaire";
import { lancerVente } from "../actions";
import { ChampVente } from "./ChampVente";
import type { DonneesVente } from "./FormulaireVente";

const nouvelleLigne = (numero: number): LigneLot => ({ id: crypto.randomUUID(), numero, beneficiaire: "", equipement: "Lunettes", mutuelle: "", plateforme: "", pieces: [] });
const I = { size: 18, strokeWidth: 1.75, "aria-hidden": true } as const;
const MODES_LOT = [
  { id: "brouillon", label: "Enregistrer les dossiers prêts en brouillon", classe: "secondaire" },
  { id: "preparer", label: "Préparer sans envoyer", classe: "secondaire" },
  { id: "confier", label: "Confier à Miya les dossiers prêts", classe: "primaire" },
] as const;

/**
 * Mode « Plusieurs dossiers » : une ligne par dossier, chacune devient sa propre vente (son identifiant, ses pièces,
 * sa mutuelle). Les lignes partent une par une ; une ligne à compléter ou en erreur ne retient pas les autres, et un
 * second envoi ne recrée jamais une ligne déjà créée (le serveur retrouve son dossier par son identifiant).
 */
export function PlusieursDossiers({ donnees }: { donnees: DonneesVente }) {
  const { departs, habitudes: h, organismes: o } = donnees;
  const [lot] = useState(() => crypto.randomUUID());
  const [lignes, setLignes] = useState<LigneLot[]>(() => [nouvelleLigne(1)]);
  const [resultats, setResultats] = useState<Record<string, ResultatLigne>>({});
  const [enCours, setEnCours] = useState<string | null>(null);
  const [choix, setChoix] = useState("pec");
  const [commandePartie, setCommandePartie] = useState("");
  const [couverture, setCouverture] = useState<string>(h.couverture);
  const [responsable, setResponsable] = useState<string>(h.responsable);
  const envoi = useRef(false);
  const etats = new Map(controlerLot(lignes).map((e) => [e.numero, e]));
  const disponibles = departs.filter((d) => d.disponible);
  const bilan = bilanLot(Object.values(resultats));
  const prets = lignesAEnvoyer(lignes, resultats).length;

  const modifier = (id: string, m: Partial<LigneLot>) => setLignes((l) => l.map((x) => (x.id === id ? { ...x, ...m } : x)));
  const ajouterLigne = () => setLignes((l) => l.length >= MAX_LIGNES_LOT ? l : [...l, nouvelleLigne(Math.max(0, ...l.map((x) => x.numero)) + 1)]);

  async function envoyer(mode: string) {
    if (envoi.current) return; // double clic : un seul envoi à la fois
    envoi.current = true;
    const commun: Record<string, string> = {
      mode, choix, couverture, responsable_verres: responsable, commande_partie: choix === "commande" ? commandePartie : "",
      paire_ordonnance_transition: "Non", paire_ordonnance_antireflet: "Classique",
    };
    try {
      for (const ligne of lignesAEnvoyer(lignes, resultats)) {
        setEnCours(ligne.id);
        let r: ResultatLigne;
        try {
          const rep = await lancerVente(null, formulaireDeLigne(commun, ligne, lot));
          r = rep?.ligne ?? { numero: ligne.numero, venteId: ligne.id, etat: "erreur", message: rep?.erreur ?? "Réponse inattendue : renvoyez cette ligne." };
        } catch {
          r = { numero: ligne.numero, venteId: ligne.id, etat: "erreur", message: "Connexion interrompue : renvoyez cette ligne, elle ne sera pas créée deux fois." };
        }
        setResultats((avant) => ({ ...avant, [ligne.id]: r }));
      }
    } finally {
      setEnCours(null);
      envoi.current = false;
    }
  }

  return (
    <div className="stack vente-lot">
      <section className="carte vente-section">
        <h2>Réglages communs au lot</h2>
        <p className="vente-aide">Une ligne par dossier : le bénéficiaire, les pièces, la mutuelle et la plateforme d’une ligne ne passent jamais à une autre. Les autres réglages suivent les habitudes du magasin.</p>
        <div className="champs-2">
          <ChampVente id="lot.choix">
            <select value={choix} onChange={(e) => setChoix(e.target.value)}>
              {disponibles.map((d) => <option key={d.id} value={d.id}>{d.numero}. {d.label}</option>)}
            </select>
          </ChampVente>
          {choix === "commande" && <ChampVente id="lot.commande_partie">
            <select value={commandePartie} onChange={(e) => setCommandePartie(e.target.value)}>
              <option value="">Je ne sais pas</option><option value="oui">Oui</option><option value="non">Non</option>
            </select>
          </ChampVente>}
          <ChampVente id="lot.couverture" habitude={h.reprises.includes("couverture") ? (couverture === h.couverture ? "reprise" : "exception") : null}>
            <select value={couverture} onChange={(e) => setCouverture(e.target.value)}>{COUVERTURES.map((c) => <option key={c}>{c}</option>)}</select>
          </ChampVente>
          <ChampVente id="lot.responsable" aide="Pour les lignes lunettes."
            habitude={h.reprises.includes("responsable") ? (responsable === h.responsable ? "reprise" : "exception") : null}>
            <select value={responsable} onChange={(e) => setResponsable(e.target.value)}>{RESPONSABLES_VERRES.map((r) => <option key={r}>{r}</option>)}</select>
          </ChampVente>
        </div>
      </section>

      <section className="carte vente-section">
        <div className="vente-lot-tete">
          <h2>Une ligne par dossier</h2>
          <span className="chip">{lignes.length} ligne(s) · {prets} prête(s) à partir</span>
        </div>
        <datalist id="lot-mutuelles">{o.mutuelles.map((m) => <option key={m.nom} value={m.nom} />)}</datalist>
        <ol className="vente-lot-lignes">
          {lignes.map((l) => {
            const r = resultats[l.id], e = etats.get(l.numero), cree = !!r?.dossierId;
            return <li key={l.id} className="vente-lot-ligne" data-ligne={l.numero}>
              <div className="vente-lot-num" aria-label={`Dossier ${l.numero}`}>{l.numero}</div>
              <fieldset className="vente-lot-champs" disabled={cree || enCours === l.id}>
                <legend className="sr-only">Dossier {l.numero}</legend>
                <ChampVente id="lot.beneficiaire" aide={null}>
                  <input value={l.beneficiaire} placeholder="NOM Prénom" autoComplete="off" onChange={(ev) => modifier(l.id, { beneficiaire: ev.target.value })} />
                </ChampVente>
                <ChampVente id="lot.equipement">
                  <select value={l.equipement} onChange={(ev) => modifier(l.id, { equipement: ev.target.value as LigneLot["equipement"] })}>
                    {EQUIPEMENTS_LOT.map((t) => <option key={t}>{t}</option>)}
                  </select>
                </ChampVente>
                <ChampVente id="lot.mutuelle">
                  <input value={l.mutuelle} list="lot-mutuelles" autoComplete="off" onChange={(ev) => {
                    const m = o.mutuelles.find((x) => x.nom.toLocaleLowerCase("fr") === ev.target.value.trim().toLocaleLowerCase("fr"));
                    modifier(l.id, { mutuelle: ev.target.value, ...(m?.plateforme && !l.plateforme ? { plateforme: m.plateforme } : {}) });
                  }} />
                </ChampVente>
                <ChampVente id="lot.plateforme">
                  <select value={l.plateforme || o.inconnue} onChange={(ev) => modifier(l.id, { plateforme: ev.target.value })}>
                    <option value={o.inconnue}>Je ne sais pas / À identifier</option>
                    {o.plateformes.map((p) => <option key={p.nom} value={p.nom}>{p.nom}{p.duMagasin ? " (votre magasin)" : ""}</option>)}
                  </select>
                </ChampVente>
                <ChampVente id="lot.pieces" forme="groupe" className="vente-lot-pieces">
                  <ul className="vente-lot-fichiers">
                    {l.pieces.map((p, i) => <li key={i}>
                      <span className="vente-lot-fichier">{p.nom}</span>
                      <select value={p.type} aria-label={`Type de ${p.nom}`}
                        onChange={(ev) => modifier(l.id, { pieces: l.pieces.map((x, j) => (j === i ? { ...x, type: ev.target.value } : x)) })}>
                        {TYPES_PIECE_VENTE.map((t) => <option key={t}>{t}</option>)}
                      </select>
                      <button type="button" className="secondary petit" aria-label={`Retirer ${p.nom}`}
                        onClick={() => modifier(l.id, { pieces: l.pieces.filter((_, j) => j !== i) })}><X {...I} /></button>
                    </li>)}
                  </ul>
                  <label className="btn secondaire vente-lot-ajout">
                    <Upload {...I} />Ajouter des pièces
                    <input type="file" multiple accept="image/*,application/pdf" className="sr-only" onChange={(ev) => {
                      const fichiers = Array.from(ev.target.files ?? []);
                      ev.target.value = "";
                      let ordo = l.pieces.some((p) => p.type.startsWith("Ordonnance"));
                      const ajout = fichiers.map((f) => { const type = typePieceDevine(f.name, ordo); if (type.startsWith("Ordonnance")) ordo = true; return { fichier: f, type, nom: f.name }; });
                      modifier(l.id, { pieces: [...l.pieces, ...ajout] });
                    }} />
                  </label>
                </ChampVente>
              </fieldset>
              <div className="vente-lot-etat">
                {enCours === l.id ? <span className="chip"><LoaderCircle {...I} className="vente-spinner" /> Envoi…</span>
                  : r?.dossierId ? <>
                    <span className="chip succes">{r.etat === "deja_cree" ? "Déjà créé" : "Créé"}</span>
                    <span className="vente-aide">{r.message}</span>
                    <Link href={`/espace/dossiers/${r.dossierId}`} className="link">Voir le dossier</Link>
                    {r.missionId && <Link href={`/espace/missions/${r.missionId}`} className="link">Voir la mission</Link>}
                  </>
                  : r?.etat === "erreur" ? <><span className="chip danger">À reprendre</span><span className="vente-aide">{r.message}</span></>
                  : e?.etat === "pret" ? <span className="chip succes">Prêt</span>
                  : <><span className="chip attention">{e?.etat === "a_verifier" ? "À vérifier" : "À compléter"}</span><span className="vente-aide">{e?.motifs.join(" ; ")}</span></>}
                {!cree && enCours !== l.id && lignes.length > 1 && <button type="button" className="secondary petit" onClick={() => setLignes((x) => x.filter((y) => y.id !== l.id))}>Retirer la ligne</button>}
              </div>
            </li>;
          })}
        </ol>
        <button type="button" className="btn secondaire vente-gauche" onClick={ajouterLigne} disabled={lignes.length >= MAX_LIGNES_LOT}><Plus {...I} />Ajouter une ligne</button>
      </section>

      <section className="carte vente-section">
        <ChampVente id="lot.mode" forme="groupe" aide="Seules les lignes prêtes partent, chacune avec son propre dossier. Les autres attendent leurs précisions sans retenir le lot. Renvoyer ne recrée jamais un dossier déjà créé.">
          <div className="vente-boutons vente-boutons-3">
            {MODES_LOT.map((m) => <button key={m.id} type="button" className={`btn ${m.classe}`} disabled={!!enCours || prets === 0} onClick={() => envoyer(m.id)}>{m.label}</button>)}
          </div>
        </ChampVente>
        {Object.keys(resultats).length > 0 && <p className="vente-aide" role="status">
          {bilan.dossiers} dossier(s) créé(s), {bilan.missions} mission(s) confiée(s){bilan.erreurs ? `, ${bilan.erreurs} ligne(s) à reprendre` : ""}.
        </p>}
      </section>
    </div>
  );
}
