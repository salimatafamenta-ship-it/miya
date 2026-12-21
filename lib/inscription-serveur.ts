import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { accesDeLaFiche } from "@/lib/versions-action";
import { reponsesDeBase, type Carte, type Process } from "@/lib/cartes-plateformes";
import { formationTache, type EssaiCatalogue, type TacheCatalogue } from "@/lib/catalogue-miya";
import { slug } from "@/lib/connaissances";
import type { ChampNorme } from "@/lib/norme";
import type { SupabaseClient } from "@supabase/supabase-js";
import { formulairePublie } from "@/lib/formulaires-publies";
import { nombreManquantes, pagesInscription, premiereManquante, reponsesDepuis, type CatalogueInscription, type EtatAcces, type FicheInscription } from "@/lib/inscription";

/** États de formation qui valent « essayée » : la façon de faire a été rejouée ou validée, pas seulement écrite. */
const ESSAYEE = new Set(["maitrisee", "test_reussi", "validee"]);

/**
 * Le catalogue commun tel que l'inscription le lit : les fiches publiées de « La norme » (logiciels, plateformes,
 * mutuelles, verriers), les questions que l'opticien voit, et, pour le seul magasin courant, si un accès existe
 * pour chaque site. Rien d'un autre magasin n'est lu : ni ses accès, ni ses réponses, ni ses choix.
 *
 * leger : sans l'état des accès ni des façons de faire (suffit pour enregistrer une page).
 * ownerId null : le catalogue commun seul (suivi des inscriptions côté créatrice) : aucun accès, et seules les
 * façons de faire communes à tous les magasins comptent.
 * La version publiée du formulaire réglé par la créatrice y est jointe (formulaire) ; sans elle, l'inscription
 * est celle d'origine.
 */
export async function catalogueInscription(ownerId: string | null, leger = false): Promise<CatalogueInscription> {
  const db = createAdminClient();
  const [p, m, lp, ca, pr, ch, fn, liens, acces, autres, formulaire] = await Promise.all([
    db.from("plateformes_tp").select("id, nom").is("owner_id", null).eq("publie", true).order("nom"),
    db.from("mutuelles").select("id, nom").is("owner_id", null).eq("publie", true).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
    db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes"),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details"),
    db.from("champs_norme").select("id, genre, cle, nom, question, type, options, plusieurs, qui, fiches, ordre, facultatif, options_fiche, onglet").neq("qui", "tous"),
    db.from("fiches_norme").select("id, genre, nom, reponses").in("genre", ["logiciel", "verrier"]).order("nom"),
    leger ? Promise.resolve({ data: [] }) : db.from("methodes_competences").select("methode_id, plateforme, magasin_id"),
    leger || !ownerId ? Promise.resolve([]) : accesDuMagasin(ownerId),
    listesAutres(db),
    formulairePublie("inscription"),
  ]);
  const plateformes = (p.data ?? []) as { id: string; nom: string }[];
  const mutuelles = (m.data ?? []) as { id: string; nom: string }[];
  const process = new Map(((pr.data ?? []) as Process[]).map((x) => [x.id, x]));
  const cartes = (ca.data ?? []) as Carte[];
  const champs = ((ch.data ?? []) as ChampNorme[]).map((c) => ({ ...c, options: c.options ?? [], fiches: c.fiches ?? [], options_fiche: c.options_fiche ?? {}, onglet: c.onglet ?? "" }));

  // Sites pour lesquels une façon de faire est écrite (version commune, ou propre à ce magasin, avec ses étapes)
  const versions = ((liens.data ?? []) as { methode_id: string; plateforme: string | null; magasin_id: string | null }[])
    .filter((l) => !l.magasin_id || l.magasin_id === ownerId);
  const ecrites = new Set<string>(), essayees = new Set<string>();
  if (versions.length) {
    const ids = [...new Set(versions.map((l) => l.methode_id))];
    const { data } = await db.from("savoir_faire").select("id, owner_id, titre, site, etapes, procedure, publie").in("id", ids);
    const methodes = (data ?? []) as (TacheCatalogue & { owner_id: string | null })[];
    const avecEtapes = new Set(methodes.filter((x) => Array.isArray(x.etapes) && x.etapes.length > 0).map((x) => x.id));
    for (const l of versions) if (l.plateforme && avecEtapes.has(l.methode_id)) ecrites.add(slug(l.plateforme));
    // Essayée : seuls comptent les essais de l'auteur de la façon de faire et ceux de ce magasin, jamais ceux d'un autre
    const auteurs = [...new Set([...(ownerId ? [ownerId] : []), ...methodes.map((x) => x.owner_id).filter((x): x is string => !!x)])];
    const { data: essais } = avecEtapes.size
      ? await db.from("missions").select("id, type, statut, donnees, resultat, created_at").in("owner_id", auteurs)
          .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500)
      : { data: [] };
    const acquises = new Set(methodes.filter((x) => avecEtapes.has(x.id) && ESSAYEE.has(formationTache(x, (essais ?? []) as EssaiCatalogue[]).statut)).map((x) => x.id));
    for (const l of versions) if (l.plateforme && acquises.has(l.methode_id)) essayees.add(slug(l.plateforme));
  }

  // De la norme, l'inscription ne lit que ce qui sert à poser les questions : valeurs proposées et conditions
  const utiles = new Set([...champs.filter((c) => c.qui === "defaut").map((c) => c.cle), "code_securite", "verriers_imposes", "type_demande", "via", "adresse"]);
  const etatAcces = (cle: string, nom: string): EtatAcces => {
    if (leger) return "aucun";
    const trouves = accesDeLaFiche(acces, { cle, nom });
    return trouves.some((a) => a.compte) ? "compte" : trouves.length ? "favori" : "aucun";
  };
  const nomPlateforme = new Map(plateformes.map((x) => [x.id, x.nom]));
  const catalogue = (genre: "plateforme" | "mutuelle", x: { id: string; nom: string }): FicheInscription => {
    const carte = cartes.find((c) => (genre === "plateforme" ? c.plateforme_id : c.mutuelle_id) === x.id);
    const norme: Record<string, string> = {};
    for (const [k, v] of Object.entries(carte ? reponsesDeBase(carte, process) : {})) if (utiles.has(k) && typeof v === "string" && v.trim()) norme[k] = v;
    if (genre === "mutuelle" && !norme.via) {
      const via = (lp.data ?? []).filter((y) => y.mutuelle_id === x.id).map((y) => nomPlateforme.get(y.plateforme_id as string)).filter(Boolean);
      if (via.length) norme.via = via.join(" ; ");
    }
    const id = `${genre === "plateforme" ? "p" : "m"}:${x.id}`;
    return { id, genre, nom: x.nom, norme, acces: etatAcces(id, x.nom), methode: ecrites.has(slug(x.nom)), essayee: essayees.has(slug(x.nom)) };
  };
  const propres = (fn.data ?? []) as { id: string; genre: "logiciel" | "verrier"; nom: string; reponses: Record<string, string> | null }[];
  const propre = (x: (typeof propres)[number]): FicheInscription => {
    const norme: Record<string, string> = {};
    for (const [k, v] of Object.entries(x.reponses ?? {})) if (utiles.has(k) && typeof v === "string" && v.trim()) norme[k] = v;
    const vierge = !Object.values(x.reponses ?? {}).some((v: unknown) => (typeof v === "string" ? !!v.trim() : Array.isArray(v) ? v.length > 0 : v != null));
    return { id: `f:${x.id}`, genre: x.genre, nom: x.nom, norme, acces: etatAcces(`f:${x.id}`, x.nom), methode: ecrites.has(slug(x.nom)), essayee: essayees.has(slug(x.nom)), ...(vierge ? { vierge } : {}) };
  };
  return {
    logiciels: propres.filter((x) => x.genre === "logiciel").map(propre),
    plateformes: plateformes.map((x) => catalogue("plateforme", x)),
    mutuelles: mutuelles.map((x) => catalogue("mutuelle", x)),
    verriers: propres.filter((x) => x.genre === "verrier").map(propre),
    champs,
    ...autres,
    ...(formulaire ? { formulaire } : {}),
  };
}

