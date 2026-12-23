"use client";
// Un bloc de champs de la fiche (rubrique Équipement, Commande, Prise en charge, Facturation…) : les valeurs en lecture,
// « à compléter » quand elles manquent, et « Modifier » qui ouvre les mêmes champs en saisie. Seuls les champs changés
// (par rapport à ce que l'opticien voyait en ouvrant la saisie) partent au serveur (enregistrerChampsDossier), chacun
// avec la valeur qu'il voyait (« vu:<clé> ») : ce que Miya a noté entre-temps sur un autre champ reste, et une valeur
// qu'elle a notée sur ce champ sans qu'il l'ait vue n'est pas retenue comme une lecture qu'il a corrigée.
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import { enregistrerChampsDossier, type IssueChampsDossier } from "@/app/espace/actions";
import type { TypeChampDossier } from "@/lib/champs-dossier";
import type { MutuelleProposee } from "@/lib/mutuelles-liste";
import { ChoixMutuelle } from "@/components/ChoixMutuelle";

/** Un champ tel que la fiche le montre : valeur affichée, valeur dans la case de saisie, marque de l'opticien. */
export type ChampVu = {
  cle: string; nom: string; type: TypeChampDossier; options: string[];
  saisie: string; affichee: string; absent: boolean;
  /** Date (JJ/MM/AAAA) de la dernière saisie de l'opticien sur ce champ (toujours en place). */
  saisiLe: string | null;
  /** Champ vide dont la valeur est connue ailleurs (demande, facture, suivi de la vente) : d'où vient la valeur affichée. */
  source?: string | null;
  /** Champ « Mutuelle » en texte : la liste déroulante des mutuelles répertoriées (« Autre (l'écrire) » reste possible). */
  mutuelles?: MutuelleProposee[];
};
/** Une ligne en lecture seule autour des champs (état de la demande, paires de la vente, envoi de la facture…). */
export type LigneVue = { label: string; valeur: string; absent?: boolean; detail?: string };

function Lecture({ l }: { l: LigneVue }) {
  return <div className="champs-bloc-ligne">
    <dt>{l.label}</dt>
    <dd className={l.absent ? "valeur-absente" : undefined}>{l.valeur}{l.detail && <small>{l.detail}</small>}</dd>
  </div>;
}

const AIDE_SAISIE: Partial<Record<TypeChampDossier, string>> = { date: "JJ/MM/AAAA", montant: "Ex. 1250,50", nombre: "Ex. 2" };

/** `depart` : la valeur montrée à l'ouverture de la saisie (elle ne bouge plus si la page se rafraîchit entre-temps). */
function Saisie({ c, depart }: { c: ChampVu; depart: string }) {
  // Même nom d'envoi et même valeur (le nom de la mutuelle) ; une valeur hors liste reste choisie telle quelle
  if (c.mutuelles) return <ChoixMutuelle name={c.cle} mutuelles={c.mutuelles} depart={depart} vide="—" />;
  if (c.type === "choix" || c.type === "oui_non") {
    const options = c.type === "oui_non" ? ["Oui", "Non"] : c.options;
    return <select name={c.cle} defaultValue={depart}>
      <option value="">—</option>
      {/* Une valeur enregistrée qui n'est plus dans la liste reste proposée : elle n'est pas perdue */}
      {depart && !options.includes(depart) && <option value={depart}>{depart}</option>}
      {options.map((o) => <option key={o} value={o}>{o}</option>)}
    </select>;
  }
  return <input name={c.cle} defaultValue={depart} autoComplete="off" maxLength={500} placeholder={AIDE_SAISIE[c.type]}
    inputMode={c.type === "montant" || c.type === "nombre" ? "decimal" : c.type === "date" ? "numeric" : undefined} />;
}

