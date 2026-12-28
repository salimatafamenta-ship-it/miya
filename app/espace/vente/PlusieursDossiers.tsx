"use client";

import { LoaderCircle, Plus, Upload, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ANTIREFLETS, COULEURS_TRANSITION, COUVERTURES, RESPONSABLES_VERRES, TYPES_PIECE_VENTE, lireVente } from "@/lib/vente";
import { bilanLot, controlerLot, EQUIPEMENTS_LOT, formulaireDeLigne, lignesAEnvoyer, MAX_LIGNES_LOT, type ExigencesLigne, type LigneLot, type ResultatLigne } from "@/lib/vente-lot";
import { reglagesDuChoix } from "@/lib/departs";
import { exigencesPoints, facultativesPoints } from "@/lib/points-depart";
import { typePieceDevine } from "@/lib/vente-formulaire";
import { ChoixMutuelle } from "@/components/ChoixMutuelle";
import { alleger } from "@/components/PiecesJointes";
import { poidsEnvoi } from "@/lib/envoi-formulaire";
import { envoyerLesLourdsAPart, messageApresEchec } from "@/lib/envoi-navigateur";
import { LienReconnexion } from "@/components/LienReconnexion";
import { mutuelleDeLaListe } from "@/lib/mutuelles-liste";
import { pagesDeLaVente, questionsDuLot, questionsSansReponse, questionVisible } from "@/lib/formulaire-vente";
import { lancerVente } from "../actions";
import { ChampVente } from "./ChampVente";
import { useVenteReglee } from "./contexte-vente";
import { ChampAjoute } from "./QuestionsAjoutees";
import type { LotPrerempli } from "./contexte-conversation";
import type { DonneesVente } from "./FormulaireVente";

const cle = (s: string) => s.trim().toLocaleLowerCase("fr").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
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
 * `initial` (mode « Conversation avec Miya ») : une ligne par client compris, avec ses seules valeurs et ses seules pièces.
 * Si Miya n'a pas compris un même point pour tous, « Où en sont ces dossiers ? » reste à choisir : rien ne part avant.
 */
