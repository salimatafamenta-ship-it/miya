"use client";
import { FileText, Upload, X } from "lucide-react";

import { useEffect, useRef, useState } from "react";
import { typeProposePourFichier, type TypePieceDossier } from "@/lib/nom-document";
import { LIMITE_ENVOI, tailleEnClair } from "@/lib/envoi-formulaire";
import { LIMITE_DOCUMENT } from "@/lib/envoi-direct";

// « Facture » : une facture ajoutée dans l'onglet Documents reste reconnue comme la facture (nom et genre « facture »)
export const TYPES_PIECE = ["Ordonnance", "Carte mutuelle", "Attestation Vitale", "Devis signé", "Accord PEC", "Facture", "Autre"] as const satisfies readonly TypePieceDossier[];

type Piece = { id: string; fichier: File; type: string; apercu: string };

// Vercel refuse les envois de plus de ~4,5 Mo : les photos sont allégées dans le navigateur
const LIMITE = LIMITE_ENVOI;
const COTE_MAX = 2200;

/** Une photo de 700 Ko ou plus, réduite (2200 px au plus, JPEG) ; un PDF ou une image illisible : tel quel. */
export async function alleger(f: File): Promise<File> {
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
    return f; // format non lisible par le navigateur (ex. HEIC) : envoyé tel quel
  }
}

const taille = (o: number) => (o > 1024 * 1024 ? `${(o / 1024 / 1024).toFixed(1)} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`);

/**
 * Type proposé d'après ce que le nom du fichier affirme (« Facture_5409.pdf » : Facture ; « MARTIN SOPHIE ORDOS
 * LUNETTES 2026.jpg » : Ordonnance) ; « PEC » ou « attestation » seuls : Autre (lib/nom-document.ts).
 */
const typeParDefaut = (nom: string, dejaOrdonnance: boolean): string => typeProposePourFichier(nom, dejaOrdonnance);

/**
 * Pièces jointes à ajouter en plusieurs fois : aperçu, type de chaque pièce, retrait avant l'envoi.
 * Les fichiers partent dans le champ `name`, leurs types dans `${name}_type` (même ordre).
 */
