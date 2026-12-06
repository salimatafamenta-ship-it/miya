import Link from "next/link";
import { notFound } from "next/navigation";
import { LIBELLE_TYPE } from "@/lib/categories-acces";
import { requireUser } from "@/lib/supabase/server";
import { FormulaireActionProtegee } from "@/components/FormulaireActionProtegee";
import { formationTache, urlDocumentation, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { ajouterDocumentationPlateforme, retirerDocumentationPlateforme } from "../documentation-actions";

export default async function FichePlateforme({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  const admin = user.app_metadata?.role === "admin";
  const { data: acces } = await supabase.from("acces").select("id, nom, type, interface, consignes")
    .eq("id", id).eq("owner_id", user.id).maybeSingle();
  if (!acces) notFound();
  const { data: comptes } = await supabase.from("acces").select("id, nom, interface")
    .eq("owner_id", user.id).eq("nom", acces.nom).order("interface");
  const ids = comptes?.map((c) => c.id) ?? [id];
  const [{ data: documentation, error }, { data: methodes }, { data: essais }] = await Promise.all([
    supabase.from("documentation_plateforme").select("id, acces_id, titre, url, source, edition, verifie_le").in("acces_id", ids).eq("owner_id", user.id).order("titre"),
    supabase.from("savoir_faire").select("id, owner_id, titre, site, etapes, procedure, publie").eq("site", acces.nom)
      .eq("statut", "valide").or(`owner_id.eq.${user.id},publie.eq.true`).order("titre"),
    admin ? supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
      .in("acces_id", ids).order("created_at", { ascending: false }).limit(50) : Promise.resolve({ data: [] }),
  ]);
  return <div className="page stack">
    <Link href="/espace/acces" className="retour">Sites et accès</Link>
    <header className="page-tete"><div><h1>{acces.nom}</h1><p className="page-sous">{LIBELLE_TYPE[acces.type] ?? acces.type}</p></div></header>
    <section className="carte stack"><h2>Accès du magasin</h2>
      <ul>{(comptes ?? []).map((c) => <li key={c.id}>
        {c.interface ? `Interface ${c.interface}` : c.nom} · <Link href={`/espace/acces?modifier=${c.id}`}>Configurer l’accès</Link>
      </li>)}</ul>
      {acces.consignes && !acces.consignes.startsWith("⭐") && <>
        <h3>Consignes privées de cet accès</h3><p className="pre">{acces.consignes}</p>
      </>}
    </section>
    <section className="carte stack"><h2>Compétences et méthodes</h2>
      {methodes?.length ? <ul>{methodes.map((t) => {
        const formation = formationTache(t, (essais ?? []) as EssaiCatalogue[]);
        return <li key={t.id}>{admin && t.owner_id === user.id ? <Link href={`/espace/admin/taches/${t.id}`}>{t.titre}</Link> : t.titre} · {formation.libelle}</li>;
      })}</ul> : <p>Aucune méthode disponible pour ce site.</p>}
      {admin && <Link href="/espace/admin/taches/points-de-depart#methodes">Associer une méthode ou former Miya</Link>}
    </section>
    {admin && <section className="carte stack"><h2>Derniers essais</h2>
      <ul>{(essais ?? []).slice(0, 10).map((e) => <li key={e.id}>
        <Link href={`/espace/missions/${e.id}`}>{e.type === "apprentissage" ? "Démonstration" : "Essai"}</Link>
        {" · "}{e.statut}{" · "}{new Date(e.created_at).toLocaleDateString("fr-FR")}
      </li>)}</ul>
    </section>}
    <section className="carte stack"><h2>Documentation</h2>
      {error ? <p role="status">Le registre de documentation n’est pas encore disponible.</p> : <>
        <ul>{(documentation ?? []).map((doc) => {
          const lien = urlDocumentation(doc.url);
          return <li key={doc.id}>{lien ? <a href={lien} target="_blank" rel="noopener noreferrer">{doc.titre}</a> : doc.titre}
            {" · "}{doc.source}{doc.edition && ` · ${doc.edition}`}{doc.verifie_le && ` · vérifié le ${doc.verifie_le}`}
            <form action={retirerDocumentationPlateforme.bind(null, id, doc.id, doc.acces_id)}><button type="submit" className="btn fantome">Retirer</button></form>
          </li>;
        })}</ul>
        <FormulaireActionProtegee action={ajouterDocumentationPlateforme.bind(null, id)} libelle="Ajouter la référence" attente="Enregistrement…">
          <label>Titre<input name="titre" required maxLength={150} /></label>
          <label>Lien HTTPS<input name="url" type="url" required maxLength={2000} /></label>
          <label>Source<input name="source" required maxLength={150} /></label>
          <label>Édition ou version<input name="edition" maxLength={80} /></label>
          <label>Consulté le<input type="date" name="verifie_le" /></label>
        </FormulaireActionProtegee>
      </>}
    </section>
  </div>;
}
