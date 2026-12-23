"use client";
// Nouvelle vente, mode « Conversation avec Miya » : l'opticien écrit librement et joint ses pièces ; Miya lit le tout
// en un seul appel et dit ce qu'elle a compris. Rien n'est créé ni lancé d'ici : ce qui est compris remplit le
// formulaire « Un dossier à la fois » (ou « Plusieurs dossiers », une ligne par client), que l'opticien relit et envoie.
// Avant d'ouvrir le formulaire, le même client est cherché parmi les dossiers du magasin.
import { LoaderCircle, MonitorPlay } from "lucide-react";
import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { PiecesJointes } from "@/components/PiecesJointes";
import { COUVERTURES, TYPES_PIECE_VENTE } from "@/lib/vente";
import { CHAMPS_VENTE, typePieceDevine } from "@/lib/vente-formulaire";
import { aCompleter, choixDuLot, lignesDuLot, nomComplet, nonReprisDansLot, organismeDuClient, typeDePiece, type Certitude } from "@/lib/vente-conversation";
import { comprendreVente, reprendreMissionVente, type ClientConversation, type ReponseConversation, type ResultatReprise } from "./conversation-actions";
import type { LotPrerempli, PreremplissageVente } from "./contexte-conversation";
import type { DonneesVente } from "./FormulaireVente";

type Lecture = Extract<ReponseConversation, { ok: true }> & { fichiers: File[]; types: string[] };
type Message = { cle: string; cote: "moi" | "miya"; texte: string; heure: string; lecture?: Lecture; echec?: boolean };

const heure = () => new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const jour = (iso: string) => (iso ? new Date(iso).toLocaleDateString("fr-FR") : "");
const CERTITUDE: Record<Certitude, string> = {
  naissance: "même nom et même date de naissance",
  nom_prenom: "même nom et même prénom",
  nom: "même nom : vérifiez le prénom",
};
const STATUT_MISSION: Record<string, string> = { a_valider: "attend votre validation", echec: "arrêtée en échec", besoin_humain: "attend votre réponse", en_pause: "en pause" };

/** Le type proposé à l'écran pour chaque pièce, dans l'ordre (même règle que le dépôt des pièces). */
function typesProposes(fichiers: File[]): string[] {
  let ordo = false;
  return fichiers.map((f) => { const t = typePieceDevine(f.name, ordo); if (t.startsWith("Ordonnance")) ordo = true; return t; });
}
/** Les pièces de CE client seulement (numéros rendus par Miya et vérifiés), avec le type retenu. */
function piecesDuClient(l: Lecture, c: ClientConversation) {
  const proposes = typesProposes(l.fichiers);
  return c.pieces.flatMap((p) => {
    const fichier = l.fichiers[p.numero - 1];
    return fichier ? [{ fichier, type: typeDePiece(l.types[p.numero - 1] ?? "", proposes[p.numero - 1], p.type) }] : [];
  });
}

