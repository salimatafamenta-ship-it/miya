"use client";

// Import d'une grille tarifaire en quatre écrans courts : choisir le fichier, identifier le contenu, relire, valider.
// Le composant n'enregistre rien lui-même : il rend la grille complétée à l'écran appelant (onValider), qui l'enregistre
// comme une saisie manuelle. Seules les lignes validées entrent ; les lignes en attente restent hors de la grille.
import "./import-grille.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { SECTIONS_GRILLE, type Grille } from "@/lib/inscription";
import {
  LIBELLE_CHAMP, NATURES, ONGLETS_RELECTURE, classer, colonnePrix, compter, confirmer, contradiction, corriger, extraireLignes,
  fusionnerGrille, garderSeule, identificationDepuis, lireTableau, partiesManquantes, remplacerPages, reperColonnes,
  tableauDepuisLecture, validiteDepassee, MESSAGE_TROP_LOURD, TAILLE_MAX_DOCUMENT,
  type BilanFusion, type BrouillonImport, type Champ, type ChampLigne, type Identification, type LigneClassee, type LigneImport,
  type ModeFusion, type PageLue, type Panier, type Reperage, type Statut, type TypePartie,
} from "@/lib/grilles";
import { feuillesDuClasseur, type Feuille } from "@/lib/classeur";
import { lireGrilleDocument, type LectureGrille } from "./import-grille";
import { validitePropre } from "@/lib/grille-validite";

export type ProprietesImportGrille = {
  verrier: string;
  /** Grille actuelle du verrier, telle que la saisie manuelle la tient. */
  grilleActuelle: Grille | null | undefined;
  /** Grille complétée, à enregistrer par l'écran appelant. Peut rendre une erreur à afficher. */
  onValider: (nouvelleGrille: Grille, bilan: BilanFusion) => void | Promise<void | { ok: boolean; erreur?: string }>;
  onFermer: () => void;
  /** « Saisir manuellement » : par défaut, ferme l'import. */
  onSaisirManuellement?: () => void;
  /** Brouillon d'import déjà gardé pour ce verrier. */
  brouillon?: BrouillonImport | null;
  /** Garde (ou retire, avec null) le brouillon. Sans cette fonction, « Enregistrer en brouillon » n'est pas proposé. */
  onBrouillon?: (brouillon: BrouillonImport | null) => Promise<{ ok: boolean; erreur?: string }> | { ok: boolean; erreur?: string } | void;
  /** Lecture d'une photo ou d'un PDF ; par défaut l'action serveur de Miya. */
  lireDocument?: (form: FormData) => Promise<LectureGrille>;
  /** Photos ou PDF déjà choisis par l'écran appelant (« Prendre une photo ») : ils attendent la lecture. */
  documentsInitiaux?: File[];
  /** Le brouillon est gardé dans ce navigateur : l'opticien le retrouve sur cet appareil seulement. */
  brouillonSurCetAppareil?: boolean;
};

type Etape = 1 | 2 | 3 | 4;
const ETAPES: { n: Etape; titre: string }[] = [
  { n: 1, titre: "Choisir le fichier" }, { n: 2, titre: "Identifier le contenu" }, { n: 3, titre: "Relire" }, { n: 4, titre: "Valider" },
];
const PAR_PAGE = 5;
const CHAMPS_COLONNES: Champ[] = ["libelle", "prix", "reference", "indice", "traitements", "couleurs", "panier", "type", "supplement", "verrier"];
const PANIERS: { v: Panier | null; l: string }[] = [{ v: "A", l: "Panier A (100 % Santé)" }, { v: "B", l: "Panier B (tarifs libres)" }, { v: null, l: "Selon les lignes" }];
const TYPES: { v: TypePartie | null; l: string }[] = [{ v: "Unifocaux", l: "Unifocaux" }, { v: "Progressifs", l: "Progressifs" }, { v: "Suppléments", l: "Suppléments" }, { v: null, l: "Selon les lignes" }];

/** Ce qui a été lu : un tableau à titres, avec l'origine de chaque ligne. */
type Source = { nom: string; tableau: string[][]; origines?: string[]; prixForces?: number[]; lectureAuto: boolean; prefixe: string };
/** Photo ou PDF en attente de lecture, dans l'ordre choisi par l'opticien. */
type Document = { id: number; fichier: File };
/** Pages lues automatiquement, et le nom de chacune (« grille.pdf, page 2 »). */
type Lecture = { pages: PageLue[]; libelles: Record<number, string> };

const estDocument = (f: File) => /\.(pdf|jpe?g|png|webp|gif|heic|heif)$/i.test(f.name) || /^image\//.test(f.type) || f.type === "application/pdf";
const euros = (s: string) => (s ? `${s} €` : "—");

/** Texte d'un fichier CSV : UTF-8, sinon l'encodage habituel d'Excel sous Windows. */
async function texteDuFichier(f: File): Promise<string> {
  const octets = await f.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(octets); } catch { return new TextDecoder("windows-1252").decode(octets); }
}

// Photos allégées dans le navigateur avant l'envoi, comme les pièces jointes (components/PiecesJointes.tsx) :
// Vercel refuse les envois de plus de ~4,5 Mo
const COTE_MAX = 2200;
async function alleger(f: File): Promise<File> {
  if (!f.type.startsWith("image/") || f.type === "image/gif" || f.size < 700_000) return f;
  try {
    const img = await createImageBitmap(f);
    const r = Math.min(1, COTE_MAX / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * r);
    canvas.height = Math.round(img.height * r);
    canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, "image/jpeg", 0.85));
    if (!blob || blob.size >= f.size) return f;
    return new File([blob], f.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
  } catch {
    return f; // format non lisible par le navigateur (ex. HEIC) : refusé ensuite avec un message clair
  }
}
const ECHEC_ENVOI = "La lecture n’a pas abouti. Vérifiez votre connexion, puis réessayez.";

