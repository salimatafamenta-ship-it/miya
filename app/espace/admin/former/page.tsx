import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { etapesDe, LIBELLE_DECLENCHEUR } from "@/lib/taches-miya";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { carteRemplie, processEnTexte, type Carte, type Process } from "@/lib/cartes-plateformes";
import { champsARemplir, champsDeFiche, type ChampNorme } from "@/lib/norme";
import { TableauNorme, type ElementNorme, type GroupeNorme } from "./TableauNorme";

const ACQUIS = new Set(["maitrisee", "test_reussi", "validee"]);
const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** La norme : tout ce que Miya sait, relié. Fiches (à qui elle parle), actions (ce qu'elle fait), parcours (dans quel ordre). */
export default async function LaNorme() {
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const db = createAdminClient();
  const [t, a, e, p, m, l, ca, pr, ch, fn] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure").eq("owner_id", user.id).order("titre"),
    supabase.from("acces").select("id, nom, type, plateforme_id, mutuelle_id").eq("owner_id", user.id).order("nom"),
    supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
    db.from("plateformes_tp").select("id, nom, publie").is("owner_id", null).order("nom"),
    db.from("mutuelles").select("id, nom, publie").is("owner_id", null).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
    db.from("cartes_catalogue").select("id, plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes"),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details"),
    db.from("champs_norme").select("id, genre, cle, nom, question, type, options, plusieurs, qui, fiches, ordre"),
    db.from("fiches_norme").select("id, genre, nom, reponses, publie").order("nom"),
  ]);
  if (t.error) return <p className="error" role="alert">Impossible de charger ce que Miya sait déjà faire.</p>;

  const taches = t.data ?? [];
  const acces = a.data ?? [];
  const essais = (e.data ?? []) as EssaiCatalogue[];
  const cartes = (ca.data ?? []) as Carte[];
  const process = new Map(((pr.data ?? []) as Process[]).map((x) => [x.id, x]));
  const champs = (ch.data ?? []) as ChampNorme[];
  type FicheNorme = { id: string; genre: "logiciel" | "verrier" | "autre"; nom: string; reponses: Record<string, string> | null; publie: boolean };
  const fichesNorme = (fn.data ?? []) as FicheNorme[];
  // Un nom de site (accès, tâche) reconnu comme un logiciel ou un verrier de la norme.
  const reconnue = (genre: FicheNorme["genre"], texte: string | null | undefined) => {
    const t2 = sansAccent(texte ?? "");
    const f = t2 ? fichesNorme.find((x) => x.genre === genre && x.nom.split("/").some((n) => n.trim() && t2.includes(sansAccent(n.trim())))) : undefined;
    return f ? `f:${f.id}` : undefined;
  };

  // Une étape pointe vers un accès du magasin de test ; on remonte à la fiche de la norme (jamais à ses réponses).
  const ficheDeAcces = new Map<string, string>();
  for (const x of acces) {
    const norme = x.type === "logiciel" ? reconnue("logiciel", x.nom) : x.type === "verrier" ? reconnue("verrier", x.nom) : undefined;
    ficheDeAcces.set(x.id, x.plateforme_id ? `p:${x.plateforme_id}` : x.mutuelle_id ? `m:${x.mutuelle_id}` : norme ?? `a:${x.id}`);
  }
  const fichesDirectes = new Map<string, Set<string>>();
  const briques = new Map<string, Set<string>>();
  for (const tache of taches) {
    const f = new Set<string>(), b = new Set<string>();
    for (const etape of etapesDe(tache)) {
      for (const id of [etape.acces_id, ...(etape.autres_acces_ids ?? [])]) { const fiche = id && ficheDeAcces.get(id); if (fiche) f.add(fiche); }
      if (etape.brique) b.add(etape.brique);
    }
    const logiciel = reconnue("logiciel", tache.site);
    if (logiciel) f.add(logiciel);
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
    const carte = carteDe(genre, x.id);
    const ficheId = `${genre === "plateforme" ? "p" : "m"}:${x.id}`;
    const remplie = carteRemplie(carte, process);
    const lies = (l.data ?? []).filter((y) => (genre === "plateforme" ? y.plateforme_id : y.mutuelle_id) === x.id)
      .map((y) => genre === "plateforme" ? `m:${y.mutuelle_id}` : `p:${y.plateforme_id}`);
    return {
      id: ficheId, nom: x.nom, href: `/espace/admin/mutuelles/carte/${genre}/${x.id}`,
      etat: remplie ? "ok" : "todo", libelle: remplie ? "Fiche remplie" : "Fiche à remplir",
      note: x.publie ? "Publiée aux opticiens" : "Brouillon", liens: lies,
      detail: { genre: "fiche", genreFiche: genre, reponses: (carte?.reponses ?? {}) as Record<string, string>,
        carte: { processPec: carte?.process_pec_id ?? null, processFacturation: carte?.process_facturation_id ?? null, consignes: carte?.consignes ?? "" } },
    };
  };
  const autres = acces.filter((x) => ficheDeAcces.get(x.id) === `a:${x.id}`);
  const ficheSite = (x: (typeof acces)[number]): ElementNorme => ({
    id: `a:${x.id}`, nom: x.nom ?? "Sans nom", href: "/espace/admin/mutuelles", etat: "neutre", libelle: "Site du magasin de test",
    note: "Pas encore de fiche dans la norme", liens: [],
  });

  const ficheNorme = (x: FicheNorme): ElementNorme => {
    const reponses = x.reponses ?? {};
    const manque = champsARemplir(champsDeFiche(champs, x.genre, `f:${x.id}`), reponses).length;
    return { id: `f:${x.id}`, nom: x.nom, href: null, etat: manque ? "todo" : "ok", libelle: manque ? `${manque} champ(s) à remplir` : "Fiche prête",
      note: "", liens: [], detail: { genre: "fiche", genreFiche: x.genre, reponses } };
  };
  const deGenre = (g: FicheNorme["genre"]) => fichesNorme.filter((x) => x.genre === g).map(ficheNorme);
  const fiches: GroupeNorme[] = [
    { titre: "Logiciels", genre: "logiciel", elements: deGenre("logiciel") },
    { titre: "Plateformes", elements: ((p.data ?? []) as { id: string; nom: string; publie: boolean }[]).map((x) => ficheCatalogue("plateforme", x)) },
    { titre: "Mutuelles", elements: ((m.data ?? []) as { id: string; nom: string; publie: boolean }[]).map((x) => ficheCatalogue("mutuelle", x)) },
    { titre: "Verriers", genre: "verrier", elements: deGenre("verrier") },
    { titre: "Autres sites", genre: "autre", elements: [...deGenre("autre"), ...autres.map(ficheSite)] },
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
    logiciel.libelle = n.length ? `${pretes} action(s) prête(s) sur ${n.length}` : "Aucune action";
    logiciel.etat = n.length && pretes === n.length ? "ok" : n.length ? "todo" : "neutre";
    logiciel.note = n.length ? "Actions et parcours qui passent par ce logiciel" : "Rien n'est encore appris sur ce logiciel";
  }

  const listeProcess = [...process.values()].map((x) => ({ id: x.id, nom: x.nom, etape: x.etape, texte: processEnTexte(x) }));
  return <TableauNorme fiches={fiches} actions={actions} parcours={parcours} process={listeProcess} champs={champs} pret={!ch.error && !fn.error} />;
}