export function PiecesJointes({ name, texte = "Ordonnance, carte mutuelle, devis signé…", sansType = false, types = TYPES_PIECE, deviner = typeParDefaut, changer, envoiAPart = false }: {
  name: string; texte?: string; /** Pas de type par pièce (ex. captures pour un ticket) */ sansType?: boolean;
  /** Types proposés pour chaque pièce (Nouvelle vente propose sa propre liste) et type deviné d'après le nom du fichier. */
  types?: readonly string[]; deviner?: (nom: string, dejaOrdonnance: boolean) => string;
  /** Appelé quand la liste des fichiers du formulaire change (Nouvelle vente : résumé et poids de l'envoi à jour). */
  changer?: () => void;
  /** L'écran envoie à part les documents trop lourds pour un seul envoi (lib/envoi-direct.ts) : seul un document de plus de 20 Mo bloque. */
  envoiAPart?: boolean;
}) {
  const [pieces, setPieces] = useState<Piece[]>([]);
  const [survol, setSurvol] = useState(false);
  const [prepa, setPrepa] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const selection = useRef<HTMLInputElement>(null);
  const prevenir = useRef(changer);
  prevenir.current = changer;

  // Le vrai champ du formulaire reflète la liste affichée
  useEffect(() => {
    if (!champ.current) return;
    const dt = new DataTransfer();
    pieces.forEach((p) => dt.items.add(p.fichier));
    champ.current.files = dt.files;
    prevenir.current?.();
  }, [pieces]);

  // Formulaire envoyé puis remis à zéro : la liste aussi. Un formulaire qui garde sa saisie après une erreur (remise à
  // zéro annulée, comme Nouvelle vente) garde aussi ses pièces : rien ne disparaît sans que l'opticien le voie.
  useEffect(() => {
    const form = champ.current?.form;
    if (!form) return;
    const vider = (e: Event) => {
      if (e.defaultPrevented) return;
      setPieces((avant) => { avant.forEach((p) => URL.revokeObjectURL(p.apercu)); return []; });
    };
    form.addEventListener("reset", vider);
    return () => form.removeEventListener("reset", vider);
  }, []);

  // Libère les aperçus quand le composant disparaît
  const liste = useRef(pieces);
  liste.current = pieces;
  useEffect(() => () => liste.current.forEach((p) => URL.revokeObjectURL(p.apercu)), []);

  async function ajouter(fichiers: FileList | File[] | null) {
    const tous = Array.from(fichiers ?? []).filter((f) => f.type.startsWith("image/") || f.type === "application/pdf");
    if (!tous.length) return;
    setPrepa(true);
    const legers = await Promise.all(tous.map(alleger));
    setPrepa(false);
    setPieces((avant) => {
      let ordo = avant.some((p) => p.type.startsWith("Ordonnance"));
      return [...avant, ...legers.map((f) => {
        const type = sansType ? "Autre" : deviner(f.name, ordo);
        if (type.startsWith("Ordonnance")) ordo = true;
        return { id: crypto.randomUUID(), fichier: f, type, apercu: URL.createObjectURL(f) };
      })];
    });
  }

  function retirer(id: string) {
    setPieces((avant) => {
      const p = avant.find((x) => x.id === id);
      if (p) URL.revokeObjectURL(p.apercu);
      return avant.filter((x) => x.id !== id);
    });
  }

  const total = pieces.reduce((s, p) => s + p.fichier.size, 0);

  return (
    <div className="stack pieces">
      <input ref={champ} type="file" name={name} multiple hidden tabIndex={-1} aria-hidden />
      <div className={`dropzone pieces-depot${survol ? " survol" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setSurvol(true); }}
        onDragLeave={() => setSurvol(false)}
        onDrop={(e) => { e.preventDefault(); setSurvol(false); ajouter(e.dataTransfer.files); }}>
        <input ref={selection} type="file" multiple accept="image/*,application/pdf" hidden tabIndex={-1}
          onChange={(e) => { ajouter(e.target.files); e.target.value = ""; }} />
        <span className="pieces-depot-icone"><Upload size={24} strokeWidth={1.75} aria-hidden /></span>
        <strong>{prepa ? "Préparation des fichiers…" : pieces.length ? "Ajouter d’autres documents" : texte}</strong>
        <span className="muted">Photo ou PDF, un ou plusieurs à la fois.</span>
        <button type="button" className="btn secondaire" onClick={() => selection.current?.click()} disabled={prepa}>Choisir des fichiers</button>
        <span className="muted pieces-glisser">Vous pouvez également les glisser ici.</span>
        {prepa && <span className="sr-only" role="status">Préparation des fichiers.</span>}
      </div>

      {!!pieces.length && (
        <ul className="pieces-liste">
          {pieces.map((p, i) => (
            <li key={p.id}>
              <a href={p.apercu} target="_blank" rel="noreferrer" className="pieces-vignette" title="Voir">
                {p.fichier.type.startsWith("image/") ? <img src={p.apercu} alt={p.fichier.name} /> : <span className="pieces-pdf"><FileText size={22} strokeWidth={1.75} aria-hidden />PDF</span>}
              </a>
              <div className="stack pieces-info">
                <span className="pieces-nom">{p.fichier.name}</span>
                <span className="muted">{taille(p.fichier.size)}</span>
                {sansType ? <input type="hidden" name={`${name}_type`} value="Autre" /> : (
                  <select name={`${name}_type`} value={p.type} aria-label={`Type du document ${i + 1}`}
                    onChange={(e) => setPieces((l) => l.map((x) => (x.id === p.id ? { ...x, type: e.target.value } : x)))}>
                    {types.map((t) => <option key={t}>{t}</option>)}
                  </select>
                )}
              </div>
              <button type="button" className="secondary petit" onClick={() => retirer(p.id)} aria-label={`Retirer ${p.fichier.name}`}><X size={18} strokeWidth={1.75} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      {!!pieces.length && (envoiAPart ? (() => {
        const enTrop = pieces.find((p) => p.fichier.size > LIMITE_DOCUMENT);
        return <p className={enTrop ? "error" : "muted"}>
          {pieces.length} document(s) · {taille(total)}
          {enTrop ? ` — « ${enTrop.fichier.name} » dépasse ${tailleEnClair(LIMITE_DOCUMENT)} : remplacez-le par une version plus légère.`
            : total > LIMITE ? " — les plus lourds partiront à part : l’envoi prendra quelques secondes de plus." : ""}
        </p>;
      })() : (
        <p className={total > LIMITE ? "error" : "muted"}>
          {pieces.length} document(s) · {taille(total)}
          {total > LIMITE ? " — trop lourd pour un seul envoi : retirez un PDF et ajoutez-le ensuite depuis le dossier." : ""}
        </p>
      ))}
    </div>
  );
}