export function ConversationVente({ donnees, remplir, remplirLot, formulaireVide }: {
  donnees: DonneesVente;
  /** Ouvre « Un dossier à la fois » prérempli pour un client. */
  remplir: (p: PreremplissageVente) => void;
  /** Ouvre « Plusieurs dossiers » prérempli, une ligne par client. */
  remplirLot: (l: LotPrerempli) => void;
  /** Revient au formulaire, sans rien changer à ce qui y est déjà saisi. */
  formulaireVide: () => void;
}) {
  const apercu = donnees.apercu ?? false;
  const form = useRef<HTMLFormElement>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [brouillon, setBrouillon] = useState("");
  const [envoi, setEnvoi] = useState(false);
  // Les messages déjà compris : Miya relit toute la conversation à chaque envoi (« c'est Dupont, pas Dupond »)
  const [historique, setHistorique] = useState<string[]>([]);
  const derniere = messages.find((m) => m.lecture)?.cle;

  async function envoyer(e?: FormEvent) {
    e?.preventDefault();
    const f = form.current;
    if (!f || envoi || apercu) return;
    const fd = new FormData(f);
    const texte = brouillon.trim();
    const fichiers = fd.getAll("pieces").filter((x): x is File => typeof x !== "string" && x.size > 0);
    if (!texte && !fichiers.length) return;
    const types = fd.getAll("pieces_type").map(String);
    fd.set("message", [...historique, texte].filter(Boolean).join("\n\n"));
    setEnvoi(true);
    setMessages((m) => [{ cle: crypto.randomUUID(), cote: "moi", heure: heure(), texte: texte || `${fichiers.length} pièce(s) jointe(s)` }, ...m]);
    let rep: ReponseConversation;
    try {
      rep = await comprendreVente(fd);
    } catch {
      rep = { ok: false, message: "La connexion a été interrompue. Votre message et vos pièces sont gardés ici : réessayez dans un instant, ou remplissez le formulaire vous-même." };
    }
    if (rep.ok) {
      const lu = rep;
      setHistorique((h) => [...h, texte].filter(Boolean));
      setBrouillon("");
      setMessages((m) => [{ cle: crypto.randomUUID(), cote: "miya", heure: heure(), texte: lu.reponse, lecture: { ...lu, fichiers, types } }, ...m]);
    } else {
      // Rien n'est perdu : le texte reste dans la zone d'écriture, les pièces restent jointes
      setMessages((m) => [{ cle: crypto.randomUUID(), cote: "miya", heure: heure(), texte: rep.message, echec: true }, ...m]);
    }
    setEnvoi(false);
  }

  const ouvrir = (l: Lecture, c: ClientConversation) => remplir({ client: c, pieces: piecesDuClient(l, c) });
  const ouvrirLot = (l: Lecture, clients: ClientConversation[]) => {
    const pieces = new Map(clients.flatMap((c) => piecesDuClient(l, c).map((p) => [p.fichier, p.type] as const)));
    remplirLot({
      choix: choixDuLot(clients),
      lignes: lignesDuLot(clients, donnees.organismes, (n) => {
        const fichier = l.fichiers[n - 1];
        return fichier ? { fichier, type: pieces.get(fichier) || "Autre", nom: fichier.name } : null;
      }, () => crypto.randomUUID()),
      // Pour le bandeau du lot : le point compris pour chacun et ce que le lot ne reprend pas
      clients: clients.map((c) => {
        const d = donnees.departs.find((x) => x.id === c.choix);
        return { beneficiaire: nomComplet(c) || "Client sans nom", choix: d ? `${d.numero}. ${d.label}` : "", nonRepris: nonReprisDansLot(c) };
      }),
    });
  };

  return (
    <div className="vente-colonnes vente-conv-colonnes">
      <section className="carte vente-section vente-conv stack" aria-labelledby="vente-conv-titre">
        <header className="vente-page-tete">
          <h2 id="vente-conv-titre">Conversation avec Miya</h2>
          <p className="vente-aide">Dites à Miya ce qu’il faut faire, comme à une collègue. Elle remplit le formulaire de vente ; vous le relisez et l’envoyez vous-même.</p>
        </header>
        <ul className="bulles" aria-label="Conversation avec Miya" aria-live="polite">
          {envoi && <li className="bulle miya"><span className="qui">Miya</span><p className="vente-conv-attente"><LoaderCircle size={18} strokeWidth={1.75} className="vente-spinner" aria-hidden /> Miya lit votre message…</p></li>}
          {messages.map((m) => (
            <li key={m.cle} className={`bulle ${m.cote}${m.echec ? " vente-conv-echec" : ""}`}>
              <span className="qui">{m.cote === "moi" ? "Vous" : "Miya"} · {m.heure}</span>
              <p className="pre" role={m.echec ? "alert" : undefined}>{m.texte}</p>
              {m.echec && <button type="button" className="btn secondaire" onClick={formulaireVide}>Remplir le formulaire moi-même</button>}
              {m.lecture && <Compris lecture={m.lecture} active={m.cle === derniere} donnees={donnees} ouvrir={ouvrir} ouvrirLot={ouvrirLot} formulaireVide={formulaireVide} />}
            </li>
          ))}
          {!messages.length && !envoi && <li className="bulle evenement">
            Par exemple : « PEC à faire pour DUPONT Marie, née le 12/03/1980, mutuelle MGEN. L’ordonnance et la carte sont jointes. »
          </li>}
        </ul>
        <form ref={form} className="saisie" onSubmit={envoyer} aria-busy={envoi || undefined}>
          <textarea rows={3} maxLength={4000} aria-label="Message pour Miya" placeholder="Écrivez à Miya : le client, ce qu’il faut faire, sa mutuelle…"
            value={brouillon} onChange={(e) => setBrouillon(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); envoyer(); } }} />
          <PiecesJointes name="pieces" texte="Joindre l’ordonnance, la carte de mutuelle, un devis…" types={TYPES_PIECE_VENTE} deviner={typePieceDevine} />
          <p className="saisie-aide">Miya lit votre message et vos pièces, puis remplit le formulaire. Rien n’est créé ni envoyé tant que vous n’avez pas relu et choisi un bouton.</p>
          {apercu && <p className="vente-garde" role="status"><strong>Aperçu :</strong> rien n’est envoyé à Miya depuis cette page.</p>}
          <div className="row between vente-conv-actions">
            <button type="button" className="btn fantome" onClick={formulaireVide}>Remplir le formulaire moi-même</button>
            <button type="submit" disabled={envoi || apercu} aria-busy={envoi || undefined}>{envoi ? "Miya réfléchit…" : "Envoyer"}</button>
          </div>
        </form>
      </section>
      <aside className="carte vente-section vente-resume" aria-label="Comment ça marche">
        <h2>Comment ça marche</h2>
        <ol className="vente-conv-etapes">
          <li>Écrivez ce qu’il faut faire et joignez les pièces, pour un ou plusieurs clients.</li>
          <li>Miya vérifie si le client a déjà un dossier dans votre magasin.</li>
          <li>Elle remplit le formulaire avec ce qu’elle a compris. Ce qu’elle n’a pas compris reste vide, marqué « À compléter ».</li>
          <li>Vous relisez, puis vous choisissez vous-même : brouillon, préparer sans envoyer ou confier à Miya.</li>
        </ol>
        <p className="vente-aide">Les mêmes autorisations, règles et contrôles que le formulaire s’appliquent. Un appel à Miya est compté dans le budget IA du magasin.</p>
      </aside>
    </div>
  );
}

