import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { etapesDe } from "@/lib/taches-miya";
import { estLieu, lieuxProposes, memeSite, type Lieu } from "@/lib/versions-action";

export type LigneVersion = {
  fiche: string; nom: string; etat: "prete" | "ecrite" | "rien"; libelle: string;
  /** La version existe : l'action elle-même (origine) ou une version créée pour cette fiche. */
  methode: string | null; origine: boolean; remplis: number; total: number;
};
export type GroupeVersions = { lieu: Lieu; lignes: LigneVersion[] };

type Champ = { genre: string; cle: string; qui: string; type: string };
const rempli = (v: unknown) => typeof v === "string" && v.trim().length > 0;

/** Les versions d'une action, rangées par endroit, une ligne par fiche de la norme. */
export async function chargerVersions(supabase: SupabaseClient, t: { id: string; titre: string; site?: string | null; acces_id?: string | null; lieux?: string[] | null; etapes?: unknown; procedure?: string | null }, origine: { reussi: boolean }) {
  const db = createAdminClient();
  const [pl, mu, fn, ca, ch, liens] = await Promise.all([
    db.from("plateformes_tp").select("id, nom").is("owner_id", null).order("nom"),
    db.from("mutuelles").select("id, nom").is("owner_id", null).order("nom"),
    db.from("fiches_norme").select("id, genre, nom, reponses").order("nom"),
    db.from("cartes_catalogue").select("plateforme_id, mutuelle_id, reponses, consignes"),
    db.from("champs_norme").select("genre, cle, qui, type"),
    supabase.from("methodes_competences").select("methode_id, fiche").eq("competence_id", t.id).is("magasin_id", null),
  ]);
  const ids = (liens.data ?? []).map((l) => l.methode_id);
  const { data: methodes } = ids.length
    ? await supabase.from("savoir_faire").select("id, etapes, procedure, publie").in("id", ids)
    : { data: [] as { id: string; etapes: unknown; procedure: string | null; publie: boolean }[] };
  const champs = ((ch.data ?? []) as Champ[]).filter((c) => c.qui !== "opticien" && c.type !== "carnet");
  const compte = (genre: string, reponses: Record<string, unknown>) => {
    const l = champs.filter((c) => c.genre === genre);
    return { total: l.length, remplis: l.filter((c) => rempli(reponses[c.cle])).length };
  };
  const carte = (cle: "plateforme_id" | "mutuelle_id", id: string) => {
    const c = (ca.data ?? []).find((x) => x[cle] === id);
    return { ...((c?.reponses ?? {}) as Record<string, unknown>), ...(rempli(c?.consignes) ? { consignes: c?.consignes } : {}) };
  };
  const lieux = (t.lieux ?? []).filter(estLieu);
  const choisis = lieux.length ? lieux : lieuxProposes(t);
  const nbEtapes = etapesDe(t).length;
  let origineLibre = Boolean(t.site);

  const ligne = (genre: Lieu, fiche: string, nom: string, reponses: Record<string, unknown>): LigneVersion => {
    const base = { fiche, nom, ...compte(genre, reponses) };
    const lien = (liens.data ?? []).find((l) => l.fiche === fiche);
    const m = lien && (methodes ?? []).find((x) => x.id === lien.methode_id);
    if (m) {
      const e = etapesDe(m);
      return { ...base, methode: m.id, origine: false, etat: m.publie ? "prete" : e.length ? "ecrite" : "rien",
        libelle: m.publie ? "prête" : e.some((x) => x.proposition_surveillee) ? "montrée, à essayer" : e.length ? "écrite, jamais montrée" : "créée, rien de montré" };
    }
    if (genre === "logiciel" && origineLibre && memeSite(t.site, nom)) {
      origineLibre = false;
      return { ...base, methode: t.id, origine: true, etat: origine.reussi ? "prete" : nbEtapes ? "ecrite" : "rien",
        libelle: origine.reussi ? "essayée" : nbEtapes ? "écrite, jamais montrée" : "rien de montré" };
    }
    return { ...base, methode: null, origine: false, etat: "rien", libelle: "rien de montré" };
  };
  const propres = (fn.data ?? []) as { id: string; genre: string; nom: string; reponses: Record<string, unknown> | null }[];
  const groupes: GroupeVersions[] = choisis.map((lieu) => ({
    lieu,
    lignes: lieu === "plateforme" ? (pl.data ?? []).map((x) => ligne(lieu, `p:${x.id}`, x.nom, carte("plateforme_id", x.id)))
      : lieu === "mutuelle" ? (mu.data ?? []).map((x) => ligne(lieu, `m:${x.id}`, x.nom, carte("mutuelle_id", x.id)))
      : propres.filter((x) => x.genre === lieu).map((x) => ligne(lieu, `f:${x.id}`, x.nom, x.reponses ?? {})),
  }));
  return { groupes, choisis };
}
