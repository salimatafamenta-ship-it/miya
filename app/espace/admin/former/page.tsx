import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { accesDuMagasin } from "@/lib/acces-magasin";
import { etapesDe } from "@/lib/taches-miya";
import { formationTache, type EssaiCatalogue } from "@/lib/catalogue-miya";
import { reponsesDeBase, type Carte, type Process } from "@/lib/cartes-plateformes";
import { CATEGORIES } from "@/lib/categories-acces";
import { viaDesLiens, type LienMutuellePlateforme } from "@/lib/via-mutuelle";
import { type ActionNorme, type ChampNorme, type DonneesNorme, type FicheNorme, type GenreFiche, type GroupeParcours, type OuAction, type ParcoursNorme } from "@/lib/norme";
import { quand, type Plan } from "../taches/[id]/Planification";
import { TableauNorme } from "./TableauNorme";
import "./former.css";

const ACQUIS = new Set(["maitrisee", "test_reussi", "validee"]);
const sansAccent = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const pluriel = (n: number, s: string) => `${n} ${s}${n > 1 ? "s" : ""}`;

/** La norme : tout ce que Miya sait, relié. Fiches (avec quoi elle travaille), actions (ce qu'elle fait), parcours (dans quel ordre). */
export default async function LaNorme({ searchParams }: { searchParams: Promise<{ fiche?: string; nouvelle?: string; retour?: string }> }) {
  const { fiche: ficheOuverte, nouvelle, retour } = await searchParams;
  const { supabase, user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  const db = createAdminClient();
  const [t, a, e, p, m, l, ca, pr, ch, fn, pl] = await Promise.all([
    supabase.from("savoir_faire").select("id, titre, site, declencheur, publie, etapes, procedure").eq("owner_id", user.id).order("titre"),
    // Fiche reliée à chaque accès : lue côté serveur, limitée au magasin de la créatrice (le compte connecté ne peut pas lire ces colonnes)
    accesDuMagasin(user.id),
    supabase.from("missions").select("id, type, statut, donnees, resultat, created_at").eq("owner_id", user.id)
      .not("donnees->>savoir_faire_id", "is", null).order("created_at", { ascending: false }).limit(500),
    db.from("plateformes_tp").select("id, nom").is("owner_id", null).order("nom"),
    db.from("mutuelles").select("id, nom").is("owner_id", null).order("nom"),
    db.from("mutuelle_plateformes").select("mutuelle_id, plateforme_id"),
    db.from("cartes_catalogue").select("id, plateforme_id, mutuelle_id, reponses, process_pec_id, process_facturation_id, consignes, confirmes"),
    db.from("process_partages").select("id, nom, etape, mode, email, pieces, details"),
    db.from("champs_norme").select("id, genre, cle, nom, question, type, options, plusieurs, qui, fiches, ordre, facultatif, options_fiche, onglet"),
    db.from("fiches_norme").select("id, genre, nom, reponses, confirmes").order("nom"),
    supabase.from("planifications").select("id, savoir_faire_id, frequence, heure, jour_semaine, jour_mois, actif, derniere_execution").order("created_at"),
  ]);
  if (t.error) return <p className="error" role="alert">Impossible de charger ce que Miya sait déjà faire.</p>;

  const taches = t.data ?? [];
  const acces = a;
  const essais = (e.data ?? []) as EssaiCatalogue[];
  const cartes = (ca.data ?? []) as (Carte & { confirmes: string[] | null })[];
  const process = new Map(((pr.data ?? []) as Process[]).map((x) => [x.id, x]));
  const champs = ((ch.data ?? []) as ChampNorme[]).map((c) => ({ ...c, options: c.options ?? [], fiches: c.fiches ?? [], options_fiche: c.options_fiche ?? {}, onglet: c.onglet ?? "" }));
  const plateformes = (p.data ?? []) as { id: string; nom: string }[];
  const mutuelles = (m.data ?? []) as { id: string; nom: string }[];
  const propres = ((fn.data ?? []) as { id: string; genre: "logiciel" | "verrier" | "autre"; nom: string; reponses: Record<string, string> | null; confirmes: string[] | null }[]);

  // Un nom de site (accès, tâche) reconnu comme un logiciel, un verrier ou un autre site de la norme.
  const reconnue = (genre: "logiciel" | "verrier" | "autre", texte: string | null | undefined) => {
    const t2 = sansAccent(texte ?? "");
    const f = t2 ? propres.find((x) => x.genre === genre && x.nom.split("/").some((n) => n.trim() && t2.includes(sansAccent(n.trim())))) : undefined;
    return f ? `f:${f.id}` : undefined;
  };
  // Un accès du magasin de test mène à une fiche de la norme (jamais à ses réponses).
  const ficheDeAcces = new Map<string, string>();
  const accesDeFiche = new Map<string, string[]>();
  const nonRanges: typeof acces = [];
  for (const x of acces) {
    const fiche = x.plateforme_id ? `p:${x.plateforme_id}` : x.mutuelle_id ? `m:${x.mutuelle_id}`
      : reconnue(x.type === "logiciel" ? "logiciel" : x.type === "verrier" ? "verrier" : "autre", x.nom);
    if (!fiche) { nonRanges.push(x); continue; }
    ficheDeAcces.set(x.id, fiche);
    accesDeFiche.set(fiche, [...(accesDeFiche.get(fiche) ?? []), x.nom ?? ""]);
  }
  const resumeAcces = (id: string) => {
    const noms = [...new Set((accesDeFiche.get(id) ?? []).filter(Boolean))];
    return noms.length ? `${pluriel(noms.length, "accès enregistré").replace("accès enregistrés", "accès enregistrés")} : ${noms.slice(0, 4).join(", ")}${noms.length > 4 ? ` et ${noms.length - 4} autres` : ""}` : "";
  };

  const nomPlateforme = new Map(plateformes.map((x) => [x.id, x.nom]));
  const ficheCatalogue = (genre: "plateforme" | "mutuelle", x: { id: string; nom: string }): FicheNorme => {
    const id = `${genre === "plateforme" ? "p" : "m"}:${x.id}`;
    const carte = cartes.find((c) => (genre === "plateforme" ? c.plateforme_id : c.mutuelle_id) === x.id);
    const reponses: Record<string, string> = carte ? { ...(reponsesDeBase(carte, process) as Record<string, string>) } : {};
    if (carte?.consignes?.trim()) reponses.consignes = carte.consignes;
    const confirmes = carte?.confirmes ?? [];
    const perdues: string[] = [], proposees: string[] = [];
    // « Par quelle plateforme » vide : les plateformes reliées dans le catalogue, montrées comme une proposition (pas
    // écrite dans la fiche : « C'est bon, tout est juste » l'écrit en la confirmant). Réponse confirmée puis effacée :
    // signalée « Réponse perdue », à valider (les missions et le classement n'en tirent rien avant : lib/via-mutuelle.ts)
    if (genre === "mutuelle" && !reponses.via?.trim()) {
      const via = viaDesLiens(x.id, (l.data ?? []) as LienMutuellePlateforme[], nomPlateforme);
      if (via) {
        reponses.via = via;
        proposees.push("via");
        if (confirmes.includes("via")) perdues.push("via");
      }
    }
    return { id, nom: x.nom, genre, reponses, confirmes, acces: resumeAcces(id), supprimable: false,
      ...(perdues.length ? { perdues } : {}), ...(proposees.length ? { proposees } : {}) };
  };
  const fiches: FicheNorme[] = [
    ...propres.filter((x) => x.genre === "logiciel").map((x): FicheNorme => ({ id: `f:${x.id}`, nom: x.nom, genre: "logiciel", reponses: x.reponses ?? {}, confirmes: x.confirmes ?? [], acces: resumeAcces(`f:${x.id}`), supprimable: true })),
    ...plateformes.map((x) => ficheCatalogue("plateforme", x)),
    ...mutuelles.map((x) => ficheCatalogue("mutuelle", x)),
    ...propres.filter((x) => x.genre !== "logiciel").map((x): FicheNorme => ({ id: `f:${x.id}`, nom: x.nom, genre: x.genre, reponses: x.reponses ?? {}, confirmes: x.confirmes ?? [], acces: resumeAcces(`f:${x.id}`), supprimable: true })),
  ];
  const genreDe = new Map(fiches.map((f) => [f.id, f.genre]));

  // Actions (mini-tâches) : ce qu'elles lisent se déduit des sites que leurs étapes ouvrent.
  const lus = new Map<string, Set<string>>();
  const briques = new Map<string, string[]>();
  for (const tache of taches) {
    const f = new Set<string>(), b: string[] = [];
    for (const etape of etapesDe(tache)) {
      for (const id of [etape.acces_id, ...(etape.autres_acces_ids ?? [])]) { const fiche = id && ficheDeAcces.get(id); if (fiche) f.add(fiche); }
      if (etape.brique) b.push(etape.brique);
    }
    const logiciel = reconnue("logiciel", tache.site);
    if (logiciel) f.add(logiciel);
    lus.set(tache.id, f); briques.set(tache.id, b);
  }
  const estAction = new Set(taches.filter((x) => x.declencheur === "etape").map((x) => x.id as string));
  const actions: ActionNorme[] = taches.filter((x) => estAction.has(x.id)).map((tache) => {
    const f = [...(lus.get(tache.id) ?? [])];
    const genres = [...new Set(f.map((id) => genreDe.get(id)).filter((g): g is GenreFiche => !!g))];
    const ou: OuAction = genres.includes("logiciel") ? "logiciel" : genres.includes("plateforme") || genres.includes("mutuelle") ? "plateforme" : genres.includes("verrier") ? "verrier" : "dossier";
    return {
      id: tache.id, nom: tache.titre ?? "Sans titre", ou, nEtapes: etapesDe(tache).length, essayee: ACQUIS.has(formationTache(tache, essais).statut),
      genres, logiciels: f.filter((id) => genreDe.get(id) === "logiciel"), href: `/espace/admin/taches/${tache.id}`,
    };
  });

  const plans = (pl.data ?? []) as (Plan & { savoir_faire_id: string })[];
  const GROUPE: Record<string, GroupeParcours> = { pec: "Nouvelle vente", devis: "Nouvelle vente", facturer: "Nouvelle vente", ra: "Nouvelle vente" };
  const ordre = ["pec", "devis", "ra", "facturer", "manuel"];
  const parcours: ParcoursNorme[] = taches.filter((x) => !estAction.has(x.id))
    .sort((x, y) => ordre.indexOf(x.declencheur ?? "manuel") - ordre.indexOf(y.declencheur ?? "manuel"))
    .map((tache) => {
      const miens = plans.filter((x) => x.savoir_faire_id === tache.id);
      const chaine = (briques.get(tache.id) ?? []).filter((id) => estAction.has(id));
      return {
        id: tache.id, nom: tache.titre ?? "Sans titre", chaine, nLibres: etapesDe(tache).length - chaine.length,
        groupe: GROUPE[tache.declencheur ?? ""] ?? (miens.length ? "Suivi automatique" : "Bouton du dossier"),
        plans: miens.map((x) => ({ id: x.id, libelle: quand(x), actif: x.actif })), href: `/espace/admin/taches/${tache.id}`,
      };
    });

  const titreType = new Map<string, string>(CATEGORIES.map((c) => [c.id, c.titre]));
  const connus: DonneesNorme["connus"] = { verrier: [], autre: [] };
  const vus = new Set<string>();
  for (const x of nonRanges) {
    const nom = (x.nom ?? "").trim();
    if (!nom || vus.has(nom.toLowerCase())) continue;
    vus.add(nom.toLowerCase());
    if (x.type === "verrier") connus.verrier!.push([nom, "Déjà dans « Sites & accès »"]);
    else if (x.type !== "logiciel") connus.autre!.push([nom, titreType.get(x.type ?? "") ?? "À classer"]);
  }

  const donnees: DonneesNorme = { champs, fiches, actions, parcours, connus, pret: !ch.error && !fn.error };
  const ouvrir = ficheOuverte && fiches.some((f) => f.id === ficheOuverte) ? { fiche: ficheOuverte }
    : nouvelle && ["logiciel", "plateforme", "mutuelle", "verrier"].includes(nouvelle) ? { nouvelle: nouvelle as GenreFiche } : undefined;
  return (
    <>
      {retour && /^[0-9a-f-]{36}$/.test(retour) && <Link href={`/espace/admin/taches/${retour}`} className="retour">← Retour à l’action</Link>}
      <TableauNorme d={donnees} ouvrir={ouvrir} />
    </>
  );
}
