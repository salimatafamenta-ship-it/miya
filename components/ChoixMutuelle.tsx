"use client";

import { useRef, useState } from "react";
import { etatDuChoix, libelleMutuelle, mutuelleDeLaListe, type MutuelleProposee } from "@/lib/mutuelles-liste";
import "./choix-mutuelle.css";

/** Valeur de l'option « Autre (l'écrire) » : jamais envoyée (le champ texte prend alors le nom d'envoi). */
const AUTRE = "::autre::";

/**
 * Liste déroulante des mutuelles, comme celle des plateformes : les mutuelles du magasin (ou dont il a l'accès) d'abord,
 * puis les autres, chaque groupe par ordre alphabétique ; la recherche au clavier par les premières lettres est celle
 * du navigateur. « Autre (l'écrire) » ouvre un champ texte pour une mutuelle pas encore répertoriée.
 * Le nom d'envoi (`name`) et la valeur envoyée ne changent pas : le nom de la mutuelle, en texte. Une valeur déjà
 * enregistrée écrite autrement (casse, accents) est reconnue et choisie dans la liste, sans être réécrite tant que
 * l'opticien ne choisit rien ; une valeur qui n'est pas dans la liste reste affichée et choisie (« pas dans la liste »).
 * Contrôlée (`valeur` + `changer`) ou libre (`depart`).
 */
export function ChoixMutuelle({ name, mutuelles, valeur, depart = "", changer, required = false, vide = "Choisir une mutuelle…", libelle, id, court = false }: {
  name?: string;
  mutuelles: readonly MutuelleProposee[];
  valeur?: string;
  depart?: string;
  changer?: (v: string) => void;
  required?: boolean;
  /** Texte de l'option vide (« Choisir une mutuelle… », « Toutes »…). */
  vide?: string;
  /** Nom accessible de la liste, quand elle n'est pas dans un libellé. */
  libelle?: string;
  id?: string;
  /** Le nom seul dans chaque option (colonne étroite, la plateforme suit dans sa propre liste). */
  court?: boolean;
}) {
  const controlee = valeur !== undefined;
  const [interne, setInterne] = useState(depart);
  const actuelle = controlee ? valeur : interne;
  const [autre, setAutre] = useState(false);
  // Au clavier, une liste fermée change à chaque lettre ou flèche : « Autre » ne prend pas la main en passant (le champ
  // texte s'ouvre, la saisie reste sur la liste ; Entrée ou Tab y mène). À la souris ou au doigt, il la prend aussitôt.
  const [prendreLaMain, setPrendreLaMain] = useState(false);
  const auClavier = useRef(false);
  const champAutre = useRef<HTMLInputElement>(null);
  const { groupes, reconnue, horsListe: horsListeBrut, valeurOption } = etatDuChoix(autre ? "" : actuelle, mutuelles);
  const horsListe = autre ? "" : horsListeBrut;
  const poser = (v: string) => { if (!controlee) setInterne(v); changer?.(v); };
  // Le choix en entier au survol, quand la liste est trop étroite pour l'afficher
  const titre = autre ? undefined : horsListe ? `${horsListe} (pas dans la liste)` : reconnue ? libelleMutuelle(reconnue) : undefined;

  return <>
    <select name={autre ? undefined : name} id={id} value={autre ? AUTRE : actuelle} required={required && !autre} aria-label={libelle} title={titre}
      onPointerDown={() => { auClavier.current = false; }}
      onKeyDown={(e) => {
        auClavier.current = true;
        if (e.key === "Enter" && autre) { e.preventDefault(); champAutre.current?.focus(); }
      }}
      onChange={(e) => {
        const v = e.target.value;
        // « Autre » : le nom hors liste déjà saisi est gardé pour être corrigé ; sinon le champ texte part vide
        if (v === AUTRE) { setAutre(true); setPrendreLaMain(!auClavier.current); poser(horsListe); return; }
        setAutre(false);
        poser(v);
      }}>
      <option value="">{vide}</option>
      {horsListe && <option value={horsListe}>{horsListe} (pas dans la liste)</option>}
      {groupes.map((g) => <optgroup key={g.titre} label={g.titre}>
        {g.mutuelles.map((m) => <option key={m.nom} value={valeurOption(m)}>{court ? m.nom : libelleMutuelle(m)}</option>)}
      </optgroup>)}
      <option value={AUTRE}>Autre (l’écrire)</option>
    </select>
    {autre && <input ref={champAutre} name={name} className="choix-mutuelle-autre" value={actuelle} required={required} autoComplete="off" maxLength={120}
      autoFocus={prendreLaMain} aria-label="Nom de la mutuelle, lu sur la carte" placeholder="Nom lu sur la carte"
      onChange={(e) => poser(e.target.value)}
      onBlur={(e) => {
        // Un nom écrit qui est en fait dans la liste : il y est choisi (sa plateforme suit, comme un choix dans la liste)
        const m = mutuelleDeLaListe(e.target.value, mutuelles);
        if (m) { setAutre(false); poser(m.nom); }
      }} />}
  </>;
}
