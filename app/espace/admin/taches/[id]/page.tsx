import { ArrowLeft, CircleCheck, Ellipsis, Info, MonitorPlay, Play } from "lucide-react";
import { BoutonConfirmer } from "@/components/BoutonConfirmer";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { etapesDe } from "@/lib/taches-miya";
import { briquesDe, parentsDe } from "@/lib/taches-graphe";
import { montrerTacheMiya, publierTacheMiya, restaurerVersionTache, supprimerTacheMiya, testerTacheMiya } from "../../../actions";
import { EditeurTache } from "./EditeurTache";
import { OngletsTache } from "./OngletsTache";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { mettreAuPropre, lancerSavoirFaire } from "../../../actions";

const ERREURS: Record<string, string> = {
  site: "Choisissez d'abord le site de la tâche (et enregistrez).",
  etapes: "Écrivez au moins une étape (et enregistrez) avant de tester.",
  utilisee: "Cette mini-tâche est encore utilisée par d'autres tâches (liste ci-dessous) : retirez-la d'abord de ces tâches. Rien n'a été supprimé.",
  restauration: "Restauration ou suppression impossible.",
};

/** Éditeur d'une tâche de Miya : étapes, test dans le navigateur, publication. */
export default async function TacheMiya({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ erreur?: string; detail?: string; restauree?: string; cree?: string }>;
}) {
  const { id } = await params;
  const { erreur, detail, restauree, cree } = await searchParams;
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
    <div className="page editeur-page">
      <Link href="/espace/admin/taches" className="retour"><ArrowLeft size={20} strokeWidth={1.75} aria-hidden />Tâches de Miya</Link>
      <header className="page-tete">
        <div>
          <h1>{t.titre}</h1>
          <p className="page-sous actions-ligne">
            {t.publie ? <span className="chip succes">Publiée</span> : <span className="chip">Brouillon</span>}
            <span>{etapesDe(t).length} étape{etapesDe(t).length > 1 ? "s" : ""}{nbBriques > 0 ? ` · ${nbBriques} mini-tâche${nbBriques > 1 ? "s" : ""}` : ""}</span>
          </p>
        </div>
        <div className="actions-ligne actions-editeur">
          <FormulaireActionProtegee action={testerTacheMiya.bind(null,t.id)} libelle="Tester dans le navigateur" attente="Création de l’essai…" icone={<Play size={18} aria-hidden/>}/>
          <FormulaireActionProtegee action={montrerTacheMiya.bind(null,t.id)} libelle="Je lui montre" attente="Création de la démonstration…" bouton="btn secondaire" icone={<MonitorPlay size={18} aria-hidden/>}/>
          {!t.publie && (
            <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, true)} className="btn secondaire" message="Publier cette tâche pour les opticiens autorisés ? Vérifiez que vous avez enregistré et testé la procédure.">Publier pour les opticiens</BoutonConfirmer>
          )}
          <details className="menu-actions">
            <summary className="btn fantome" aria-label="Autres actions"><Ellipsis size={20} strokeWidth={1.75} aria-hidden />Autres actions</summary>
            <div className="menu-actions-liste">
              {t.publie && (
                <BoutonConfirmer action={publierTacheMiya.bind(null, t.id, false)} className="btn fantome"
                  message="Retirer cette tâche des opticiens ? Elle ne sera plus proposée dans leur espace.">Retirer des opticiens</BoutonConfirmer>
              )}
              <BoutonConfirmer action={supprimerTacheMiya.bind(null, t.id)} className="btn fantome danger-texte"
                message="Supprimer cette tâche ? Si elle est utilisée par une autre tâche, la suppression sera refusée. Une version est conservée pour restauration.">Supprimer cette tâche</BoutonConfirmer>
            </div>
          </details>
        </div>
      </header>
      {erreur && ERREURS[erreur] && <p className="error" role="alert">{ERREURS[erreur]}{detail ? ` ${detail}` : ""}</p>}
      {cree && <p className="notice succes" role="status"><CircleCheck size={18} aria-hidden/><span>Procédure enregistrée. Vérifiez ses étapes avant de la tester.</span></p>}
      {restauree && <p className="notice succes" role="status"><CircleCheck size={20} strokeWidth={1.75} aria-hidden /><span className="notice-texte">Version restaurée. La version précédente est conservée dans l&apos;historique.</span></p>}
      <details className="notice bloc">
        <summary className="actions-ligne"><Info size={20} strokeWidth={1.75} aria-hidden /><span>Tester ou montrer : comment ça marche</span></summary>
        <p className="muted">
          Tester : le robot fait la tâche en suivant vos étapes, vous regardez en direct et pouvez reprendre la main.
          Je lui montre : le robot ouvre le site et enregistre vos gestes, qui remplacent les étapes.
          {nbBriques > 0 && ` Cette tâche utilise ${nbBriques} mini-tâche(s) : pour ne pas les écraser, vos gestes seront enregistrés dans une nouvelle tâche brouillon.`}
        </p>
      </details>

      <OngletsTache />

      {parents.length > 0 && (
        <section className="card stack" data-section-tache="general" aria-labelledby="titre-parents">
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

      <section className="carte" data-section-tache="general">
        <h2>Exécution</h2><p className="muted">Les déclenchements sont définis dans les informations générales. Les horaires sont gérés dans Automatiser Miya.</p>
        <Link href="/espace/admin/automatisations" className="btn secondaire">Consulter les automatisations{plans?.length ? " ("+plans.length+")" : ""}</Link>
        {!t.declencheur || t.declencheur === "manuel" ? <details className="depliable"><summary>Actions sur la procédure enregistrée</summary><div className="depliable-corps stack">
          <FormulaireActionProtegee action={lancerSavoirFaire.bind(null,t.id)} libelle="Lancer maintenant" attente="Création de la mission…" bouton="btn secondaire"/>
          {!Array.isArray(t.etapes)||!t.etapes.length ? <FormulaireActionProtegee action={mettreAuPropre.bind(null,t.id)} libelle="Mettre au propre avec Miya" attente="Reformulation…" bouton="btn secondaire"/> : <p className="muted">La reformulation automatique du texte est réservée aux anciennes procédures non structurées, afin de préserver les mini-tâches.</p>}
        </div></details>:null}
      </section>

      <section className="carte" id="essais" data-section-tache="essais">
          <h2>Derniers essais</h2>
          {missions?.length ? <ul className="lignes">{missions.map((m) => (
            <li key={m.id}><Link href={`/espace/missions/${m.id}`}>{m.titre}</Link> — {m.statut} · {new Date(m.created_at).toLocaleString("fr-FR")}</li>
          ))}</ul> : <p className="muted">Aucun essai enregistré.</p>}
        </section>

      {!!versions?.length && (
        <section className="card stack" data-section-tache="essais" aria-labelledby="titre-versions">
          <h2 id="titre-versions">Versions précédentes</h2>
          <p className="muted">Une version est gardée avant chaque modification. Restaurer remet les étapes et réglages de cette version ; la version actuelle est gardée aussi.</p>
          <ul className="liste-versions">{versions.map((v) => (
            <li key={v.id} className="row between">
              <span>{new Date(v.cree_le).toLocaleString("fr-FR")} · {v.motif} · {etapesDe(v).length} étape(s){v.titre !== t.titre ? ` · « ${v.titre} »` : ""}</span>
              <form action={restaurerVersionTache.bind(null, v.id)}><button className="btn secondaire petit">Restaurer</button></form>
            </li>
          ))}</ul>
        </section>
      )}

    </div>
  );
}
