import { ArrowLeft, Play } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { etapesDe } from "@/lib/taches-miya";
import { briquesDe, parentsDe } from "@/lib/taches-graphe";
import { montrerTacheMiya, publierTacheMiya, restaurerVersionTache, supprimerTacheMiya, testerTacheMiya } from "../../../actions";
import { EditeurTache } from "./EditeurTache";
import { Planification, type Plan } from "./Planification";

const ERREURS: Record<string, string> = {
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
};

/** Éditeur d'une tâche de Miya : étapes, test dans le navigateur, publication. */
export default async function TacheMiya({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string; detail?: string; restauree?: string }>;
}) {
  const { id } = await params;
  const { erreur, detail, restauree } = await searchParams;
  const { supabase, user } = await requireUser();
  const [{ data: t }, { data: acces }, { data: missions }, { data: minis }, { data: plans }, { data: toutes }, { data: versions }] = await Promise.all([
    supabase.from("savoir_faire").select("*").eq("id", id).eq("owner_id", user.id).maybeSingle(),
    supabase.from("acces").select("id, nom").order("nom"),
    supabase.from("missions").select("id, titre, statut, created_at").contains("donnees", { savoir_faire_id: id })
      .order("created_at", { ascending: false }).limit(5),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure").eq("declencheur", "etape").neq("id", id).order("titre"),
    supabase.from("planifications").select("id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution")
      .eq("savoir_faire_id", id).order("created_at"),
    supabase.from("savoir_faire").select("id, titre, etapes, procedure"),
    supabase.from("savoir_faire_versions").select("id, motif, cree_le, titre, etapes")
      .eq("savoir_faire_id", id).order("cree_le", { ascending: false }).limit(10),
  ]);
  if (!t) notFound();
  // Tâches qui utilisent celle-ci (directement ou par d'autres mini-tâches) : touchées par toute modification
  const parents = parentsDe((toutes ?? []).map((r) => ({ id: r.id, titre: r.titre, etapes: etapesDe(r) })), id);
  const nbBriques = briquesDe(etapesDe(t)).length;

  return (
    <div className="stack-lg">
      <p><Link href="/espace/admin/taches"><ArrowLeft size={18} strokeWidth={1.75} aria-hidden />Tâches de Miya</Link></p>
      <div className="row between">
        <h1>{t.titre} {t.publie ? <span className="badge etape-paye">Publiée</span> : <span className="badge etape-devis">Brouillon</span>}</h1>
        <div className="row">
          <form action={testerTacheMiya.bind(null, t.id)}><button><Play size={20} strokeWidth={1.75} aria-hidden />Tester dans le navigateur</button></form>
          <form action={montrerTacheMiya.bind(null, t.id)}><button className="secondary">Je lui montre</button></form>
          <form action={publierTacheMiya.bind(null, t.id, !t.publie)}>
            <button className="secondary">{t.publie ? "Retirer des opticiens" : "Publier pour les opticiens"}</button>
          </form>
        </div>
      </div>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {restauree && <p className="info" role="status">Version restaurée. La version précédente est conservée dans l'historique ci-dessous.</p>}
      <p className="muted">
        Tester : le robot fait la tâche en suivant vos étapes, vous regardez en direct et pouvez reprendre la main.
        Je lui montre : le robot ouvre le site et enregistre vos gestes, qui remplacent les étapes.
        {nbBriques > 0 && ` Cette tâche utilise ${nbBriques} mini-tâche(s) : pour ne pas les écraser, vos gestes seront enregistrés dans une nouvelle tâche brouillon.`}
      </p>

      {parents.length > 0 && (
        <section className="card stack" aria-labelledby="titre-parents">
          <h2 id="titre-parents">Utilisée par {parents.length} tâche{parents.length > 1 ? "s" : ""}</h2>
          <p className="muted">Toute modification de cette mini-tâche s'applique aussi à ces tâches. Testez-les après l'avoir modifiée.</p>
          <ul>{parents.map((p) => (
            <li key={p.id}>
              <Link href={`/espace/admin/taches/${p.id}`}>{p.titre}</Link>{" "}
              <span className="muted">{p.direct ? "— directement" : `— par une autre mini-tâche (niveau ${p.niveau})`}</span>
            </li>
          ))}</ul>
        </section>
      )}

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

      {!!versions?.length && (
        <section className="card stack" aria-labelledby="titre-versions">
          <h2 id="titre-versions">Versions précédentes</h2>
          <p className="muted">Une version est gardée avant chaque modification. Restaurer remet les étapes et réglages de cette version ; la version actuelle est gardée aussi.</p>
          <ul className="liste-versions">{versions.map((v) => (
            <li key={v.id} className="row between">
              <span>{new Date(v.cree_le).toLocaleString("fr-FR")} · {v.motif} · {etapesDe(v).length} étape(s){v.titre !== t.titre ? ` · « ${v.titre} »` : ""}</span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="secondary">Restaurer</button></form>
            </li>
          ))}</ul>
        </section>
      )}

      <form action={supprimerTacheMiya.bind(null, t.id)}>
        <button className="link">Supprimer cette tâche</button>
      </form>
    </div>
  );
}