export function PlusieursDossiers({ donnees, initial = null }: { donnees: DonneesVente; initial?: LotPrerempli | null }) {
  const { departs, habitudes: h, organismes: o, apercu = false } = donnees;
  const [lot] = useState(() => crypto.randomUUID());
  // Un nom lu par Miya (« mgen ») prend l'écriture de la liste (« MGEN ») pour y être choisi ; un nom hors liste reste tel quel
  const [lignes, setLignes] = useState<LigneLot[]>(() => (initial?.lignes.length
    ? initial.lignes.map((l) => ({ ...l, mutuelle: mutuelleDeLaListe(l.mutuelle ?? "", o.mutuelles)?.nom ?? l.mutuelle }))
    : [nouvelleLigne(1)]));
  const [resultats, setResultats] = useState<Record<string, ResultatLigne>>({});
  const [enCours, setEnCours] = useState<string | null>(null);
  // Un clic sur un bouton d'envoi alors que rien ne peut partir : ce qui manque est dit sous les boutons (au lieu de
  // boutons grisés sans explication), et suit la saisie jusqu'à ce que ce soit corrigé
  const [clicBloque, setClicBloque] = useState(false);
  // La page est prête une fois chargée dans le navigateur : avant, les boutons restent grisés (un clic ne ferait rien)
  const [pret, setPret] = useState(false);
  useEffect(() => setPret(true), []);
  const [choix, setChoix] = useState(() => (!initial ? "pec" : departs.some((d) => d.id === initial.choix && d.disponible) ? initial.choix : ""));
  const [commandePartie, setCommandePartie] = useState("");
  const [couverture, setCouverture] = useState<string>(h.couverture);
  const [responsable, setResponsable] = useState<string>(h.responsable);
  const [garanties, setGaranties] = useState("");
  const [apresGaranties, setApresGaranties] = useState("");
  // Traitements des verres si Miya commande : rien n'est choisi à la place de l'opticien
  const [antireflet, setAntireflet] = useState("");
  const [transition, setTransition] = useState("");
  const [couleur, setCouleur] = useState("");
  // Questions ajoutées par la créatrice : celles qui dépendent du client sur chaque ligne, les autres une fois pour le lot
  const [ajoutsCommuns, setAjoutsCommuns] = useState<Record<string, string[]>>({});
  const reglee = useVenteReglee();
  const { parLigne, communes } = questionsDuLot(reglee, choix);
  const toutes = reglee?.questions ?? [];
  const pagesLot = pagesDeLaVente(choix);
  const valeursLigne = (l: LigneLot): Record<string, string[]> => ({ ...ajoutsCommuns, ...l.ajouts });
  const visibles = (qs: typeof parLigne, valeurs: Record<string, string[]>) => qs.filter((q) => questionVisible(q, toutes, valeurs, pagesLot));
  const manqueAjouts = parLigne.length
    ? (l: LigneLot) => questionsSansReponse(parLigne, toutes, valeursLigne(l), pagesLot).map((x) => `répondez à « ${x} »`)
    : undefined;
  // Ce qui part avec une ligne : seulement les réponses des questions affichées pour ce départ
  const ajoutsEnvoyes = (l: LigneLot): Record<string, string[]> => {
    const valeurs = valeursLigne(l);
    return Object.fromEntries(visibles([...parLigne, ...communes], valeurs).filter((q) => valeurs[q.id]?.length).map((q) => [q.id, valeurs[q.id]]));
  };
  const envoi = useRef(false);
  const disponibles = departs.filter((d) => d.disponible);
  const sansTiersPayant = couverture === COUVERTURES[2];
  // Ce que le point de départ choisi exige (la même ligne que « Un dossier à la fois » et que le serveur), ligne par ligne
  const propose = departs.find((d) => d.id === choix);
  const reglages = propose ? reglagesDuChoix(propose, commandePartie) : null;
  // Les choix communs du lot, tels qu'ils partent avec chaque ligne
  const communDuLot = (mode: string): Record<string, string> => ({
    mode, choix, couverture, responsable_verres: responsable, commande_partie: choix === "commande" ? commandePartie : "",
    ...(sansTiersPayant ? { rechercher_garanties: garanties, apres_garanties: garanties === "oui" ? apresGaranties : "" } : {}),
    ...(responsable === RESPONSABLES_VERRES[0] ? { paire_ordonnance_antireflet: antireflet, paire_ordonnance_transition: transition,
      paire_ordonnance_couleur: transition === "Oui" ? couleur : "" } : {}),
  });
  // La vente de chaque ligne est lue comme le serveur la lira : une exigence « requise si » suit les vrais choix
  const exigences: ExigencesLigne | undefined = reglages
    ? (l) => exigencesPoints([reglages], lireVente(formulaireDeLigne(communDuLot(""), l, "")).vente ?? undefined)
    : undefined;
  // Le téléphone et les notes n'apparaissent sur une ligne que si le point de départ les demande (requis ou facultatifs)
  const infosDemandees = (l: LigneLot): string[] => {
    if (!reglages) return [];
    const vente = lireVente(formulaireDeLigne(communDuLot(""), l, "")).vente ?? undefined;
    return [...exigencesPoints([reglages], vente).informations, ...facultativesPoints([reglages], vente).informations];
  };
  // Même client en lunettes et en lentilles sur une plateforme réglée (La norme) : ces lignes attendent (sans règle : rien)
  const reglesMixte = donnees.reglesMixte ?? [];
  const etats = new Map(controlerLot(lignes, exigences, TYPES_PIECE_VENTE, manqueAjouts, reglesMixte).map((e) => [e.numero, e]));
  const bilan = bilanLot(Object.values(resultats));
  const prets = lignesAEnvoyer(lignes, resultats, exigences, TYPES_PIECE_VENTE, manqueAjouts, reglesMixte).length;
  const miyaCommande = responsable === RESPONSABLES_VERRES[0] && lignes.some((l) => l.equipement === "Lunettes");
  // Ce que le lot attend encore avant de partir (sinon chaque ligne reviendrait « À reprendre » sans champ pour répondre)
  const manqueCommun = [
    !choix && "choisissez « Où en sont ces dossiers ? »",
    sansTiersPayant && !garanties && "dites si Miya doit rechercher les garanties",
    sansTiersPayant && garanties === "oui" && !apresGaranties && "dites ce que Miya fait une fois les garanties obtenues",
    miyaCommande && (!antireflet || !transition) && "choisissez l’antireflet et la transition des verres que Miya commande",
    ...questionsSansReponse(communes, toutes, ajoutsCommuns, pagesLot).map((x) => `répondez à « ${x} »`),
  ].filter((x): x is string => !!x);

  const modifier = (id: string, m: Partial<LigneLot>) => setLignes((l) => l.map((x) => (x.id === id ? { ...x, ...m } : x)));
  // Le plus petit numéro libre : après des retraits, une nouvelle ligne ne dépasse jamais le plafond du lot
  const ajouterLigne = () => setLignes((l) => {
    const libre = Array.from({ length: MAX_LIGNES_LOT }, (_, i) => i + 1).find((n) => !l.some((x) => x.numero === n));
    return l.length >= MAX_LIGNES_LOT || !libre ? l : [...l, nouvelleLigne(libre)];
  });

  const aReprendre = lignes.find((l) => !resultats[l.id]?.dossierId);
  const manqueLigne = aReprendre ? (resultats[aReprendre.id]?.etat === "erreur" ? resultats[aReprendre.id]?.message : etats.get(aReprendre.numero)?.motifs.join(" ; ")) : "";
  const blocageLot = manqueCommun.length ? `Rien n’est parti : dans « Réglages communs au lot », ${manqueCommun.join(" ; ")}.`
    : prets > 0 ? ""
    : aReprendre ? `Rien n’est parti : aucune ligne n’est prête. La ligne ${aReprendre.numero} (encadrée)${manqueLigne ? ` attend : ${manqueLigne}` : " est à compléter"}. Complétez-la, puis cliquez de nouveau.`
    : "Toutes les lignes sont déjà créées : ajoutez une ligne pour un autre dossier.";
  /** Un clic sur un bouton d'envoi : ce qui manque est dit près des boutons et la ligne ou les réglages en cause sont encadrés ; sinon les lignes prêtes partent. */
  function cliquer(mode: string) {
    if (blocageLot) {
      setClicBloque(true);
      const ou = manqueCommun.length ? document.querySelector(".vente-lot-communs") : aReprendre ? document.querySelector(`[data-ligne="${aReprendre.numero}"]`) : null;
      ou?.scrollIntoView({ block: "nearest" });
      return;
    }
    setClicBloque(false);
    void envoyer(mode);
  }

  async function envoyer(mode: string) {
    if (envoi.current || manqueCommun.length || apercu) return; // double clic : un seul envoi à la fois
    envoi.current = true;
    const commun = communDuLot(mode);
    try {
      for (const ligne of lignesAEnvoyer(lignes, resultats, exigences, TYPES_PIECE_VENTE, manqueAjouts, reglesMixte)) {
        setEnCours(ligne.id);
        let r: ResultatLigne;
        const formulaire = formulaireDeLigne(commun, { ...ligne, ajouts: ajoutsEnvoyes(ligne) }, lot);
        let poids = poidsEnvoi(formulaire);
        try {
          // Trop lourd pour l'hébergeur : les pièces les plus lourdes de la ligne partent d'abord à part (lib/envoi-direct.ts)
          const pret = await envoyerLesLourdsAPart(formulaire);
          if ("erreur" in pret) {
            r = { numero: ligne.numero, venteId: ligne.id, etat: "erreur", message: pret.erreur };
          } else {
            poids = poidsEnvoi(pret.formulaire);
            const rep = await lancerVente(null, pret.formulaire);
            r = rep?.ligne ?? { numero: ligne.numero, venteId: ligne.id, etat: "erreur", message: rep?.erreur ?? "Réponse inattendue : renvoyez cette ligne." };
          }
        } catch (e) {
          r = { numero: ligne.numero, venteId: ligne.id, etat: "erreur", message: await messageApresEchec(e, poids) };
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
        {initial && <div className="vente-garde vente-prerempli" role="status">
          <p><strong>Rempli d’après votre conversation avec Miya :</strong> une ligne par client compris. Relisez chaque ligne et les réglages communs avant d’envoyer ; rien n’est créé avant.</p>
          {!initial.choix && <p><strong>Ces clients n’en sont pas au même point</strong> (ou Miya ne l’a pas compris) : choisissez « Où en sont ces dossiers ? » avant d’envoyer, ou traitez-les un par un depuis la conversation.</p>}
          {initial.clients?.some((c) => c.nonRepris.length || (!initial.choix && c.choix)) && <ul className="vente-lot-lus">
            {initial.clients.map((c, i) => <li key={i}><strong>{c.beneficiaire}</strong>
              {!initial.choix && c.choix && <> · compris : {c.choix}</>}
              {c.nonRepris.length > 0 && <> · lu par Miya mais sans colonne dans ce lot : {c.nonRepris.join(", ")}</>}</li>)}
          </ul>}
          {initial.clients?.some((c) => c.nonRepris.length) && <p>Pour garder ces informations, revenez à la conversation et choisissez « Traiter ce client seul ».</p>}
        </div>}
        <fieldset className="champs-2 vente-lot-communs" disabled={!!enCours} data-a-corriger={clicBloque && manqueCommun.length ? "" : undefined}>
          <legend className="sr-only">Réglages communs au lot</legend>
          <ChampVente id="lot.choix">
            <select value={choix} onChange={(e) => setChoix(e.target.value)}>
              {!choix && <option value="" disabled>Choisir…</option>}
              {disponibles.map((d) => <option key={d.id} value={d.id}>{d.numero}. {d.label}</option>)}
            </select>
          </ChampVente>
          {choix === "commande" && <ChampVente id="lot.commande_partie">
            <select value={commandePartie} onChange={(e) => setCommandePartie(e.target.value)}>
              {/* Une réponse dont la ligne n'est pas prête pour le magasin n'est pas proposée (comme « Un dossier à la fois ») */}
              <option value="" disabled={!propose?.commandePartie?.oui}>Je ne sais pas</option>
              <option value="oui" disabled={!propose?.commandePartie?.oui}>Oui</option>
              <option value="non" disabled={!propose?.commandePartie?.non}>Non</option>
            </select>
          </ChampVente>}
          <ChampVente id="lot.couverture" habitude={h.reprises.includes("couverture") ? (couverture === h.couverture ? "reprise" : "exception") : null}>
            <select value={couverture} onChange={(e) => setCouverture(e.target.value)}>{COUVERTURES.map((c) => <option key={c}>{c}</option>)}</select>
          </ChampVente>
          {sansTiersPayant && <ChampVente id="lot.rechercher_garanties">
            <select value={garanties} onChange={(e) => setGaranties(e.target.value)}>
              <option value="">Choisir…</option><option value="oui">Oui</option><option value="non">Non</option>
            </select>
          </ChampVente>}
          {sansTiersPayant && garanties === "oui" && <ChampVente id="lot.apres_garanties">
            <select value={apresGaranties} onChange={(e) => setApresGaranties(e.target.value)}><option value="">Choisir…</option>
              <option value="directe">Facturer directement</option><option value="validation">Attendre la validation de l’opticien</option>
            </select>
          </ChampVente>}
          <ChampVente id="lot.responsable" aide="Pour les lignes lunettes."
            habitude={h.reprises.includes("responsable") ? (responsable === h.responsable ? "reprise" : "exception") : null}>
            <select value={responsable} onChange={(e) => setResponsable(e.target.value)}>{RESPONSABLES_VERRES.map((r) => <option key={r}>{r}</option>)}</select>
          </ChampVente>
          {responsable === RESPONSABLES_VERRES[0] && <>
            <ChampVente id="lot.antireflet">
              <select value={antireflet} onChange={(e) => setAntireflet(e.target.value)}><option value="">Choisir…</option>{ANTIREFLETS.map((a) => <option key={a}>{a}</option>)}</select>
            </ChampVente>
            <ChampVente id="lot.transition">
              <select value={transition} onChange={(e) => setTransition(e.target.value)}><option value="">Choisir…</option><option>Non</option><option>Oui</option></select>
            </ChampVente>
            {transition === "Oui" && <ChampVente id="lot.couleur">
              <select value={couleur} onChange={(e) => setCouleur(e.target.value)}><option value="">Non précisée</option>{COULEURS_TRANSITION.map((c) => <option key={c}>{c}</option>)}</select>
            </ChampVente>}
          </>}
          {visibles(communes, ajoutsCommuns).map((q) => <ChampAjoute key={q.id} q={q} valeur={ajoutsCommuns[q.id]}
            modifier={(v) => setAjoutsCommuns((a) => ({ ...a, [q.id]: v }))} />)}
        </fieldset>
      </section>

      <section className="carte vente-section">
        <div className="vente-lot-tete">
          <h2>Une ligne par dossier</h2>
          <span className="chip">{lignes.length} ligne(s) · {prets} prête(s) à partir</span>
        </div>
        <ol className="vente-lot-lignes">
          {lignes.map((l) => {
            const r = resultats[l.id], e = etats.get(l.numero), cree = !!r?.dossierId;
            const avant = o.mutuelles.find((x) => cle(x.nom) === cle(l.mutuelle ?? ""))?.plateforme ?? null;
            const infos = infosDemandees(l);
            return <li key={l.id} className="vente-lot-ligne" data-ligne={l.numero} data-a-corriger={clicBloque && blocageLot && !manqueCommun.length && aReprendre?.id === l.id ? "" : undefined}>
              <div className="vente-lot-num" aria-label={`Dossier ${l.numero}`}>{l.numero}</div>
              <fieldset className="vente-lot-champs" disabled={cree || !!enCours}>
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
                  <ChoixMutuelle court mutuelles={o.mutuelles} valeur={l.mutuelle ?? ""} changer={(nom) => {
                    // La plateforme suit la mutuelle tant que l'opticien ne l'a pas choisie lui-même : une mutuelle hors
                    // catalogue la remet à « À identifier », jamais la plateforme déduite d'une autre carte
                    const m = o.mutuelles.find((x) => cle(x.nom) === cle(nom));
                    const suit = !l.plateforme || l.plateforme === o.inconnue || l.plateforme === avant;
                    modifier(l.id, { mutuelle: nom, ...(suit ? { plateforme: m?.plateforme ?? "" } : {}) });
                  }} />
                </ChampVente>
                <ChampVente id="lot.plateforme">
                  <select value={l.plateforme || o.inconnue} onChange={(ev) => modifier(l.id, { plateforme: ev.target.value })}>
                    <option value={o.inconnue}>À identifier</option>
                    {o.plateformes.map((p) => <option key={p.nom} value={p.nom}>{p.nom}{p.duMagasin ? " (votre magasin)" : ""}</option>)}
                    <option value={o.autre}>Autre (nom lu sur la carte)</option>
                  </select>
                </ChampVente>
                {l.plateforme === o.autre && <ChampVente id="lot.plateforme_autre">
                  <input value={l.plateformeAutre ?? ""} autoComplete="off" onChange={(ev) => modifier(l.id, { plateformeAutre: ev.target.value })} />
                </ChampVente>}
                {infos.includes("telephone") && <ChampVente id="lot.telephone">
                  <input type="tel" value={l.telephone ?? ""} autoComplete="off" onChange={(ev) => modifier(l.id, { telephone: ev.target.value })} />
                </ChampVente>}
                {infos.includes("notes") && <ChampVente id="lot.notes">
                  <input value={l.notes ?? ""} autoComplete="off" onChange={(ev) => modifier(l.id, { notes: ev.target.value })} />
                </ChampVente>}
                {visibles(parLigne, valeursLigne(l)).map((q) => <ChampAjoute key={q.id} q={q} valeur={l.ajouts?.[q.id]}
                  modifier={(v) => setLignes((x) => x.map((y) => (y.id === l.id ? { ...y, ajouts: { ...y.ajouts, [q.id]: v } } : y)))} />)}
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
                    <input type="file" multiple accept="image/*,application/pdf" className="sr-only" onChange={async (ev) => {
                      const fichiers = Array.from(ev.target.files ?? []);
                      ev.target.value = "";
                      // Les photos sont allégées comme dans « Un dossier à la fois » (sinon la ligne dépasserait vite la limite d'envoi)
                      const legers = await Promise.all(fichiers.map(alleger));
                      setLignes((toutes) => toutes.map((x) => {
                        if (x.id !== l.id) return x;
                        let ordo = x.pieces.some((p) => p.type.startsWith("Ordonnance"));
                        const ajout = legers.map((f) => { const type = typePieceDevine(f.name, ordo); if (type.startsWith("Ordonnance")) ordo = true; return { fichier: f, type, nom: f.name }; });
                        return { ...x, pieces: [...x.pieces, ...ajout] };
                      }));
                    }} />
                  </label>
                </ChampVente>
              </fieldset>
              <div className="vente-lot-etat">
                {enCours === l.id ? <span className="chip"><LoaderCircle {...I} className="vente-spinner" /> Envoi…</span>
                  : r?.dossierId ? <>
                    {r.incomplet ? <span className="chip danger">À reprendre</span>
                      : <span className="chip succes">{r.etat === "deja_cree" ? "Déjà créé" : "Créé"}</span>}
                    <span className="vente-aide">{r.message}</span>
                    <Link href={`/espace/dossiers/${r.dossierId}`} className="link">Voir le dossier</Link>
                    {r.missionId && <Link href={`/espace/missions/${r.missionId}`} className="link">Voir la mission</Link>}
                  </>
                  : r?.etat === "erreur" ? <><span className="chip danger">À reprendre</span><span className="vente-aide">{r.message}<LienReconnexion texte={r.message} /></span></>
                  : e?.etat === "pret" ? <span className="chip succes">Prêt</span>
                  : <><span className="chip attention">{e?.etat === "a_verifier" ? "À vérifier" : "À compléter"}</span><span className="vente-aide">{e?.motifs.join(" ; ")}</span></>}
                {!cree && !enCours && lignes.length > 1 && <button type="button" className="secondary petit" onClick={() => setLignes((x) => x.filter((y) => y.id !== l.id))}>Retirer la ligne</button>}
              </div>
            </li>;
          })}
        </ol>
        <button type="button" className="btn secondaire vente-gauche" onClick={ajouterLigne} disabled={lignes.length >= MAX_LIGNES_LOT}><Plus {...I} />Ajouter une ligne</button>
      </section>

      <section className="carte vente-section">
        <ChampVente id="lot.mode" forme="groupe" aide="Seules les lignes prêtes partent, chacune avec son propre dossier. Les autres attendent leurs précisions sans retenir le lot. Renvoyer ne recrée jamais un dossier déjà créé.">
          {clicBloque && blocageLot && <p className="error" role="alert">{blocageLot}</p>}
          <div className="vente-boutons vente-boutons-3">
            {MODES_LOT.map((m) => <button key={m.id} type="button" className={`btn ${m.classe}`} disabled={!!enCours || apercu || !pret} onClick={() => cliquer(m.id)}>{m.label}</button>)}
          </div>
          {!pret && !apercu && <p className="vente-aide" role="status">La page se prépare : les boutons seront disponibles dans un instant. Si cela dure, rechargez la page.</p>}
          {clicBloque && blocageLot ? null : <>
            {manqueCommun.length > 0 && <p className="vente-aide" role="status">Avant d’envoyer, dans les réglages communs : {manqueCommun.join(" ; ")}.</p>}
            {!manqueCommun.length && prets === 0 && aReprendre && !enCours && <p className="vente-aide" role="status">Aucune ligne n’est prête à partir : chaque ligne dit ce qui lui manque.</p>}
          </>}
        </ChampVente>
        {Object.keys(resultats).length > 0 && <p className="vente-aide" role="status">
          {bilan.dossiers} dossier(s) créé(s), {bilan.missions} mission(s) confiée(s){bilan.erreurs ? `, ${bilan.erreurs} ligne(s) à reprendre` : ""}.
        </p>}
      </section>
    </div>
  );
}
