import Link from "next/link";
import { notFound } from "next/navigation";
import { LIBELLE_TYPE } from "@/lib/categories-acces";
import { requireUser } from "@/lib/supabase/server";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { ListeDocumentation } from "../../documentation/BibliothequeDocumentaire";
import type { DocumentationMiya } from "@/lib/documentation-miya";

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
    supabase.from("documentation_plateforme").select("*").eq("plateforme", acces.nom.slice(0, 120)).order("titre").limit(15),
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
      {admin && <p className="muted">Les consignes de navigation de Miya se règlent dans <Link href="/espace/admin/mutuelles">Mutuelles et plateformes</Link> (carte de la plateforme, ou « Autres sites »).</p>}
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
      {error ? <p role="status">Le registre de documentation n’est pas encore disponible.</p> :
        <ListeDocumentation documents={(documentation ?? []) as DocumentationMiya[]} owner={user.id} />}
      <Link href={{ pathname: "/espace/documentation", query: { plateforme: acces.nom.slice(0, 120), acces: id } }}>
        Ouvrir la bibliothèque documentaire de cette plateforme
      </Link>
    </section>
  </div>;
}