/** Décompression des classeurs Excel, faite par le navigateur. */
async function decompresser(donnees: Uint8Array): Promise<Uint8Array> {
  const flux = new Blob([donnees as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

export function ImportGrille({
  verrier, grilleActuelle, onValider, onFermer, onSaisirManuellement, brouillon, onBrouillon, lireDocument = lireGrilleDocument,
  documentsInitiaux, brouillonSurCetAppareil = false,
}: ProprietesImportGrille) {
  const [etape, setEtape] = useState<Etape>(1);
  const [message, setMessage] = useState<{ type: "info" | "erreur"; texte: string } | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const [photoPossible, setPhotoPossible] = useState(false);
  // Étape 1
  const [colle, setColle] = useState("");
  const [documents, setDocuments] = useState<Document[]>(() => (documentsInitiaux ?? []).filter(estDocument).map((fichier, i) => ({ id: -1 - i, fichier })));
  const [lecture, setLecture] = useState<Lecture | null>(null);
  const [classeur, setClasseur] = useState<{ nom: string; feuilles: Feuille[] } | null>(null);
  // Étape 2
  const [source, setSource] = useState<Source | null>(null);
  const [reperage, setReperage] = useState<Reperage | null>(null);
  const [id, setId] = useState<Identification | null>(null);
  // Étape 3
  const [lignes, setLignes] = useState<LigneImport[]>([]);
  const [validite, setValidite] = useState({ du: "", au: "" });
  const [onglet, setOnglet] = useState<Statut>("nouvelle");
  const [page, setPage] = useState(0);
  const [retenues, setRetenues] = useState<Set<string>>(new Set());
  // Étape 4
  const [fait, setFait] = useState<BilanFusion | null>(null);
  /** Les lignes en attente ont bien été gardées en brouillon après la validation. */
  const [restesGardes, setRestesGardes] = useState(false);
  const [brouillonActuel, setBrouillonActuel] = useState<BrouillonImport | null>(brouillon ?? null);
  const compteur = useRef(0);
  /** Ce qui a produit les lignes de la relecture : revenir à l'étape 2 sans rien changer garde les corrections. */
  const extraitDe = useRef<{ source: Source; reperage: Reperage; id: Identification } | null>(null);
  const corrigees = useRef(false);
  const haut = useRef<HTMLDivElement>(null);

  useEffect(() => { setPhotoPossible(window.matchMedia("(pointer: coarse)").matches); }, []);
  useEffect(() => { haut.current?.scrollIntoView({ block: "nearest" }); }, [etape]);

  const classees = useMemo(() => classer(lignes, grilleActuelle), [lignes, grilleActuelle]);
  const nombres = useMemo(() => compter(classees), [classees]);
  const aujourdhui = new Date().toISOString().slice(0, 10);

  // ---------------------------------------------------------------- Étape 1 : choisir le fichier

  /** Un tableau lu (fichier, collage, classeur ou lecture automatique) : on passe à l'identification. */
  function ouvrir(s: Source) {
    const tableau = s.tableau.filter((l) => l.some(Boolean));
    if (tableau.length < 2) { setMessage({ type: "erreur", texte: "Je n’ai trouvé aucune ligne de tarif dans ce tableau." }); return; }
    const r = reperColonnes(tableau, { prixForces: s.prixForces });
    extraitDe.current = null; corrigees.current = false;
    setSource({ ...s, tableau });
    setReperage(r);
    setId(identificationDepuis(r));
    setMessage(null);
    setEtape(2);
  }

  async function fichiersChoisis(liste: FileList | null, photo = false) {
    if (!liste?.length) return;
    setMessage(null);
    const fichiers = [...liste];
    const docs = fichiers.filter(estDocument);
    if (docs.length) {
      setDocuments((d) => [...d, ...docs.map((fichier) => ({ id: ++compteur.current, fichier }))]);
      setLecture(null);
      if (photo || docs.length === fichiers.length) return;
    }
    const f = fichiers.find((x) => !estDocument(x))!;
    const nom = f.name.toLowerCase();
    if (/\.xls$/.test(nom) || /\.(ods|numbers)$/.test(nom)) {
      setMessage({ type: "erreur", texte: "Ce format de classeur ne peut pas être lu. Enregistrez-le au format Excel récent (.xlsx) ou CSV, ou copiez le tableau et collez-le ci-dessous." });
      return;
    }
    try {
      if (/\.xlsx$/.test(nom)) {
        setOccupe("Ouverture du classeur…");
        const feuilles = (await feuillesDuClasseur(new Uint8Array(await f.arrayBuffer()), decompresser)).filter((x) => x.lignes.length);
        if (!feuilles.length) { setMessage({ type: "erreur", texte: "Ce classeur ne contient aucune feuille remplie." }); return; }
        if (feuilles.length === 1) ouvrirFeuille(f.name, feuilles[0]);
        else setClasseur({ nom: f.name, feuilles });
        return;
      }
      ouvrir({ nom: f.name, tableau: lireTableau(await texteDuFichier(f)), lectureAuto: false, prefixe: "f" });
    } catch {
      setMessage({ type: "erreur", texte: "Ce fichier ne peut pas être lu. Copiez le tableau depuis Excel et collez-le ci-dessous, ou enregistrez-le en CSV." });
    } finally { setOccupe(null); }
  }

  function ouvrirFeuille(nom: string, feuille: Feuille) {
    setClasseur(null);
    // Le nom de la feuille (« Progressifs », « Panier B ») sert de titre de partie pour ses lignes
    ouvrir({
      nom: `${nom} · ${feuille.nom}`, tableau: [[feuille.nom], ...feuille.lignes], lectureAuto: false, prefixe: `x${feuille.nom}-`,
      origines: ["", ...feuille.lignes.map((_, i) => `Feuille « ${feuille.nom} », ligne ${feuille.rangs[i] ?? i + 1}`)],
    });
  }

  /** Lit les photos et PDF dans l'ordre ; chaque page reçoit un numéro, et la page illisible peut être reprise. */
  async function lireDocuments() {
    const pages: PageLue[] = [], libelles: Record<number, string> = {};
    let numero = 1;
    setMessage(null);
    try {
      for (const [k, d] of documents.entries()) {
        let debut: number | null = 1;
        while (debut !== null) {
          setOccupe(`Lecture du document ${k + 1} sur ${documents.length}${debut > 1 ? `, à partir de la page ${debut}` : ""}…`);
          const fichier = await alleger(d.fichier);
          if (fichier.size > TAILLE_MAX_DOCUMENT) { setMessage({ type: "erreur", texte: `${d.fichier.name} : ${MESSAGE_TROP_LOURD}` }); return; }
          const form = new FormData();
          form.set("fichier", fichier); form.set("debut", String(debut)); form.set("numero", String(numero));
          const r = await lireDocument(form);
          if (!r.ok) { setMessage({ type: "erreur", texte: `${d.fichier.name} : ${r.erreur}` }); return; }
          for (const p of r.pages) libelles[p.page] = r.totalPages > 1 ? `${d.fichier.name}, page ${debut + p.page - numero}` : d.fichier.name;
          pages.push(...r.pages);
          numero += r.pages.length;
          debut = r.suivante;
        }
      }
      setLecture({ pages, libelles });
    } catch {
      setMessage({ type: "erreur", texte: ECHEC_ENVOI });
    } finally { setOccupe(null); }
  }

  async function reprendrePage(n: number, liste: FileList | null) {
    const f = liste?.[0];
    if (!f || !lecture) return;
    setOccupe(`Lecture de la page ${n}…`);
    setMessage(null);
    try {
      const fichier = await alleger(f);
      if (fichier.size > TAILLE_MAX_DOCUMENT) { setMessage({ type: "erreur", texte: MESSAGE_TROP_LOURD }); return; }
      const form = new FormData();
      form.set("fichier", fichier); form.set("debut", "1"); form.set("numero", String(n));
      const r = await lireDocument(form);
      if (!r.ok) { setMessage({ type: "erreur", texte: r.erreur }); return; }
      setLecture({ pages: remplacerPages(lecture.pages, r.pages.slice(0, 1)), libelles: { ...lecture.libelles, [n]: `${f.name} (page ${n} reprise)` } });
    } catch {
      setMessage({ type: "erreur", texte: ECHEC_ENVOI });
    } finally { setOccupe(null); }
  }

  function reprendreBrouillon() {
    if (!brouillonActuel) return;
    setSource(null); setReperage(null); setId(null);
    extraitDe.current = null; corrigees.current = false;
    setLignes(brouillonActuel.lignes);
    setValidite({ du: brouillonActuel.validiteDu, au: brouillonActuel.validiteAu });
    setOnglet("nouvelle"); setPage(0); setRetenues(new Set());
    setEtape(3);
  }

  async function garderBrouillon(b: BrouillonImport | null, texte: string) {
    if (!onBrouillon) return false;
    setOccupe("Enregistrement du brouillon…");
    try {
      const r = await onBrouillon(b);
      if (r && !r.ok) { setMessage({ type: "erreur", texte: r.erreur ?? "Le brouillon n’a pas été gardé : réessayez." }); return false; }
      setBrouillonActuel(b);
      setMessage({ type: "info", texte });
      return true;
    } finally { setOccupe(null); }
  }

  // ---------------------------------------------------------------- Étape 2 : identifier le contenu

  const manques = useMemo(
    () => (source && reperage && id ? partiesManquantes(source.tableau, reperage, id.colonnes) : { panier: false, type: false }),
    [source, reperage, id],
  );
  const colPrix = reperage && id ? colonnePrix(reperage, id.colonnes.prix) : null;
  const opposee = reperage && id ? contradiction(reperage, id) : null;

  function changerColonne(champ: Champ, valeur: string) {
    if (!id || !reperage) return;
    const index = valeur === "" ? undefined : Number(valeur);
    const colonnes = { ...id.colonnes };
    if (index === undefined) delete colonnes[champ]; else colonnes[champ] = index;
    // Nouvelle colonne de prix : ce que dit son titre remplace les réponses tirées de l'ancienne
    if (champ === "prix") {
      const c = colonnePrix(reperage, index);
      setId({ ...id, colonnes, nature: c?.nature ?? null, natureConfirmee: false, unite: c?.unite ?? null, taxe: c?.taxe ?? null });
    } else setId({ ...id, colonnes });
  }

  const questionsSansReponse = (): string[] => {
    if (!id) return [];
    const q: string[] = [];
    if (id.colonnes.libelle === undefined && id.colonnes.reference === undefined) q.push("la colonne du libellé");
    if (id.colonnes.prix === undefined) q.push("la colonne du prix");
    else if (!id.nature) q.push("le type de grille");
    if (opposee && !id.natureConfirmee) q.push("la confirmation du type de prix");
    return q;
  };

  function versRelecture() {
    if (!source || !reperage || !id) return;
    const manque = questionsSansReponse();
    if (manque.length) { setMessage({ type: "erreur", texte: `Il manque ${manque.join(", ")}.` }); return; }
    const avant = extraitDe.current;
    if (avant && avant.source === source && avant.reperage === reperage && avant.id === id && lignes.length) { setMessage(null); setEtape(3); return; }
    if (avant && corrigees.current && lignes.length
      && !window.confirm("Les colonnes ou les réponses ont changé : la relecture va repartir du fichier, et vos corrections seront perdues. Continuer ?")) return;
    const extraites = extraireLignes(source.tableau, reperage, id, { verrier, origines: source.origines, lectureAuto: source.lectureAuto, prefixe: source.prefixe });
    if (!extraites.length) { setMessage({ type: "erreur", texte: "Aucune ligne de verre n’a été trouvée avec ces colonnes." }); return; }
    setLignes(extraites);
    extraitDe.current = { source, reperage, id };
    corrigees.current = false;
    setValidite({ du: id.validiteDu, au: id.validiteAu });
    const n = compter(classer(extraites, grilleActuelle));
    setOnglet((ONGLETS_RELECTURE.find((o) => n[o.id] > 0)?.id) ?? "nouvelle");
    setPage(0); setRetenues(new Set()); setMessage(null);
    setEtape(3);
  }

  // ---------------------------------------------------------------- Étape 3 : relire

  const visibles = classees.filter((c) => c.statut === onglet || retenues.has(c.ligne.id));
  const pages = Math.max(1, Math.ceil(visibles.length / PAR_PAGE));
  const courante = Math.min(page, pages - 1);
  const surLaPage = visibles.slice(courante * PAR_PAGE, (courante + 1) * PAR_PAGE);

  /** Une ligne modifiée reste affichée dans l'onglet ouvert jusqu'au changement d'onglet. */
  function modifier(ids: string[], f: (l: LigneImport) => LigneImport) {
    corrigees.current = true;
    setRetenues((r) => new Set([...r, ...ids]));
    setLignes((ls) => ls.map((l) => (ids.includes(l.id) ? f(l) : l)));
  }
  const choisirOnglet = (o: Statut) => { setOnglet(o); setPage(0); setRetenues(new Set()); };

  // ---------------------------------------------------------------- Étape 4 : valider

  const apercu = useMemo(() => ({
    ajouter: fusionnerGrille(grilleActuelle, lignes, "ajouter"),
    mettre_a_jour: fusionnerGrille(grilleActuelle, lignes, "mettre_a_jour"),
  }), [grilleActuelle, lignes]);
  const nouveauBrouillon = (ls: LigneImport[]): BrouillonImport =>
    ({ version: 1, verrier, date: new Date().toISOString(), lignes: ls, validiteDu: validite.du, validiteAu: validite.au });

  async function valider(mode: ModeFusion) {
    const { grille: fusionnee, bilan, restantes } = apercu[mode];
    // La période de validité demandée à l'identification est enregistrée avec la grille ; sans réponse, celle déjà
    // enregistrée reste
    const periode = validitePropre(validite);
    const grille: Grille = periode ? { ...fusionnee, validite: periode } : fusionnee;
    setOccupe("Ajout des lignes à la grille…");
    setMessage(null);
    try {
      const r = await onValider(grille, bilan);
      if (r && !r.ok) { setMessage({ type: "erreur", texte: r.erreur ?? "La grille n’a pas été mise à jour : réessayez." }); return; }
    } finally { setOccupe(null); }
    // Les lignes gardées qui ne sont pas entrées restent en brouillon, hors de la grille.
    // Si le brouillon n'a pas pu être gardé, le bilan le dit (jamais « gardées en brouillon » à tort).
    let garde = false, ok = true;
    if (onBrouillon) {
      if (restantes.length) ok = garde = await garderBrouillon(nouveauBrouillon(restantes), "");
      else if (brouillonActuel) ok = await garderBrouillon(null, "");
    }
    setLignes(restantes);
    if (ok) setMessage(null);
    else if (restantes.length)
      setMessage({ type: "erreur", texte: `La grille est complétée, mais les lignes en attente n’ont pas pu être gardées en brouillon${brouillonSurCetAppareil ? " sur cet appareil" : ""} : relisez-les maintenant, avant de fermer.` });
    setRestesGardes(garde);
    setFait(bilan);
  }

  // ---------------------------------------------------------------- Affichage

  const enTete = (
    <div className="igr-tete" ref={haut}>
      <div className="row between">
        <h3 className="igr-titre">Importer une grille · {verrier}</h3>
        <button type="button" className="secondary petit" onClick={onFermer} disabled={!!occupe}>Fermer</button>
      </div>
      <ol className="igr-etapes" aria-label="Étapes de l’import">
        {ETAPES.map((e) => (
          <li key={e.n} className={e.n === etape ? "actif" : e.n < etape ? "passe" : ""} aria-current={e.n === etape ? "step" : undefined}>
            <span className="igr-num">{e.n}</span><span className="igr-etape-titre">{e.titre}</span>
          </li>
        ))}
      </ol>
    </div>
  );
  const bandeau = (
    <>
      {message?.texte && <p className={`igr-message ${message.type}`} role={message.type === "erreur" ? "alert" : "status"}>{message.texte}</p>}
      {occupe && <p className="igr-message info" role="status">{occupe}</p>}
    </>
  );

  if (fait)
    return (
      <div className="igr">
        {enTete}
        <div className="igr-corps">
          <p><strong>La grille est complétée.</strong></p>
          <ul className="igr-bilan">
            <li>{fait.ajoutees} ligne{fait.ajoutees > 1 ? "s" : ""} ajoutée{fait.ajoutees > 1 ? "s" : ""}</li>
            {fait.modifiees > 0 && <li>{fait.modifiees} prix mis à jour</li>}
            {fait.dejaPresentes > 0 && <li>{fait.dejaPresentes} déjà présente{fait.dejaPresentes > 1 ? "s" : ""} : rien n’a changé</li>}
            {fait.enAttente + fait.prixNonModifies + fait.refuseesPleine > 0 && (
              <li>{fait.enAttente + fait.prixNonModifies + fait.refuseesPleine} ligne{fait.enAttente + fait.prixNonModifies + fait.refuseesPleine > 1 ? "s" : ""} en attente, hors de la grille
                {restesGardes ? ` (gardées en brouillon${brouillonSurCetAppareil ? " sur cet appareil" : ""})` : onBrouillon ? " (pas gardées en brouillon : relisez-les avant de fermer)" : ""}</li>
            )}
          </ul>
          {bandeau}
          <div className="row">
            <button type="button" onClick={onFermer} disabled={!!occupe}>Fermer</button>
            {lignes.length > 0 && <button type="button" className="secondary" disabled={!!occupe} onClick={() => { setFait(null); choisirOnglet("a_verifier"); setEtape(3); }}>Relire les lignes en attente</button>}
          </div>
        </div>
      </div>
    );

  return (
    <div className="igr">
      {enTete}
      <div className="igr-corps">
        {etape === 1 && (
          <>
            {brouillonActuel && brouillonActuel.lignes.length > 0 && !lecture && !classeur && (
              <div className="igr-encart">
                <span>Un import est en cours depuis le {new Date(brouillonActuel.date || Date.now()).toLocaleDateString("fr-FR")} : {brouillonActuel.lignes.length} ligne{brouillonActuel.lignes.length > 1 ? "s" : ""} à relire. Un nouvel import le remplacera.</span>
                <div className="row">
                  <button type="button" className="petit" onClick={reprendreBrouillon}>Reprendre le brouillon</button>
                  {onBrouillon && <button type="button" className="secondary petit" disabled={!!occupe} onClick={() => garderBrouillon(null, "Brouillon supprimé. La grille n’a pas changé.")}>Supprimer le brouillon</button>}
                </div>
              </div>
            )}

            {classeur ? (
              <div className="stack">
                <p>Le classeur <strong>{classeur.nom}</strong> contient plusieurs feuilles. Laquelle importer ? Vous pourrez importer les autres ensuite.</p>
                <div className="igr-choix">
                  {classeur.feuilles.map((f) => (
                    <button key={f.nom} type="button" className="secondary" onClick={() => ouvrirFeuille(classeur.nom, f)}>
                      {f.nom} <small className="muted">({f.lignes.length} ligne{f.lignes.length > 1 ? "s" : ""})</small>
                    </button>
                  ))}
                </div>
                <div><button type="button" className="secondary petit" onClick={() => setClasseur(null)}>Choisir un autre fichier</button></div>
              </div>
            ) : lecture ? (
              <div className="stack">
                <p>{lecture.pages.length} page{lecture.pages.length > 1 ? "s" : ""} lue{lecture.pages.length > 1 ? "s" : ""}, {lecture.pages.reduce((n, p) => n + p.lignes.length, 0)} ligne{lecture.pages.reduce((n, p) => n + p.lignes.length, 0) > 1 ? "s" : ""} trouvée{lecture.pages.reduce((n, p) => n + p.lignes.length, 0) > 1 ? "s" : ""}. Chaque ligne lue sera à relire.</p>
                {lecture.pages.filter((p) => p.illisible).map((p) => (
                  <div key={p.page} className="igr-encart attention">
                    <span>Page {p.page} ({lecture.libelles[p.page]}) : {p.lignes.length ? "lue en partie" : "illisible"}. Reprenez-la en photo, bien à plat et nette.</span>
                    <label className="btn secondary petit igr-fichier">
                      Reprendre cette page
                      <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" capture={photoPossible ? "environment" : undefined}
                        onChange={(e) => { reprendrePage(p.page, e.target.files); e.target.value = ""; }} disabled={!!occupe} />
                    </label>
                  </div>
                ))}
                <div className="row">
                  <button type="button" disabled={!!occupe || !lecture.pages.some((p) => p.lignes.length)}
                    onClick={() => ouvrir({ nom: "lecture", ...tableauDepuisLecture(lecture.pages, lecture.libelles), lectureAuto: true, prefixe: "p" })}>
                    Continuer
                  </button>
                  <button type="button" className="secondary" disabled={!!occupe} onClick={() => { setLecture(null); setDocuments([]); }}>Recommencer</button>
                </div>
              </div>
            ) : (
              <>
                <p className="muted">Photo, PDF, fichier Excel (.xlsx) ou CSV : inutile de recopier votre grille dans un modèle.</p>
                <div className="igr-choix">
                  <label className="btn igr-fichier">
                    Importer une grille
                    <input type="file" multiple accept=".pdf,.csv,.txt,.tsv,.xlsx,.xls,image/*"
                      onChange={(e) => { fichiersChoisis(e.target.files); e.target.value = ""; }} disabled={!!occupe} />
                  </label>
                  {photoPossible && (
                    <label className="btn secondary igr-fichier">
                      Prendre une photo
                      <input type="file" accept="image/*" capture="environment"
                        onChange={(e) => { fichiersChoisis(e.target.files, true); e.target.value = ""; }} disabled={!!occupe} />
                    </label>
                  )}
                  <button type="button" className="secondary" onClick={onSaisirManuellement ?? onFermer} disabled={!!occupe}>Saisir manuellement</button>
                </div>

                {documents.length > 0 && (
                  <div className="igr-encart">
                    <span>Pages à lire, dans cet ordre :</span>
                    <ol className="igr-docs">
                      {documents.map((d, i) => (
                        <li key={d.id}>
                          <span className="igr-doc-nom">{d.fichier.name}</span>
                          <span className="row">
                            {i > 0 && <button type="button" className="secondary petit" aria-label={`Monter ${d.fichier.name}`}
                              onClick={() => setDocuments((ds) => { const s = [...ds]; [s[i - 1], s[i]] = [s[i], s[i - 1]]; return s; })}>Monter</button>}
                            <button type="button" className="secondary petit" onClick={() => setDocuments((ds) => ds.filter((x) => x.id !== d.id))}>Retirer</button>
                          </span>
                        </li>
                      ))}
                    </ol>
                    <div className="row">
                      <button type="button" disabled={!!occupe} onClick={lireDocuments}>Lire {documents.length > 1 ? "ces documents" : "ce document"}</button>
                      {photoPossible && <small className="muted">Vous pouvez prendre d’autres photos avant de lancer la lecture.</small>}
                    </div>
                  </div>
                )}

                <div className="igr-coller">
                  <label htmlFor="igr-colle"><strong>Coller depuis Excel</strong></label>
                  <small className="muted">Sélectionnez le tableau dans Excel, copiez-le, puis collez-le ici.</small>
                  <textarea id="igr-colle" rows={4} value={colle} onChange={(e) => setColle(e.target.value)} placeholder="Collez ici les lignes de votre grille, avec leurs titres de colonnes" />
                  <div><button type="button" className="secondary" disabled={!colle.trim() || !!occupe}
                    onClick={() => ouvrir({ nom: "collage", tableau: lireTableau(colle), lectureAuto: false, prefixe: "c" })}>Lire le tableau collé</button></div>
                </div>
              </>
            )}
            {bandeau}
          </>
        )}

        {etape === 2 && source && reperage && id && (
          <>
            <p className="muted">{source.lectureAuto ? "Lecture d’une photo ou d’un PDF" : source.nom === "collage" ? "Tableau collé" : source.nom} · {source.tableau.filter((l, i) => i !== reperage.ligneTitres && l.filter(Boolean).length > 1).length} lignes</p>
            <div className="igr-grille2">
              <fieldset className="igr-question">
                <legend>Les colonnes</legend>
                {reperage.aConfirmer.length > 0 && <p className="muted">Vérifiez les colonnes proposées : je n’en suis pas certaine.</p>}
                {(["libelle", "prix"] as Champ[]).map((c) => (
                  <SelectColonne key={c} champ={c} reperage={reperage} source={source} valeur={id.colonnes[c]} onChange={(v) => changerColonne(c, v)} attention={reperage.aConfirmer.includes(c)} />
                ))}
                <details className="igr-details">
                  <summary>Autres colonnes ({CHAMPS_COLONNES.slice(2).filter((c) => id.colonnes[c] !== undefined).length} reconnues)</summary>
                  {CHAMPS_COLONNES.slice(2).map((c) => (
                    <SelectColonne key={c} champ={c} reperage={reperage} source={source} valeur={id.colonnes[c]} onChange={(v) => changerColonne(c, v)} />
                  ))}
                </details>
              </fieldset>

              <div className="stack">
                {id.colonnes.prix !== undefined && (
                  <fieldset className="igr-question">
                    <legend>Que sont les montants de la colonne « {colPrix?.titre} » ?</legend>
                    <div className="igr-pastilles">
                      {NATURES.map((n) => (
                        <button key={n.id} type="button" className={`igr-pastille${id.nature === n.id ? " actif" : ""}`} aria-pressed={id.nature === n.id}
                          onClick={() => setId({ ...id, nature: n.id, natureConfirmee: false })}>{n.libelle}</button>
                      ))}
                    </div>
                    {id.nature && id.nature !== "vente" && <p className="igr-note">Ces montants ne deviendront pas vos prix de vente : les verres seront repris sans prix, et vous saisirez votre prix de vente à la relecture.</p>}
                    {opposee && (
                      <label className="igr-case">
                        <input type="checkbox" checked={id.natureConfirmee} onChange={(e) => setId({ ...id, natureConfirmee: e.target.checked })} />
                        <span>Le titre de la colonne annonce {NATURES.find((n) => n.id === opposee)?.libelle.toLowerCase()}. Je confirme que ce sont bien mes prix de vente.</span>
                      </label>
                    )}
                  </fieldset>
                )}

                {id.nature === "vente" && (
                  <fieldset className="igr-question">
                    <legend>Le prix est</legend>
                    {colPrix?.unite && colPrix?.taxe ? (
                      <p className="muted">{colPrix.unite === "verre" ? "Par verre" : "Par paire"}, {colPrix.taxe} (lu dans le titre de la colonne).</p>
                    ) : null}
                    {!colPrix?.unite && (
                      <div className="igr-pastilles" role="group" aria-label="Par verre ou par paire">
                        {(["verre", "paire"] as const).map((u) => (
                          <button key={u} type="button" className={`igr-pastille${id.unite === u ? " actif" : ""}`} aria-pressed={id.unite === u} onClick={() => setId({ ...id, unite: u })}>
                            {u === "verre" ? "Par verre" : "Par paire"}</button>
                        ))}
                      </div>
                    )}
                    {!colPrix?.taxe && (
                      <div className="igr-pastilles" role="group" aria-label="HT ou TTC">
                        {(["TTC", "HT"] as const).map((t) => (
                          <button key={t} type="button" className={`igr-pastille${id.taxe === t ? " actif" : ""}`} aria-pressed={id.taxe === t} onClick={() => setId({ ...id, taxe: t })}>
                            {t === "TTC" ? "TTC (toutes taxes)" : "HT (hors taxes)"}</button>
                        ))}
                      </div>
                    )}
                    {id.taxe === "HT" && (
                      <label className="igr-champ">Taux de TVA à ajouter
                        <span className="igr-saisie"><input type="text" inputMode="decimal" value={id.tva} onChange={(e) => setId({ ...id, tva: e.target.value.replace(/[^0-9.,]/g, "").slice(0, 6) })} /><span>%</span></span>
                      </label>
                    )}
                    {(!id.unite || !id.taxe) && <p className="igr-note">Sans réponse, les prix resteront « À vérifier » : aucun prix n’est supposé.</p>}
                  </fieldset>
                )}

                {manques.panier && (
                  <fieldset className="igr-question">
                    <legend>Panier des verres</legend>
                    <div className="igr-pastilles">
                      {PANIERS.map((p) => (
                        <button key={p.l} type="button" className={`igr-pastille${id.panier === p.v ? " actif" : ""}`} aria-pressed={id.panier === p.v} onClick={() => setId({ ...id, panier: p.v })}>{p.l}</button>
                      ))}
                    </div>
                  </fieldset>
                )}
                {manques.type && (
                  <fieldset className="igr-question">
                    <legend>Type de verres</legend>
                    <div className="igr-pastilles">
                      {TYPES.map((t) => (
                        <button key={t.l} type="button" className={`igr-pastille${id.type === t.v ? " actif" : ""}`} aria-pressed={id.type === t.v} onClick={() => setId({ ...id, type: t.v })}>{t.l}</button>
                      ))}
                    </div>
                  </fieldset>
                )}

                <details className="igr-details">
                  <summary>Période de validité (facultatif)</summary>
                  <p className="muted">Elle est enregistrée avec la grille : en dehors de cette période, Miya ne s’en sert pas sans votre confirmation.</p>
                  <div className="row">
                    <label className="igr-champ">Du <input type="date" value={id.validiteDu} onChange={(e) => setId({ ...id, validiteDu: e.target.value })} /></label>
                    <label className="igr-champ">Au <input type="date" value={id.validiteAu} onChange={(e) => setId({ ...id, validiteAu: e.target.value })} /></label>
                  </div>
                  {validiteDepassee(id.validiteAu, aujourdhui) && <p className="igr-note">Cette grille n’est plus valable depuis le {new Date(id.validiteAu).toLocaleDateString("fr-FR")}.</p>}
                </details>
              </div>
            </div>
            {bandeau}
            <div className="igr-pied">
              <button type="button" className="secondary" onClick={() => { setEtape(1); setMessage(null); }}>Précédent</button>
              <button type="button" onClick={versRelecture}>Continuer</button>
            </div>
          </>
        )}

        {etape === 3 && (
          <>
            <div className="igr-onglets" role="tablist" aria-label="Lignes de l’import">
              {ONGLETS_RELECTURE.map((o) => (
                <button key={o.id} type="button" role="tab" aria-selected={o.id === onglet} className={`igr-pastille${o.id === onglet ? " actif" : ""}`} onClick={() => choisirOnglet(o.id)}>
                  {o.libelle} ({nombres[o.id]})
                </button>
              ))}
            </div>
            {visibles.length === 0 ? (
              <p className="muted igr-vide">Aucune ligne dans cet onglet.</p>
            ) : (
              <>
                <div className="row between">
                  <small className="muted">Décochez les verres que vous ne proposez pas : ils seront laissés de côté.</small>
                  <span className="row">
                    <button type="button" className="secondary petit" onClick={() => modifier(surLaPage.map((c) => c.ligne.id), (l) => ({ ...l, garder: true }))}>Tout garder sur cette page</button>
                    <button type="button" className="secondary petit" onClick={() => modifier(surLaPage.map((c) => c.ligne.id), (l) => ({ ...l, garder: false }))}>Tout laisser de côté</button>
                  </span>
                </div>
                <ul className="igr-lignes">
                  {surLaPage.map((c) => (
                    <LigneRelue key={c.ligne.id} c={c}
                      onCorriger={(champ, v) => modifier([c.ligne.id], (l) => corriger(l, champ, v))}
                      onGarder={(g) => modifier([c.ligne.id], (l) => ({ ...l, garder: g }))}
                      onConfirmer={() => modifier([c.ligne.id], confirmer)}
                      onChoisir={() => { corrigees.current = true; setRetenues((r) => new Set([...r, ...surLaPage.map((x) => x.ligne.id)])); setLignes((ls) => garderSeule(ls, c.ligne.id)); }} />
                  ))}
                </ul>
                {pages > 1 && (
                  <div className="row igr-pagination">
                    <button type="button" className="secondary petit" disabled={courante === 0} onClick={() => setPage(courante - 1)} aria-label="Lignes précédentes">‹</button>
                    <small className="muted">Lignes {courante * PAR_PAGE + 1} à {Math.min(visibles.length, (courante + 1) * PAR_PAGE)} sur {visibles.length}</small>
                    <button type="button" className="secondary petit" disabled={courante >= pages - 1} onClick={() => setPage(courante + 1)} aria-label="Lignes suivantes">›</button>
                  </div>
                )}
              </>
            )}
            {bandeau}
            <div className="igr-pied">
              <button type="button" className="secondary" onClick={() => { setEtape(source ? 2 : 1); setMessage(null); }}>Précédent</button>
              <button type="button" onClick={() => { setEtape(4); setMessage(null); }}>Continuer</button>
            </div>
          </>
        )}

        {etape === 4 && (
          <>
            <ul className="igr-bilan">
              <li><strong>{apercu.ajouter.bilan.ajoutees}</strong> nouvelle{apercu.ajouter.bilan.ajoutees > 1 ? "s" : ""} ligne{apercu.ajouter.bilan.ajoutees > 1 ? "s" : ""} à ajouter</li>
              <li><strong>{apercu.mettre_a_jour.bilan.modifiees}</strong> prix modifié{apercu.mettre_a_jour.bilan.modifiees > 1 ? "s" : ""} : remplacé{apercu.mettre_a_jour.bilan.modifiees > 1 ? "s" : ""} seulement avec « Mettre à jour la grille »</li>
              <li><strong>{apercu.ajouter.bilan.dejaPresentes}</strong> déjà présente{apercu.ajouter.bilan.dejaPresentes > 1 ? "s" : ""} : rien ne change</li>
              <li><strong>{apercu.ajouter.bilan.enAttente + apercu.ajouter.bilan.refuseesPleine}</strong> à vérifier : en attente, hors de la grille et de tout calcul</li>
              {apercu.ajouter.bilan.ecartees > 0 && <li><strong>{apercu.ajouter.bilan.ecartees}</strong> laissée{apercu.ajouter.bilan.ecartees > 1 ? "s" : ""} de côté</li>}
            </ul>
            <p className="muted">Les autres lignes de la grille ne changent pas. Les devis et accords déjà faits gardent leurs prix.</p>
            {validiteDepassee(validite.au, aujourdhui) && <p className="igr-note">Attention : cette grille n’est plus valable depuis le {new Date(validite.au).toLocaleDateString("fr-FR")}.</p>}
            {bandeau}
            <div className="igr-pied">
              <button type="button" className="secondary" onClick={() => { setEtape(3); setMessage(null); }} disabled={!!occupe}>Précédent</button>
              <span className="row">
                {onBrouillon && (
                  <button type="button" className="secondary" disabled={!!occupe || !lignes.length}
                    onClick={() => garderBrouillon(nouveauBrouillon(lignes), `Brouillon enregistré${brouillonSurCetAppareil ? " sur cet appareil" : ""} : la grille n’a pas changé. Vous pourrez reprendre la relecture plus tard.`)}>
                    Enregistrer en brouillon
                  </button>
                )}
                <button type="button" className="secondary" disabled={!!occupe || apercu.ajouter.bilan.ajoutees === 0} onClick={() => valider("ajouter")}>Ajouter les lignes validées</button>
                <button type="button" disabled={!!occupe || apercu.mettre_a_jour.bilan.ajoutees + apercu.mettre_a_jour.bilan.modifiees === 0} onClick={() => valider("mettre_a_jour")}>Mettre à jour la grille</button>
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Choix de la colonne d'un champ, avec un exemple de valeur. */
function SelectColonne({ champ, reperage, source, valeur, onChange, attention }: {
  champ: Champ; reperage: Reperage; source: Source; valeur: number | undefined; onChange: (v: string) => void; attention?: boolean;
}) {
  // Exemple pris sur une ligne de données (pas un titre de partie comme « Panier A – Unifocaux »)
  const exemple = (i: number) => source.tableau.find((l, k) => k !== reperage.ligneTitres && l.filter(Boolean).length > 1 && l[i])?.[i] ?? "";
  return (
    <label className={`igr-champ${attention ? " attention" : ""}`}>
      {LIBELLE_CHAMP[champ]}
      <select value={valeur === undefined ? "" : String(valeur)} onChange={(e) => onChange(e.target.value)}>
        <option value="">— Aucune colonne —</option>
        {reperage.entetes.map((t, i) => {
          const ex = exemple(i);
          return <option key={i} value={i}>{t}{ex && ex !== t ? ` (ex. ${ex.slice(0, 30)})` : ""}</option>;
        })}
      </select>
    </label>
  );
}

const STATUT: Record<Statut, { libelle: string; classe: string }> = {
  nouvelle: { libelle: "Nouvelle ligne", classe: "succes" },
  modifiee: { libelle: "Prix modifié", classe: "attention" },
  presente: { libelle: "Déjà présente", classe: "" },
  a_verifier: { libelle: "À vérifier", classe: "danger" },
};

/** Une ligne de l'import : correction en ligne, case « Garder », origine et ce qui était écrit dans le fichier. */
function LigneRelue({ c, onCorriger, onGarder, onConfirmer, onChoisir }: {
  c: LigneClassee; onCorriger: (champ: ChampLigne, v: string) => void; onGarder: (g: boolean) => void; onConfirmer: () => void; onChoisir: () => void;
}) {
  const l = c.ligne;
  const supplement = l.section === "Suppléments";
  // « C'est vérifié » seulement quand il lève un doute de la ligne elle-même (pas un verre visé deux fois)
  const leveUnDoute = l.motifs.length > 0 && confirmer(l) !== l;
  const champ = (k: ChampLigne, libelle: string, etroit = false) => (
    <label className={`igr-champ${etroit ? " etroit" : ""}`}>{libelle}
      <input type="text" value={String(l[k as keyof LigneImport] ?? "")} onChange={(e) => onCorriger(k, e.target.value)} disabled={!l.garder} />
    </label>
  );
  return (
    <li className={`igr-ligne${l.garder ? "" : " ecartee"}`}>
      <div className="row between">
        <label className="igr-case">
          <input type="checkbox" checked={l.garder} onChange={(e) => onGarder(e.target.checked)} />
          <span>{l.garder ? "Garder" : "Laissée de côté"}</span>
        </label>
        <span className="row">
          <small className="muted">{l.origine}</small>
          <span className={`chip ${STATUT[c.statut].classe}`}>{STATUT[c.statut].libelle}</span>
        </span>
      </div>
      <div className="igr-champs">
        {champ("libelle", supplement ? "Supplément" : "Verre (libellé)")}
        {supplement ? champ("couleurs", "Couleurs") : <>{champ("reference", "Référence")}{champ("indice", "Indice", true)}{champ("traitements", "Traitements inclus")}</>}
        <label className="igr-champ">Partie de la grille
          <select value={l.section ?? ""} onChange={(e) => onCorriger("section", e.target.value)} disabled={!l.garder}>
            <option value="">— À choisir —</option>
            {SECTIONS_GRILLE.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <label className="igr-champ etroit">Prix TTC par verre
          <span className="igr-saisie"><input type="text" inputMode="decimal" value={l.prix} onChange={(e) => onCorriger("prix", e.target.value)} disabled={!l.garder} /><span>€</span></span>
        </label>
      </div>
      {(l.extrait || c.ancienPrix) && (
        <p className="igr-extrait">
          {l.extrait && <>Écrit dans le fichier : « {l.extrait} »</>}
          {c.ancienPrix && <> · Prix actuel de la grille : {euros(c.ancienPrix)}</>}
        </p>
      )}
      {c.raisons.length > 0 && <ul className="igr-raisons">{c.raisons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {c.statut === "a_verifier" && l.garder && (c.conflit || leveUnDoute) && (
        <div className="row">
          {c.conflit ? <button type="button" className="secondary petit" onClick={onChoisir}>Garder ce prix</button>
            : <button type="button" className="secondary petit" onClick={onConfirmer}>C’est vérifié</button>}
        </div>
      )}
    </li>
  );
}