/**
 * Fournisseurs de montures et autres outils : fiches « autre » de la norme, rangées par leur rubrique.
 * Des noms seulement (ni adresse, ni accès, ni note). Listes vides si la colonne « rubrique » n'existe pas
 * encore ou si la lecture échoue : l'inscription continue sans elles.
 */
async function listesAutres(db: ReturnType<typeof createAdminClient>): Promise<{ montures: string[]; outils: string[] }> {
  try {
    const { data, error } = await db.from("fiches_norme").select("nom, rubrique").eq("genre", "autre").in("rubrique", ["montures", "outil"]).order("nom");
    if (error || !data) return { montures: [], outils: [] };
    const noms = (rubrique: string) => [...new Set((data as { nom: string | null; rubrique: string | null }[])
      .filter((x) => x.rubrique === rubrique && x.nom?.trim()).map((x) => x.nom!.trim()))];
    return { montures: noms("montures"), outils: noms("outil") };
  } catch {
    return { montures: [], outils: [] };
  }
}

/**
 * « Compléter les réponses manquantes » : combien de questions du formulaire sont encore sans réponse pour ce
 * magasin, et où est la première. Lecture seule, limitée au magasin demandé ; null si elle n'a pas abouti
 * (la page qui l'affiche continue sans le compteur).
 */
export async function reponsesManquantes(db: SupabaseClient, ownerId: string): Promise<{ nombre: number; premiere: { page: string; question: string } | null } | null> {
  try {
    const [{ data: m }, catalogue] = await Promise.all([
      db.from("magasins").select("parametres, nom, adresse, siret, numero_adeli, finess, telephone, email").eq("owner_id", ownerId).maybeSingle(),
      catalogueInscription(ownerId),
    ]);
    if (!m) return null;
    const { reponses } = reponsesDepuis(m.parametres as Record<string, unknown> | null, m as Record<string, string | null>);
    const pages = pagesInscription(catalogue, reponses);
    return { nombre: nombreManquantes(pages, reponses), premiere: premiereManquante(pages, reponses) };
  } catch (e) {
    console.error("Inscription : réponses manquantes illisibles", e);
    return null;
  }
}
