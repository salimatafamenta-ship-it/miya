import { sansEmoji } from "@/lib/affichage-texte";
import Link from "next/link";
import { requireUser } from "@/lib/supabase/server";
import { annulerMission, relancerMission } from "../actions";

const STATUT: Record<string, string> = {
  a_valider: "À valider", en_attente: "En file", en_cours: "En cours", prise_en_main: "À vous la main",
  terminee: "Terminée", echec: "Échec", besoin_humain: "Besoin de vous", attente_document: "Attente document", annulee: "Arrêtée",
};

/** Ce que Claude fait seul sur le web : PEC, annulations, commandes, archivage. */
export default async function MissionsPage() {
  const { supabase } = await requireUser();
  const { data: missions } = await supabase.from("missions")
    .select("id, titre, type, statut, resultat, journal, capture, dossier_id, created_at, updated_at")
    .order("created_at", { ascending: false }).limit(100);

  const captures = new Map<string, string>();
  const avec = (missions ?? []).filter((m) => m.capture);
  if (avec.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(avec.map((m) => m.capture), 3600);
    data?.forEach((s, i) => s.signedUrl && captures.set(avec[i].id, s.signedUrl));
  }

  return (
    <div className="stack-lg">
      <h1>Missions de l'assistant sur le web</h1>
      <p className="muted">Demandes et annulations de prise en charge, commandes de verres et archivage dans votre logiciel,
        faits par Miya dans un navigateur. Chaque mission garde son journal et une capture d'écran finale.</p>
      {(missions ?? []).map((m) => {
        const r = (m.resultat ?? {}) as { resume?: string; numero?: string; raison?: string; erreur?: string };
        return (
          <details key={m.id} className="card">
            <summary className="row between">
              <span><strong>{STATUT[m.statut] ?? m.statut}</strong> — {sansEmoji(m.titre)}</span>
              <span className="muted">{new Date(m.updated_at).toLocaleString("fr-FR")}</span>
            </summary>
            <div className="stack">
              {(r.resume || r.raison || r.erreur) && <p className="pre">{r.resume ?? r.raison ?? r.erreur}{r.numero && `\nN° : ${r.numero}`}</p>}
              <div className="row">
                {["a_valider", "echec", "besoin_humain", "attente_document"].includes(m.statut) && (
                  <form action={relancerMission.bind(null, m.id)}>
                    <button>{m.statut === "a_valider" ? "Valider et lancer" : "Relancer"}</button>
                  </form>
                )}
                <form action={annulerMission.bind(null, m.id)}>
                  <button className="secondary">
                    {m.statut === "en_cours" || m.statut === "prise_en_main" ? "Arrêter" : "Supprimer"}
                  </button>
                </form>
              </div>
              <Link href={`/espace/missions/${m.id}`} className="btn secondary">
                {m.statut === "en_cours" ? "Regarder en direct" : "Voir l'écran et les étapes"}
              </Link>
              {m.dossier_id && <Link href={`/espace/dossiers/${m.dossier_id}`}>Voir le dossier</Link>}
              {captures.get(m.id) && <img src={captures.get(m.id)} alt="Capture finale" style={{ maxWidth: "100%", borderRadius: 8 }} />}
              {Array.isArray(m.journal) && m.journal.length > 0 && (
                <details><summary className="muted">Journal détaillé ({m.journal.length} étapes)</summary>
                  <ol>{(m.journal as { texte: string }[]).map((j, i) => <li key={i} className="pre">{sansEmoji(j.texte)}</li>)}</ol>
                </details>
              )}
            </div>
          </details>
        );
      })}
      {!missions?.length && <p className="muted">Aucune mission pour l'instant.</p>}
    </div>
  );
}
