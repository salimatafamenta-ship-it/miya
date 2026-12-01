import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { Tache, type TacheRow } from "@/components/Tache";
import { ajouterObservation, changerEtape, majPec } from "../../actions";

const PEC_STATUT: Record<string, string> = {
  a_envoyer: "📝 À envoyer", envoyee: "📤 Envoyée", accordee: "✅ Accordée", refusee: "🔴 Refusée",
  annulation_demandee: "↩️ Annulation demandée", annulee: "Annulée",
};
import { ETAPES, ETAPE_LIBELLE } from "@/lib/dossiers";

export default async function DossierPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireUser();

  const { data: d } = await supabase.from("dossiers").select("*").eq("id", id).maybeSingle();
  if (!d) notFound();

  const [{ data: obs }, { data: docs }, { data: taches }, { data: factures }, { data: pecs }] = await Promise.all([
    supabase.from("observations").select("id, auteur, agent_id, texte, created_at").eq("dossier_id", id).order("created_at", { ascending: false }),
    supabase.from("documents").select("id, nom, type, chemin, source, envoye_logiciel, created_at").eq("dossier_id", id).order("created_at", { ascending: false }),
    supabase.from("taches").select("id, titre, detail, type, lien, created_at").eq("dossier_id", id).eq("statut", "a_faire"),
    supabase.from("factures").select("numero, montant_ttc, montant_paye, statut").eq("dossier_id", id),
    supabase.from("prises_en_charge")
      .select("id, organisme, plateforme, numero_pec, montant_demande, montant_accorde, statut, motif, date_validite, created_at")
      .eq("dossier_id", id).order("created_at", { ascending: false }),
  ]);

  // Liens de téléchargement temporaires (1 h) vers le stockage privé
  const liens = new Map<string, string>();
  if (docs?.length) {
    const { data } = await supabase.storage.from("documents").createSignedUrls(docs.map((x) => x.chemin), 3600);
    data?.forEach((s, i) => s.signedUrl && liens.set(docs[i].id, s.signedUrl));
  }

  return (
    <div className="stack-lg">
      <div className="row between">
        <h1>📁 {d.titre}</h1>
        <form action={changerEtape} className="row">
          <input type="hidden" name="dossier_id" value={d.id} />
          <select name="etape" defaultValue={d.etape}>
            {ETAPES.map((e) => <option key={e} value={e}>{ETAPE_LIBELLE[e]}</option>)}
          </select>
          <button className="secondary">Changer d'étape</button>
        </form>
      </div>

      <div className="grid-2">
        <section className="card">
          <h2>Journal d'observations</h2>
          <form action={ajouterObservation} className="stack">
            <input type="hidden" name="dossier_id" value={d.id} />
            <textarea name="texte" rows={2} placeholder="Ajouter une note (appel client, info mutuelle…)" required />
            <button className="secondary">Ajouter la note</button>
          </form>
          <ul className="journal">
            {(obs ?? []).map((o) => (
              <li key={o.id}>
                <span className="muted">
                  {new Date(o.created_at).toLocaleString("fr-FR")} · {o.auteur === "ia" ? `🤖 ${o.agent_id ?? "IA"}` : "👤 Opticien"}
                </span>
                <p className="pre">{o.texte}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="stack-lg">
          <section className="card">
            <h2>À faire</h2>
            {taches?.length ? <ul className="taches">{(taches as TacheRow[]).map((t) => <Tache key={t.id} t={t} />)}</ul>
              : <p className="muted">Aucune tâche en attente.</p>}
          </section>

          <section className="card">
            <div className="row between">
              <h2>Prises en charge</h2>
              <Link href="/espace/agents/prise_en_charge" className="btn secondary">+ Demande / annulation</Link>
            </div>
            {(pecs ?? []).map((p) => (
              <details key={p.id} className="pec">
                <summary>
                  <strong>{PEC_STATUT[p.statut] ?? p.statut}</strong> · {p.organisme} ({p.plateforme})
                  {p.numero_pec && <> · n° {p.numero_pec}</>} · demandé {p.montant_demande ?? "—"} €
                  {p.montant_accorde != null && <> · accordé {p.montant_accorde} €</>}
                  {p.motif && <span className="muted"> — {p.motif}</span>}
                </summary>
                <form action={majPec} className="stack">
                  <input type="hidden" name="pec_id" value={p.id} />
                  <label>Nouveau statut
                    <select name="statut" defaultValue={p.statut}>
                      {Object.entries(PEC_STATUT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <div className="row">
                    <label>N° d'accord<input name="numero_pec" defaultValue={p.numero_pec} /></label>
                    <label>Montant accordé (€)<input name="montant_accorde" size={8} /></label>
                    <label>Valable jusqu'au<input name="date_validite" type="date" defaultValue={p.date_validite ?? ""} /></label>
                  </div>
                  <label>Motif (refus ou annulation)<input name="motif" defaultValue={p.motif} /></label>
                  <button>Mettre à jour</button>
                </form>
              </details>
            ))}
            {!pecs?.length && <p className="muted">Aucune prise en charge pour ce dossier.</p>}
          </section>

          <section className="card">
            <h2>Documents ({docs?.length ?? 0})</h2>
            <ul className="docs">
              {(docs ?? []).map((doc) => (
                <li key={doc.id}>
                  {doc.type.startsWith("image/") && liens.get(doc.id) && <img src={liens.get(doc.id)} alt={doc.nom} />}
                  <a href={liens.get(doc.id)} download={doc.nom}>{doc.type.startsWith("image/") ? "🖼️" : "📎"} {doc.nom}</a>
                  <span className="muted">{doc.source === "email" ? "reçu par email" : "scanné"} · {new Date(doc.created_at).toLocaleDateString("fr-FR")}
                    {doc.envoye_logiciel ? " · ✅ dans le logiciel" : ""}</span>
                </li>
              ))}
            </ul>
          </section>

          {!!factures?.length && (
            <section className="card">
              <h2>Factures</h2>
              <ul>{factures.map((f) => <li key={f.numero}>{f.numero} — {f.montant_ttc} € — payé {f.montant_paye} € — {f.statut}</li>)}</ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