/** Ce que Miya a compris : un client (formulaire prérempli) ou plusieurs (« Plusieurs dossiers » ou un par un). */
function Compris({ lecture: l, active, donnees, ouvrir, ouvrirLot, formulaireVide }: {
  lecture: Lecture; active: boolean; donnees: DonneesVente;
  ouvrir: (l: Lecture, c: ClientConversation) => void; ouvrirLot: (l: Lecture, c: ClientConversation[]) => void; formulaireVide: () => void;
}) {
  const plusieurs = l.clients.length > 1;
  // Un client qui a très probablement déjà un dossier n'est pas mis d'office dans le lot
  const [inclus, setInclus] = useState<boolean[]>(() => l.clients.map((c) => !c.existants?.some((d) => d.certitude !== "nom")));
  const pl = l.piecesACLasser.length > 1;
  const aClasser = l.piecesACLasser.length > 0 && <p className="vente-garde">
    {pl ? "Pièces" : "Pièce"} n° {l.piecesACLasser.join(", ")} : je ne sais pas à quel client {pl ? "elles appartiennent" : "elle appartient"}.
    Je ne {pl ? "les" : "la"} mets dans aucun dossier : {pl ? "ajoutez-les" : "ajoutez-la"} vous-même au bon client.
  </p>;
  if (!active) return null;
  if (!l.clients.length) {
    return <div className="vente-conv-compris">
      {aClasser}
      <div className="vente-conv-boutons"><button type="button" className="btn secondaire" onClick={formulaireVide}>Remplir le formulaire moi-même</button></div>
    </div>;
  }
  if (!plusieurs) {
    const c = l.clients[0];
    const existe = !!c.existants?.length;
    return <div className="vente-conv-compris">
      <Resume c={c} donnees={donnees} />
      <Existants c={c} />
      {aClasser}
      <div className="vente-conv-boutons">
        <button type="button" className={`btn ${existe ? "secondaire" : "primaire"}`} onClick={() => ouvrir(l, c)}>
          {existe ? "Créer quand même une nouvelle vente" : "Ouvrir le formulaire prérempli"}
        </button>
      </div>
    </div>;
  }
  const choisis = l.clients.filter((_, i) => inclus[i]);
  const memePoint = choixDuLot(l.clients) !== "" || l.clients.every((c) => !c.choix);
  return <div className="vente-conv-compris">
    <p><strong>J’ai compris {l.clients.length} clients différents.</strong> Chacun aura son propre dossier : les informations et les pièces de l’un ne vont jamais à un autre.</p>
    <ol className="vente-conv-clients">
      {l.clients.map((c, i) => <li key={i} className="vente-conv-client">
        <Resume c={c} donnees={donnees} />
        <Existants c={c} />
        <div className="vente-conv-boutons">
          <label className="vente-case"><input type="checkbox" checked={inclus[i]} onChange={(e) => setInclus((x) => x.map((v, j) => (j === i ? e.target.checked : v)))} /><span>Dans « Plusieurs dossiers »</span></label>
          <button type="button" className="btn secondaire" onClick={() => ouvrir(l, c)}>Traiter ce client seul</button>
        </div>
      </li>)}
    </ol>
    {!memePoint && <p className="vente-aide">Ces clients n’en sont pas au même point : dans « Plusieurs dossiers », vous devrez choisir « Où en sont ces dossiers ? » avant d’envoyer, ou traitez-les un par un.</p>}
    {aClasser}
    <div className="vente-conv-boutons">
      <button type="button" className="btn primaire" disabled={!choisis.length} onClick={() => ouvrirLot(l, choisis)}>
        Préparer « Plusieurs dossiers » ({choisis.length} ligne{choisis.length > 1 ? "s" : ""})
      </button>
    </div>
  </div>;
}

