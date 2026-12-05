import { ListePaginee } from "@/components/ListePaginee";
import { sansEmoji } from "@/lib/affichage-texte";
import Link from "next/link";
import { CheckCheck, ChevronDown, FolderOpen, Hand, Info, MonitorPlay, Play, Workflow } from "lucide-react";
import { requireUser } from "@/lib/supabase/server";
import { annulerMission, relancerMission, verifierEtReprendreMission } from "../actions";

const STATUT: Record<string, string> = {
  a_valider: "À valider", en_attente: "En file", en_cours: "En cours", prise_en_main: "À vous la main",
  terminee: "Terminée", echec: "Échec", besoin_humain: "Besoin de vous", attente_document: "Attente document", annulee: "Arrêtée",
  pause_budget: "En pause (budget)",
};

const ATTENTION = ["a_valider", "prise_en_main", "besoin_humain", "attente_document", "pause_budget"];
const TON: Record<string, string> = { pause_budget: "attention", a_valider: "attention", prise_en_main: "attention", besoin_humain: "attention", attente_document: "attention", terminee: "succes", echec: "danger" };

/** O05 — Ce que Miya fait seule sur le web : PEC, annulations, commandes, archivage. */
export default async function MissionsPage({ searchParams }: { searchParams: Promise<{ vue?: string; info?: string }> }) {
  const { vue = "toutes", info } = await searchParams;
  const { supabase } = await requireUser();
  const { data: missions, error } = await supabase.from("missions")
    .select("id, titre, type, statut, resultat, journal, capture, dossier_id, donnees, created_at, updated_at")
    .order("created_at", { ascending: false }).limit(100);

  const captures = new Map<string, string>();
  const avec = (missions ?? []).filter((m) => m.capture);
  if (avec.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(avec.map((m) => m.capture), 3600);
    data?.forEach((s, i) => s.signedUrl && captures.set(avec[i].id, s.signedUrl));
  }

  const liste = missions ?? [];
  const aVous = liste.filter((m) => ATTENTION.includes(m.statut)).length;
  const vues = [{id:"toutes",label:"Toutes",test:(_:string)=>true},{id:"intervention",label:"À vous",test:(s:string)=>ATTENTION.includes(s)},{id:"actives",label:"En cours",test:(s:string)=>["en_attente","en_cours"].includes(s)},{id:"finies",label:"Terminées",test:(s:string)=>s==="terminee"},{id:"echecs",label:"Échecs / arrêtées",test:(s:string)=>["echec","annulee"].includes(s)}];
  const filtre = vues.find(v=>v.id===vue) ?? vues[0];
  const visibles = liste.filter(m=>filtre.test(m.statut));
  const quand = (iso: string) => new Intl.DateTimeFormat("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Paris" }).format(new Date(iso));

  return (
    <div className="page">
      <header className="page-tete">
        <div>
          <h1>Missions web</h1>
          <p className="page-sous">Demandes et annulations de prise en charge, commandes de verres et archivage dans votre logiciel, faites par Miya dans un navigateur. Chaque mission garde son journal et une capture d&apos;écran finale.</p>
        </div>
      </header>

      {info === "budget" && (
        <p className="notice attention" role="status"><Info size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte">Cette mission a atteint son plafond de dépense : elle reprendra dès que l&apos;équipe Miya aura accordé un supplément. Rien n&apos;est perdu.</span></p>
      )}

      {aVous > 0 && (
        <p className="notice attention" role="status"><Hand size={20} strokeWidth={1.75} aria-hidden />
          <span className="notice-texte"><strong>{aVous} mission{aVous > 1 ? "s" : ""}</strong> attend{aVous > 1 ? "ent" : ""} une action de votre part.</span></p>
      )}

      {!error && <nav className="portail-filtres" aria-label="Filtrer les missions">{vues.map(v=><Link key={v.id} href={`/espace/missions?vue=${v.id}`} className={`btn ${v.id===filtre.id?"primaire":"secondaire"}`} aria-current={v.id===filtre.id?"page":undefined}>{v.label} · {liste.filter(m=>v.test(m.statut)).length}</Link>)}</nav>}
      {error ? <div className="etat erreur" role="alert"><h3>Impossible de charger les missions.</h3><Link className="btn secondaire" href="/espace/missions">Réessayer</Link></div> : !visibles.length ? (
        <div className="etat"><Workflow size={28} strokeWidth={1.75} aria-hidden /><h3>Aucune mission pour l&apos;instant.</h3></div>
      ) : (
        <ListePaginee className="liste-missions" taille={8} libelle="Missions">
          {visibles.map((m) => {
            const r = (m.resultat ?? {}) as { resume?: string; numero?: string; raison?: string; erreur?: string };
            const aVerifier = m.statut === "besoin_humain" && !!(m.donnees as { reprise?: { attente_verification?: boolean } } | null)?.reprise?.attente_verification;
            return (
              <li key={m.id}>
                <details className="depliable" open={ATTENTION.includes(m.statut) || undefined}>
                  <summary>
                    <span className="mission-tete">
                      <span className={`chip ${TON[m.statut] ?? ""}`}>{STATUT[m.statut] ?? m.statut}</span>
                      <span className="mission-titre">{sansEmoji(m.titre)}</span>
                      <small className="muted">{quand(m.updated_at)}</small>
                    </span>
                    <ChevronDown size={20} strokeWidth={1.75} aria-hidden />
                  </summary>
                  <div className="depliable-corps stack">
                    {(r.resume || r.raison || r.erreur) && <p className="pre">{r.resume ?? r.raison ?? r.erreur}{r.numero && `\nN° : ${r.numero}`}</p>}
                    <div className="actions-ligne">
                      <Link href={`/espace/missions/${m.id}`} className="btn primaire">
                        <MonitorPlay size={18} strokeWidth={1.75} aria-hidden />{m.statut === "en_cours" ? "Regarder en direct" : "Voir l'écran et les étapes"}
                      </Link>
                      {aVerifier && (
                        <form action={verifierEtReprendreMission.bind(null, m.id)}>
                          <button className="btn primaire"><CheckCheck size={18} strokeWidth={1.75} aria-hidden />J&apos;ai vérifié, reprendre</button>
                        </form>
                      )}
                      {!aVerifier && ["a_valider", "echec", "besoin_humain", "attente_document", "pause_budget"].includes(m.statut) && (
                        <form action={relancerMission.bind(null, m.id)}>
                          <button className="btn secondaire"><Play size={18} strokeWidth={1.75} aria-hidden />{m.statut === "a_valider" ? "Valider et lancer" : m.statut === "pause_budget" ? "Reprendre" : "Relancer"}</button>
                        </form>
                      )}
                      <form action={annulerMission.bind(null, m.id)}>
                        <button className="btn fantome">
                          {m.statut === "en_cours" || m.statut === "prise_en_main" ? "Arrêter" : "Supprimer"}
                        </button>
                      </form>
                      {m.dossier_id && <Link href={`/espace/dossiers/${m.dossier_id}`} className="btn fantome"><FolderOpen size={18} strokeWidth={1.75} aria-hidden />Voir le dossier</Link>}
                    </div>
                    {captures.get(m.id) && <img src={captures.get(m.id)} alt="Capture finale de la mission" className="capture-mission" />}
                    {Array.isArray(m.journal) && m.journal.length > 0 && (
                      <details><summary className="muted">Journal détaillé ({m.journal.length} étapes)</summary>
                        <ol className="journal">{(m.journal as { texte: string }[]).map((j, i) => <li key={i} className="pre">{sansEmoji(j.texte)}</li>)}</ol>
                      </details>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ListePaginee>
      )}
    </div>
  );
}
