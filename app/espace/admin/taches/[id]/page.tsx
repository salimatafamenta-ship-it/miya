import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { etapesDe } from "@/lib/taches-miya";
import { montrerTacheMiya, publierTacheMiya, supprimerTacheMiya, testerTacheMiya } from "../../../actions";
import { EditeurTache } from "./EditeurTache";
import { Planification, type Plan } from "./Planification";

const ERREURS: Record<string, string> = {
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
};

/** Éditeur d'une tâche de Miya : étapes, test dans le navigateur, publication. */
export default async function TacheMiya({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string }>;
}) {
  const { id } = await params;
  const { erreur } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: t }, { data: acces }, { data: missions }, { data: minis }, { data: plans }] = await Promise.all([
    supabase.from("savoir_faire").select("*").eq("id", id).eq("owner_id", user.id).maybeSingle(),
    supabase.from("acces").select("id, nom").order("nom"),
    supabase.from("missions").select("id, titre, statut, created_at").contains("donnees", { savoir_faire_id: id })
      .order("created_at", { ascending: false }).limit(5),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure").eq("declencheur", "etape").neq("id", id).order("titre"),
    supabase.from("planifications").select("id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution")
      .eq("savoir_faire_id", id).order("created_at"),
  ]);
  if (!t) notFound();

  return (
    <div className="stack-lg">
      <p><Link href="/espace/admin/taches">← Tâches de Miya</Link></p>
      <div className="row between">
        <h1>🧩 {t.titre} {t.publie ? <span className="badge etape-paye">Publiée</span> : <span className="badge etape-devis">Brouillon</span>}</h1>
        <div className="row">
          <form action={testerTacheMiya.bind(null, t.id)}><button>▶️ Tester dans le navigateur</button></form>
          <form action={montrerTacheMiya.bind(null, t.id)}><button className="secondary">🎓 Je lui montre</button></form>
          <form action={publierTacheMiya.bind(null, t.id, !t.publie)}>
            <button className="secondary">{t.publie ? "Retirer des opticiens" : "✅ Publier pour les opticiens"}</button>
          </form>
        </div>
      </div>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}</p>}
      <p className="muted">
        ▶️ Tester : le robot fait la tâche en suivant vos étapes, vous regardez en direct et pouvez reprendre la main.
        🎓 Je lui montre : le robot ouvre le site et enregistre vos gestes, qui remplacent les étapes.
      </p>

      <EditeurTache
        id={t.id}
        acces={acces ?? []}
        minis={(minis ?? []).map((m) => ({ id: m.id, titre: m.titre, etapes: etapesDe(m) }))}
        initial={{
          titre: t.titre, description: t.description ?? "", acces_id: t.acces_id, declencheur: t.declencheur ?? "manuel",
          etapes: etapesDe(t),
        }}
      />

      {t.declencheur !== "etape" && <Planification tacheId={t.id} plans={(plans ?? []) as Plan[]} />}

      {!!missions?.length && (
        <section className="card">
          <h2>Derniers essais</h2>
          <ul>{missions.map((m) => (
            <li key={m.id}><Link href={`/espace/missions/${m.id}`}>{m.titre}</Link> — {m.statut} · {new Date(m.created_at).toLocaleString("fr-FR")}</li>
          ))}</ul>
        </section>
      )}

      <form action={supprimerTacheMiya.bind(null, t.id)}>
        <button className="link">Supprimer cette tâche</button>
      </form>
    </div>
  );
}