export function ChampsDossier({ dossierId, titre, champs, toujoursOuvert = false, avant = [], apres = [] }: {
  dossierId: string; titre?: string; champs: ChampVu[];
  /** Lignes en lecture seule montrées avant et après les champs (elles ne se modifient pas ici). */
  avant?: LigneVue[]; apres?: LigneVue[];
  /** Saisie directement ouverte, sans bouton « Modifier » (déjà dans un bloc dépliable). */
  toujoursOuvert?: boolean;
}) {
  const router = useRouter();
  const formulaire = useRef<HTMLFormElement>(null);
  const [edition, setEdition] = useState(toujoursOuvert);
  // Les valeurs montrées à l'ouverture de la saisie. La page peut se rafraîchir pendant la saisie (autre bloc enregistré,
  // message envoyé, Miya qui note) : seul ce que l'opticien a changé par rapport à CE qu'il a vu part au serveur, jamais
  // une ancienne valeur restée dans une case non touchée (elle écraserait ce que Miya vient de noter).
  const photo = () => Object.fromEntries(champs.map((c) => [c.cle, c.saisie]));
  const [depart, setDepart] = useState<Record<string, string>>(photo);
  const departDe = (c: ChampVu) => depart[c.cle] ?? c.saisie;
  const [issue, setIssue] = useState<IssueChampsDossier | null>(null);
  const [enCours, lancer] = useTransition();
  if (!champs.length && !avant.length && !apres.length) return null;

  const enregistrer = () => {
    const f = formulaire.current;
    if (!f) return;
    const lu = new FormData(f);
    const envoi = new FormData();
    envoi.set("dossier_id", dossierId);
    // Seulement ce que l'opticien a changé par rapport à ce qu'il voyait à l'ouverture
    const vus: Record<string, string> = {};
    let change = false;
    for (const c of champs) {
      if (!lu.has(c.cle)) continue;
      const v = String(lu.get(c.cle) ?? "");
      vus[c.cle] = v;
      if (v.trim() === departDe(c).trim()) continue;
      envoi.set(c.cle, v);
      change = true;
      // Chaque case changée ou vidée part avec la valeur que l'opticien y voyait à l'ouverture : c'est elle, et pas une
      // valeur notée par Miya entre-temps qu'il n'a jamais vue, que Miya ne lui réimposera pas (le serveur vérifie
      // qu'elle est vraie). Une case vide qui montrait une valeur reprise de la demande ou de la facture et qu'il vide :
      // le serveur retient qu'il l'a effacée (elle ne se réaffiche plus)
      envoi.set(`vu:${c.cle}`, departDe(c));
    }
    if (!change) { setIssue({ ok: true, message: "Aucun changement à enregistrer." }); return; }
    lancer(async () => {
      try {
        const r = await enregistrerChampsDossier(envoi);
        setIssue(r);
        if (r.ok) { setDepart((d) => ({ ...d, ...vus })); if (!toujoursOuvert) setEdition(false); router.refresh(); }
      } catch { setIssue({ ok: false, message: "L’enregistrement n’a pas marché. Réessayez dans un instant." }); }
    });
  };

  return <div className="vue-courte champs-bloc">
    {(titre || !toujoursOuvert) && <div className="champs-bloc-tete">
      {titre && <h3>{titre}</h3>}
      {!toujoursOuvert && !edition && champs.length > 0 && <button type="button" className="secondary petit" onClick={() => { setDepart(photo()); setEdition(true); setIssue(null); }}>
        <Pencil size={16} strokeWidth={1.75} aria-hidden />Modifier</button>}
    </div>}
    {issue && <p className={issue.ok ? "champs-bloc-ok" : "error"} role={issue.ok ? "status" : "alert"}>{issue.message}
      {issue.erreurs?.length ? <span className="champs-bloc-erreurs">{issue.erreurs.map((e) => <span key={e}>{e}</span>)}</span> : null}</p>}
    {!edition ? <dl className="lignes-info">
      {avant.map((l, i) => <Lecture key={`avant-${i}`} l={l} />)}
      {champs.map((c) => <div key={c.cle} className="champs-bloc-ligne">
        <dt>{c.nom}</dt>
        <dd className={c.absent ? "valeur-absente" : undefined}>{c.affichee}
          {c.saisiLe ? <small>Saisi par vous le {c.saisiLe}</small> : c.source ? <small>{c.source}</small> : null}</dd>
      </div>)}
      {apres.map((l, i) => <Lecture key={`apres-${i}`} l={l} />)}
    </dl> : (
      <form ref={formulaire} className="champs-dossier" onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
        {champs.map((c) => <label key={c.cle}>{c.nom}<Saisie c={c} depart={departDe(c)} /></label>)}
        <div className="champs-bloc-actions">
          <button className="btn primaire" disabled={enCours}>{enCours ? "Enregistrement…" : "Enregistrer"}</button>
          {!toujoursOuvert && <button type="button" className="secondary" disabled={enCours} onClick={() => { setEdition(false); setIssue(null); }}>Annuler</button>}
        </div>
      </form>
    )}
  </div>;
}
