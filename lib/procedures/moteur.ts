import { z } from "zod";

const cle = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/);
const cible = z.strictObject({
  role: z.enum(["heading", "textbox", "button", "status", "link", "region"]),
  nom: z.string().trim().min(1).max(100),
});
const action = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("verifier"), cible }),
  z.strictObject({ type: z.literal("saisir"), cible, variable: cle }),
  z.strictObject({ type: z.literal("rechercher"), cible, resultat: cible }),
]);
const planSchema = z.strictObject({
  format: z.literal(1),
  revision: z.string().min(1).max(100),
  entree: z.array(cle).max(20),
  etapes: z.array(action).min(1).max(60),
});
export type PlanProcedure = z.infer<typeof planSchema>;
export type CibleProcedure = z.infer<typeof cible>;
export type ActionProcedure = z.infer<typeof action>;
export type IssueProcedure = "terminee" | "plan_invalide" | "information_manquante" | "session_invalide"
  | "interface_modifiee" | "resultat_ambigu" | "interrompue";
export type ResultatRecherche = "unique" | "absent" | "multiple";

/** Le port ne propose aucune action d’écriture métier ou d’exécution arbitraire. */
export interface NavigateurProcedure {
  verifierSession(): Promise<boolean>;
  unique(cible: CibleProcedure): Promise<boolean>;
  saisir(cible: CibleProcedure, valeur: string): Promise<void>;
  rechercher(cible: CibleProcedure, resultat: CibleProcedure): Promise<ResultatRecherche>;
}

export function lirePlan(brut: unknown): PlanProcedure | null {
  const valide = planSchema.safeParse(brut);
  if (!valide.success) return null;
  const { entree, etapes } = valide.data;
  if (new Set(entree).size !== entree.length || etapes.some((e) => e.type === "saisir" && !entree.includes(e.variable))) return null;
  return valide.data;
}

/** Un brouillon ne contient que des cibles reconnues et des noms de variables. */
export function proposerProcedure(revision: string, gestes: readonly ActionProcedure[]) {
  const entree = [...new Set(gestes.flatMap((g) => g.type === "saisir" ? [g.variable] : []))];
  const plan = lirePlan({ format: 1, revision, entree, etapes: gestes });
  return plan ? { statut: "propose" as const, plan } : null;
}

export async function executerProcedure(
  brut: unknown, entrees: Readonly<Record<string, unknown>>, navigateur: () => Promise<NavigateurProcedure>,
  continuer: () => Promise<boolean> = async () => true,
) {
  const debut = Date.now();
  let actionsSansIA = 0;
  let resultat: ResultatRecherche | undefined;
  const bilan = (issue: IssueProcedure, manquantes: string[] = []) => ({
    issue, manquantes, resultat, mesures: {
      actionsSansIA, appelsIA: 0, coutUsd: 0, dureeMs: Date.now() - debut,
      interventionsHumaines: Number(issue !== "terminee" && issue !== "plan_invalide"),
      exceptions: issue === "terminee" ? [] : [issue],
    },
  });
  const plan = lirePlan(brut);
  if (!plan) return bilan("plan_invalide");
  const manque = plan.entree.filter((k) => {
    const valeur = Object.hasOwn(entrees, k) ? entrees[k] : undefined;
    return typeof valeur !== "string" || !valeur.trim() || valeur.length > 200;
  });
  if (manque.length) return bilan("information_manquante", manque);
  try {
    if (!await continuer()) return bilan("interrompue");
    const page = await navigateur();
    for (const etape of plan.etapes) {
      if (!await continuer()) return bilan("interrompue");
      if (!await page.verifierSession()) return bilan("session_invalide");
      if (!await page.unique(etape.cible)) return bilan("interface_modifiee");
      if (etape.type === "saisir") {
        await page.saisir(etape.cible, String(entrees[etape.variable]));
        actionsSansIA++;
      } else if (etape.type === "rechercher") {
        resultat = await page.rechercher(etape.cible, etape.resultat);
        actionsSansIA++;
        if (!await page.verifierSession()) return bilan("session_invalide");
        if (resultat === "multiple") return bilan("resultat_ambigu");
      }
    }
    return bilan(await continuer() ? "terminee" : "interrompue");
  } catch {
    return bilan("interface_modifiee");
  }
}
