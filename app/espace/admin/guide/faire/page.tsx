import Link from "next/link";
import { redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/server";
import { FORMULAIRES } from "@/lib/formulaires";
import { adminDb, chargerClients } from "@/lib/pilotage";
import "@/components/guide/guide.css";

type Rang = { titre: string; detail: string; href: string };
const ICI = "/espace/admin/guide/faire";
const OBJETS: { id: string; nom: string; detail: string; creer: string | null; modifier: string | null }[] = [
  { id: "action", nom: "Une action", detail: "Un geste précis, par exemple rechercher un client", creer: "/espace/admin/taches?action=creer&guide=1", modifier: null },
  { id: "parcours", nom: "Un parcours", detail: "Plusieurs actions dans l’ordre, par exemple une vente complète", creer: "/espace/admin/taches?action=creer&type=principales&guide=1", modifier: null },
  { id: "regle", nom: "Une règle", detail: "Ce que Miya doit toujours faire, ou ne jamais faire", creer: null, modifier: null },
  { id: "fiche", nom: "Une fiche de La norme", detail: "Un logiciel, une plateforme, une mutuelle ou un verrier", creer: null, modifier: null },
  { id: "question", nom: "Une question posée aux opticiens", detail: "Dans un des formulaires", creer: null, modifier: null },
  { id: "depart", nom: "Un point de départ", detail: "Ce que l’opticien choisit en ouvrant une vente, et ce que Miya lance", creer: "/espace/admin/taches/points-de-depart?guide=1", modifier: "/espace/admin/taches/points-de-depart?guide=1" },
  { id: "champ", nom: "Un champ de la fiche du dossier", detail: "Ce que l’opticien voit et ce que Miya remplit", creer: "/espace/admin/fiche-dossier?guide=1", modifier: "/espace/admin/fiche-dossier?guide=1" },
  { id: "automatisation", nom: "Une automatisation", detail: "Un travail qui part tout seul", creer: "/espace/admin/automatisations?guide=1", modifier: "/espace/admin/automatisations?guide=1" },
  { id: "client", nom: "Un magasin client", detail: "Son abonnement et son installation", creer: null, modifier: null },
  { id: "budget", nom: "Les dépenses de Miya", detail: "Limites et alertes", creer: null, modifier: "/espace/admin/consommation?guide=1" },
  { id: "parametres", nom: "L’offre et la facturation", detail: "Prix, essai gratuit, annonce", creer: null, modifier: "/espace/admin/parametres?guide=1" },
];
const GENRES: [string, string][] = [["logiciel", "Un logiciel"], ["plateforme", "Une plateforme"], ["mutuelle", "Une mutuelle"], ["verrier", "Un verrier"]];

/** Me laisser guider : créer ou modifier, puis quoi, puis lequel. Mène au vrai écran, en mode guidé. Lecture seule. */
export default async function Faire({ searchParams }: { searchParams: Promise<{ quoi?: string; objet?: string; portee?: string }> }) {
  const { quoi, objet, portee } = await searchParams;
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace/guide");
  const o = OBJETS.find((x) => x.id === objet);
  const creer = quoi === "creer";
  let titre = "Que voulez-vous faire ?", aide = "Le vrai écran s’ouvrira. Miya vous montrera chaque réglage, un par un, et c’est vous qui enregistrez.", retour = "/espace/admin/guide";
  let rangs: Rang[] = [
    { titre: "Créer quelque chose", detail: "Miya ne sait pas encore le faire", href: `${ICI}?quoi=creer` },
    { titre: "Modifier quelque chose", detail: "Cela existe déjà et vous voulez le changer", href: `${ICI}?quoi=modifier` },
  ];
  if (quoi && !o) {
    titre = creer ? "Que voulez-vous créer ?" : "Que voulez-vous modifier ?"; retour = ICI;
    aide = "Vous hésitez ? Une action dit comment faire. Une règle dit à quoi faire attention. Un parcours dit dans quel ordre.";
    rangs = OBJETS.filter((x) => !creer || !["client", "budget", "parametres"].includes(x.id))
      .map((x) => ({ titre: x.nom, detail: x.detail, href: (creer ? x.creer : x.modifier) ?? `${ICI}?quoi=${creer ? "creer" : "modifier"}&objet=${x.id}` }));
  } else if (o) {
    retour = `${ICI}?quoi=${creer ? "creer" : "modifier"}`; titre = "Laquelle ?"; aide = "Choisissez dans la liste.";
    const taches = async () => {
      const [{ data }, { data: liens }] = await Promise.all([
        supabase.from("savoir_faire").select("id, titre, declencheur, publie").eq("owner_id", user.id).order("titre"),
        supabase.from("methodes_competences").select("methode_id"),
      ]);
      const versions = new Set((liens ?? []).map((l) => l.methode_id as string));
      return (data ?? []).filter((t) => !versions.has(t.id as string)) as { id: string; titre: string; declencheur: string; publie: boolean }[];
    };
    const enService = (p: boolean) => (p ? "Publié : un changement enregistré s’applique tout de suite" : "Pas encore publié");
    const fiches = async () => {
      const db = createAdminClient();
      const [p, m, f] = await Promise.all([
        db.from("plateformes_tp").select("id, nom").is("owner_id", null).order("nom"), db.from("mutuelles").select("id, nom").is("owner_id", null).order("nom"),
        db.from("fiches_norme").select("id, genre, nom").order("nom"),
      ]);
      const r = (l: { id: string; nom: string }[] | null, c: string, g: string): Rang[] => (l ?? []).map((x) => ({ titre: x.nom, detail: g, href: `/espace/admin/former?fiche=${c}:${x.id}&guide=1` }));
      const autres = (f.data ?? []) as { id: string; nom: string; genre: string }[];
      return [...r(autres.filter((x) => x.genre === "logiciel"), "f", "Logiciel"), ...r(p.data, "p", "Plateforme"), ...r(m.data, "m", "Mutuelle"), ...r(autres.filter((x) => x.genre === "verrier"), "f", "Verrier"), ...r(autres.filter((x) => x.genre === "autre"), "f", "Autre site")];
    };
    if (o.id === "action") {
      titre = "Quelle action ?";
      rangs = (await taches()).filter((t) => t.declencheur === "etape").map((t) => ({ titre: t.titre, detail: enService(t.publie), href: `/espace/admin/taches/${t.id}?guide=1` }));
    } else if (o.id === "parcours") {
      titre = "Quel parcours ?";
      rangs = (await taches()).filter((t) => t.declencheur !== "etape").map((t) => ({ titre: t.titre, detail: enService(t.publie), href: `/espace/admin/taches/${t.id}?guide=1` }));
    } else if (o.id === "regle") {
      if (portee === "action") {
        titre = "La règle de quelle action ?"; retour = `${ICI}?quoi=${quoi}&objet=regle`;
        rangs = (await taches()).filter((t) => t.declencheur === "etape").map((t) => ({ titre: t.titre, detail: enService(t.publie), href: `/espace/admin/taches/${t.id}?guide=1#regles` }));
      } else {
        titre = "Votre règle vaut pour quoi ?"; aide = "C’est la question la plus importante : elle décide où la règle est rangée.";
        rangs = [
          { titre: "Tout un métier", detail: "Exemple : toutes les factures. S’applique tout de suite, dans tous les magasins", href: "/espace/admin?guide=1" },
          { titre: "Une seule action", detail: "Exemple : seulement « Rechercher un client »", href: `${ICI}?quoi=${quoi}&objet=regle&portee=action` },
          { titre: "Un site, une mutuelle ou un verrier", detail: "Exemple : seulement une plateforme", href: `${ICI}?quoi=modifier&objet=fiche` },
        ];
      }
    } else if (o.id === "fiche") {
      titre = creer ? "Quel genre de fiche ?" : "Quelle fiche ?";
      rangs = creer ? GENRES.map(([g, n]) => ({ titre: n, detail: "Nouvelle fiche", href: `/espace/admin/former?nouvelle=${g}&guide=1` })) : await fiches();
    } else if (o.id === "question") {
      titre = "Dans quel formulaire ?"; aide = "Rien ne change pour les opticiens tant que vous n’avez pas cliqué sur « Publier ».";
      rangs = FORMULAIRES.map((f) => ({ titre: f.titre, detail: f.description, href: `/espace/admin/formulaires/${f.cle}?guide=1` }));
    } else if (o.id === "client") {
      titre = "Quel magasin ?";
      rangs = (await chargerClients(await adminDb())).map((c) => ({ titre: c.nom || "Magasin sans nom", detail: "Ouvrir sa fiche", href: `/espace/admin/clients/${c.owner_id}?guide=1` }));
    }
  }
  return (
    <div className="page guide-page"><section>
      <p><Link className="guide-lien" href={retour}>Retour</Link></p>
      <h1>{titre}</h1>
      <p className="chapo">{aide}</p>
      {rangs.length ? <ul className="guide-rangs">{rangs.map((r) => <li key={r.href + r.titre}><Link href={r.href}><strong>{r.titre}</strong><span>{r.detail}</span></Link></li>)}</ul>
        : <p>Il n’y en a pas encore. <Link className="guide-lien" href={`${ICI}?quoi=creer`}>Créer quelque chose</Link></p>}
    </section></div>
  );
}
