import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { etapesDe, LIBELLE_DECLENCHEUR } from "@/lib/taches-miya";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { carteRemplie, processEnTexte, type Carte, type Process } from "@/lib/cartes-plateformes";
import { LOGICIELS } from "@/lib/former-miya";
import { OPTIONS_PLATEFORME } from "@/lib/connaissances";
import { TableauNorme, type ElementNorme, type GroupeNorme } from "./TableauNorme";

const ACQUIS = new Set(["maitrisee", "test_reussi", "validee"]);
const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** La norme : tout ce que Miya sait, relié. Fiches (à qui elle parle), actions (ce qu'elle fait), parcours (dans quel ordre). */
export default async function LaNorme() {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const db = createAdminClient();
  const [t, a, e, p, m, l, ca, pr] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure").eq("owner_id", user.id).order("titre"),
    supabase.from("acces").select("id, nom, type, plateforme_id, mutuelle_id").eq("owner_id", user.id).order("nom"),
    supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
    db.from("plateformes_tp").select("id, nom, publie").is("owner_id", null).order("nom"),
    db.from("mutuelles").select("id, nom, publie").is("owner_id", null).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
    db.from("cartes_catalogue").select("id, plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes"),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details"),
  ]);
  if (t.error) return <p className="error" role="alert">Impossible de charger ce que Miya sait déjà faire.</p>;

  const taches = t.data ?? [];
  const acces = a.data ?? [];
  const essais = (e.data ?? []) as EssaiCatalogue[];
  const cartes = (ca.data ?? []) as Carte[];
  const process = new Map(((pr.data ?? []) as Process[]).map((x) => [x.id, x]));

  // Une étape pointe vers un accès du magasin de test ; on remonte à la fiche de la norme (jamais à ses réponses).
  const ficheDeAcces = new Map<string, string>();
  for (const x of acces) {
    const logiciel = x.type === "logiciel" ? LOGICIELS.find((n) => sansAccent(x.nom ?? "").includes(sansAccent(n))) : undefined;
    ficheDeAcces.set(x.id, x.plateforme_id ? `p:${x.plateforme_id}` : x.mutuelle_id ? `m:${x.mutuelle_id}` : logiciel ? `l:${logiciel}` : `a:${x.id}`);
  }
  const fichesDirectes = new Map<string, Set<string>>();
  const briques = new Map<string, Set<string>>();
  for (const tache of taches) {
    const f = new Set<string>(), b = new Set<string>();
    for (const etape of etapesDe(tache)) {
      for (const id of [etape.acces_id, ...(etape.autres_acces_ids ?? [])]) { const fiche = id && ficheDeAcces.get(id); if (fiche) f.add(fiche); }
      if (etape.brique) b.add(etape.brique);
    }
    const logiciel = LOGICIELS.find((n) => sansAccent(tache.site ?? "").includes(sansAccent(n)));
    if (logiciel) f.add(`l:${logiciel}`);
    fichesDirectes.set(tache.id, f); briques.set(tache.id, b);
  }
  const existe = new Set(taches.map((x) => x.id as string));
  const titreDe = new Map(taches.map((x) => [x.id as string, (x.titre as string) ?? "Sans titre"]));
  const versTache = (tache: (typeof taches)[number]): ElementNorme => {
    const formation = formationTache(tache, essais);
    const actions = [...(briques.get(tache.id) ?? [])].filter((id) => existe.has(id));
    const fiches = new Set(fichesDirectes.get(tache.id));
    for (const id of actions) for (const f of fichesDirectes.get(id) ?? []) fiches.add(f);
    return {
      id: `t:${tache.id}`, nom: tache.titre ?? "Sans titre", href: `/espace/admin/taches/${tache.id}`,
      etat: ACQUIS.has(formation.statut) ? "ok" : "todo", libelle: formation.libelle,
      note: tache.publie ? "Publiée aux opticiens" : "Pas encore publiée",
      liens: [...actions.map((id) => `t:${id}`), ...fiches],
      detail: { genre: "tache", parcours: tache.declencheur !== "etape",
        etapes: etapesDe(tache).map((x) => ({ texte: x.texte ?? "", action: x.brique ? titreDe.get(x.brique) ?? "Action supprimée" : null, actionId: x.brique && existe.has(x.brique) ? `t:${x.brique}` : null })) },
    };
  };

  const carteDe = (genre: "plateforme" | "mutuelle", id: string) => cartes.find((c) => (genre === "plateforme" ? c.plateforme_id : c.mutuelle_id) === id);
  const ficheCatalogue = (genre: "plateforme" | "mutuelle", x: { id: string; nom: string; publie: boolean }): ElementNorme => {
    const remplie = carteRemplie(carteDe(genre, x.id), process);
    const lies = (l.data ?? []).filter((y) => (genre === "plateforme" ? y.plateforme_id : y.mutuelle_id) === x.id)
      .map((y) => genre === "plateforme" ? `m:${y.mutuelle_id}` : `p:${y.plateforme_id}`);
    return {
      id: `${genre === "plateforme" ? "p" : "m"}:${x.id}`, nom: x.nom, href: `/espace/admin/mutuelles/carte/${genre}/${x.id}`,
      etat: remplie ? "ok" : "todo", libelle: remplie ? "Fiche remplie" : "Fiche à remplir",
      note: x.publie ? "Publiée aux opticiens" : "Brouillon", liens: lies,
      detail: (() => { const c = carteDe(genre, x.id); return { genre: "carte" as const, type: genre, uuid: x.id, reponses: (c?.reponses ?? {}) as Record<string, string>,
        processPec: c?.process_pec_id ?? null, processFacturation: c?.process_facturation_id ?? null, consignes: c?.consignes ?? "" }; })(),
    };
  };
  const autres = acces.filter((x) => ficheDeAcces.get(x.id) === `a:${x.id}`);
  const ficheSite = (x: (typeof acces)[number]): ElementNorme => ({
    id: `a:${x.id}`, nom: x.nom ?? "Sans nom", href: "/espace/admin/mutuelles", etat: "neutre", libelle: "Site du magasin de test",
    note: "Pas encore de fiche dans la norme", liens: [],
  });

  const fiches: GroupeNorme[] = [
    { titre: "Logiciels", elements: LOGICIELS.map((nom) => ({ id: `l:${nom}`, nom, href: null, etat: "neutre" as const, libelle: "", note: "", liens: [] })) },
    { titre: "Plateformes", elements: ((p.data ?? []) as { id: string; nom: string; publie: boolean }[]).map((x) => ficheCatalogue("plateforme", x)) },
    { titre: "Mutuelles", elements: ((m.data ?? []) as { id: string; nom: string; publie: boolean }[]).map((x) => ficheCatalogue("mutuelle", x)) },
    { titre: "Verriers", elements: autres.filter((x) => x.type === "verrier").map(ficheSite) },
    { titre: "Autres sites", elements: autres.filter((x) => x.type !== "verrier" && x.type !== "logiciel").map(ficheSite) },
  ];
  const actions: GroupeNorme[] = [{ titre: "Actions réutilisables", elements: taches.filter((x) => x.declencheur === "etape").map(versTache) }];
  const ordre = ["devis", "pec", "facturer", "ra", "manuel"];
  const parcours: GroupeNorme[] = ordre.map((d) => ({
    titre: LIBELLE_DECLENCHEUR[d] ?? d, elements: taches.filter((x) => (x.declencheur ?? "manuel") === d).map(versTache),
  })).filter((g) => g.elements.length);

  // Un logiciel : son état vient des actions qui passent par lui.
  const toutesTaches = [...actions, ...parcours].flatMap((g) => g.elements);
  for (const logiciel of fiches[0].elements) {
    const n = toutesTaches.filter((x) => x.liens.includes(logiciel.id));
    const pretes = n.filter((x) => x.etat === "ok").length;
    logiciel.libelle = n.length ? `${pretes} sur ${n.length} prêtes` : "Aucune action";
    logiciel.etat = n.length && pretes === n.length ? "ok" : n.length ? "todo" : "neutre";
    logiciel.note = n.length ? "Actions et parcours qui passent par ce logiciel" : "Rien n'est encore appris sur ce logiciel";
  }

  const listeProcess = [...process.values()].map((x) => ({ id: x.id, nom: x.nom, etape: x.etape, texte: processEnTexte(x) }));
  return <TableauNorme fiches={fiches} actions={actions} parcours={parcours} process={listeProcess}
    options={{ canal: [...OPTIONS_PLATEFORME.canal], simulation: [...OPTIONS_PLATEFORME.simulation], reglement: [...OPTIONS_PLATEFORME.reglement] }} />;
}
