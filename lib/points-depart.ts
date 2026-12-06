import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

export const INFOS_DEPART = ["telephone", "mutuelle", "plateforme", "notes"] as const;
export const DOCS_DEPART = ["Ordonnance", "Carte mutuelle", "Attestation Vitale", "Devis signé", "Accord PEC", "Autre"] as const;
export const ETAPES_DEPART_CONFIGURATION = ["pec_a_faire", "attente_document", "devis", "commande", "a_facturer", "facture"] as const;
export const pointSchema = z.object({
  nom: z.string().trim().min(1).max(120), description: z.string().trim().max(1500),
  heritage: z.enum(["pec", "devis", "facturer", "ra"]), processus_id: z.string().uuid(),
  etape_entree: z.enum(ETAPES_DEPART_CONFIGURATION).nullable().optional(),
  requis: z.array(z.enum(INFOS_DEPART)).max(INFOS_DEPART.length), documents: z.array(z.enum(DOCS_DEPART)).max(DOCS_DEPART.length),
  deja_realise: z.string().trim().max(1500), position: z.coerce.number().int().min(0).max(999),
  magasin_id: z.string().uuid().nullable(), actif: z.boolean(), publie: z.boolean(),
});
export type PointDepart = z.infer<typeof pointSchema> & { id: string; owner_id: string };

export async function pointsDisponibles(db: SupabaseClient, magasin: string) {
  const { data } = await db.from("points_depart").select("*").eq("actif", true).eq("publie", true)
    .or(`magasin_id.is.null,magasin_id.eq.${magasin}`).order("position").order("nom");
  return (data ?? []) as PointDepart[];
}

export type Methode = { competence_id: string; methode_id: string; magasin_id: string | null; plateforme: string; variante: string };

export function choisirMethode(methodes: readonly Methode[], competence: string, plateformes: readonly string[], magasin: string) {
  const compatibles = methodes.filter((m) => m.competence_id === competence && plateformes.includes(m.plateforme)
    && (m.magasin_id === null || m.magasin_id === magasin));
  const specifiques = compatibles.filter((m) => m.magasin_id === magasin);
  const candidates = specifiques.length ? specifiques : compatibles;
  return candidates.length === 1 ? candidates[0] : null;
}

import { etapesDe } from "./taches-miya";
import { conditionVente, type ChoixVente } from "./vente";

export type TacheProcessus = {
  id: string; titre: string; site: string | null; declencheur: string;
  procedure: string | null; etapes: unknown; updated_at: string;
};
export type PlanProcessus = {
  id: string; titre: string; version: string; site: string | null;
  formation?: string;
  etapes: { texte: string; attention?: string; mode: string; enfant?: PlanProcessus; blocage?: string }[];
};
export function instantaneProcessus(
  processus: TacheProcessus, catalogue: readonly TacheProcessus[], methodes: readonly Methode[],
  plateformes: readonly string[], magasin: string, vente: ChoixVente,
) {
  const index = new Map(catalogue.map((t) => [t.id, t]));
  const indisponibles = new Set<string>();
  const parcourir = (t: TacheProcessus, chemin: string[]): PlanProcessus => ({
    id: t.id, titre: t.titre, version: t.updated_at, site: t.site,
    formation: etapesDe(t)[0]?.proposition_surveillee,
    etapes: etapesDe(t).flatMap((e) => {
      if (e.condition && conditionVente(e.condition, vente) === (e.mode === "sinon")) return [];
      const etape = { texte: e.texte, attention: e.attention, mode: e.mode ?? "obligatoire" };
      if (!e.brique) return [etape];
      const universelle = methodes.some((m) => m.competence_id === e.brique);
      const methode = universelle ? choisirMethode(methodes, e.brique, plateformes, magasin) : null;
      const cible = index.get(methode?.methode_id ?? e.brique);
      const bloquee = (universelle && !methode) || !cible || cible.declencheur !== "etape"
        || (methode && cible.site !== methode.plateforme) || chemin.includes(cible.id) || chemin.length > 6 || (cible.site && !plateformes.includes(cible.site));
      if (bloquee || !cible) { indisponibles.add(index.get(e.brique)?.titre ?? e.texte ?? "Mini-tâche"); return [{ ...etape, blocage: "Méthode compatible ou accès manquant." }]; }
      return [{ ...etape, enfant: parcourir(cible, [...chemin, cible.id]) }];
    }),
  });
  const plan = parcourir(processus, [processus.id]);
  if (processus.site && !plateformes.includes(processus.site)) indisponibles.add(processus.titre);
  return { plan, indisponibles: [...indisponibles] };
}