function Resume({ c, donnees }: { c: ClientConversation; donnees: DonneesVente }) {
  const d = donnees.departs.find((x) => x.id === c.choix);
  const org = organismeDuClient(c.valeurs, donnees.organismes);
  const manque = aCompleter(c);
  return <>
    <h3 className="vente-sous-titre">{nomComplet(c) || "Client sans nom"}</h3>
    <dl className="vente-recap">
      <div className="vente-recap-ligne"><dt>Où en est le dossier</dt><dd>{d ? `${d.numero}. ${d.label}` : <span className="muted">À choisir</span>}</dd></div>
      <div className="vente-recap-ligne"><dt>Mutuelle</dt><dd>{c.valeurs.couverture === COUVERTURES[3] ? COUVERTURES[3] : [org.mutuelle, org.plateforme === donnees.organismes.inconnue ? "" : org.plateforme === donnees.organismes.autre ? org.plateformeAutre : org.plateforme].filter(Boolean).join(" · ") || <span className="muted">À compléter</span>}</dd></div>
      <div className="vente-recap-ligne"><dt>Équipement</dt><dd>{[c.valeurs.type, c.valeurs.type_optique].filter(Boolean).join(" · ") || <span className="muted">Non précisé</span>}</dd></div>
      <div className="vente-recap-ligne"><dt>Pièces</dt><dd>{c.pieces.length ? `${c.pieces.length} pièce(s)` : <span className="muted">Aucune</span>}</dd></div>
    </dl>
    {manque.length > 0 && <p className="vente-aide"><strong>À compléter :</strong> {manque.map((id) => CHAMPS_VENTE[id].libelle).join(", ")}.</p>}
  </>;
}

/** « Vérifier l'existence du dossier avant toute création » : dossiers du magasin au même nom, et leur mission en attente. */
function Existants({ c }: { c: ClientConversation }) {
  if (c.existants === null) return <p className="vente-garde">Je n’ai pas pu vérifier si ce client a déjà un dossier. Cherchez-le dans <Link href="/espace/dossiers" className="link">Dossiers</Link> avant de créer une nouvelle vente.</p>;
  if (!c.valeurs.nom) return <p className="vente-aide">Sans nom, je ne peux pas vérifier si ce client a déjà un dossier : complétez-le dans le formulaire.</p>;
  if (!c.existants.length) return <p className="vente-aide">Aucun dossier à ce nom dans votre magasin.</p>;
  return <div className="vente-conv-existants">
    <p className="vente-garde"><strong>Ce client a peut-être déjà un dossier.</strong> Complétez-le plutôt que d’en créer un second.</p>
    <ul className="lignes">
      {c.existants.map((d) => <li key={d.id}>
        <span className="ligne-texte"><strong>{d.titre}</strong>
          <small>{d.type} · {d.etape}{d.majLe ? ` · mis à jour le ${jour(d.majLe)}` : ""} · {CERTITUDE[d.certitude]}</small></span>
        <span className="vente-conv-gestes">
          <Link href={`/espace/dossiers/${d.id}`} className="btn secondaire petit">Compléter ce dossier</Link>
          <Link href={`/espace/confier/dossier?dossier=${d.id}`} className="btn fantome petit" title="Confier une tâche à Miya sur ce dossier">Dossier existant</Link>
          {d.mission && <Reprise mission={d.mission} />}
        </span>
      </li>)}
    </ul>
  </div>;
}

/** « Reprendre la mission en attente » : un clic, une seule reprise, avec la garde de la conversation du dossier. */
function Reprise({ mission }: { mission: { id: string; titre: string; statut: string } }) {
  const [etat, setEtat] = useState<ResultatReprise | "envoi" | null>(null);
  if (etat && etat !== "envoi" && etat.ok) {
    return <span className="vente-conv-reprise" role="status">Mission reprise : Miya s’en occupe dès que possible.
      <Link href={`/espace/missions/${etat.missionId}`} className="btn secondaire petit"><MonitorPlay size={16} strokeWidth={1.75} aria-hidden />Suivre Miya en direct</Link></span>;
  }
  return <span className="vente-conv-reprise">
    <button type="button" className="btn secondaire petit" disabled={etat === "envoi"} onClick={async () => {
      setEtat("envoi");
      try { setEtat(await reprendreMissionVente(mission.id)); } catch { setEtat({ ok: false, message: "La connexion a été interrompue : réessayez." }); }
    }}>{etat === "envoi" ? "Reprise…" : "Reprendre la mission en attente"}</button>
    <small className="vente-aide">{mission.titre} · {STATUT_MISSION[mission.statut] ?? mission.statut}</small>
    {etat && etat !== "envoi" && !etat.ok && <small className="error" role="alert">{etat.message}</small>}
  </span>;
}
