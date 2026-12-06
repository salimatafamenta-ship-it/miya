import { createHash } from "node:crypto";
import type { PlanProcessus } from "../points-depart";

export type EtapeSuivie = {
  id: string;
  libelle: string;
  mode: string;
  methode?: Pick<PlanProcessus, "id" | "titre" | "site" | "version" | "formation">;
  blocage?: string;
};

function identifiant(dossier: string, version: string, chemin: string) {
  const b = createHash("sha256").update(JSON.stringify([dossier, version, chemin])).digest().subarray(0, 16);
  b[6] = (b[6] & 15) | 80;
  b[8] = (b[8] & 63) | 128;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Rend le parcours stable pour un même instantané. Une méthode validée est indivisible. */
export function etapesSuivies(dossier: string, plan: PlanProcessus): EtapeSuivie[] {
  const etapes: EtapeSuivie[] = [];
  function ajouterActes(noeud: PlanProcessus, prefixe: string, profondeur: number) {
    for (const [i, e] of noeud.etapes.entries()) {
      if (etapes.length >= 100) return;
      const chemin = `${prefixe}.${i}`;
      const enfant = e.enfant;
      const commun = { id: identifiant(dossier, plan.version, chemin), libelle: e.texte || enfant?.titre || "Étape du processus", mode: e.mode };
      if (e.blocage || profondeur >= 6) {
        etapes.push({ ...commun, blocage: e.blocage ?? "Profondeur maximale atteinte." });
      } else if (enfant?.formation && e.mode !== "attente") {
        const { id, titre, site, version, formation } = enfant;
        etapes.push({ ...commun, methode: { id, titre, site, version, formation } });
      } else if (enfant?.etapes.length && !["facultative", "attente"].includes(e.mode)) {
        ajouterActes(enfant, chemin, profondeur + 1);
      } else {
        etapes.push(commun);
      }
    }
  }
  ajouterActes(plan, plan.id, 0);
  return etapes;
}

export function prochaineEtape(etapes: readonly EtapeSuivie[], missions: ReadonlyMap<string, string>, confirmees: ReadonlySet<string>) {
  return etapes.find((e) => !confirmees.has(e.id) && missions.get(e.id) !== "terminee");
}
