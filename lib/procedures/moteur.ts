import { z } from "zod";

const cle = z.string().regex(/^[a-z][a-z0-9_]{0,40}$/);
const cible = z.strictObject({
  role: z.enum(["heading", "textbox", "button", "status", "link", "region", "table", "tab"]),
  nom: z.string().trim().min(1).max(100),
});
const action = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("verifier"), cible }),
  z.strictObject({ type: z.literal("cliquer"), cible }),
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
  | "interface_modifiee" | "resultat_ambigu" | "interrompue" | "page_blanche";
export type ResultatRecherche = "unique" | "absent" | "multiple";
export type StatutEtapeExecution = "reussie" | "non_maitrisee" | "intervention_humaine" | "interrompue";
export type EtapeExecution = {
  index: number;
  type: ActionProcedure["type"];
  cible: string;
  statut: StatutEtapeExecution;
  raison?: string;
};

/** Refuse tout clic déterministe sur un contrôle pouvant créer, modifier, valider, facturer ou supprimer. */
const LIBELLE_SENSIBLE = /\b(cr[ée]er|nouveau|ajouter|enregistrer|sauvegarder|valider|envoyer|commander|facturer|payer|supprimer|effacer|annuler|signer|t[ée]l[ée]transmettre|confirmer|cl[ôo]turer)\b/i;

export function estLibelleSensible(nom: string): boolean {
  return LIBELLE_SENSIBLE.test(nom.normalize("NFC"));
}

/** Le port ne propose aucune action d’écriture métier ou d’exécution arbitraire. */
export interface NavigateurProcedure {
  verifierSession(): Promise<boolean>;
  unique(cible: CibleProcedure): Promise<boolean>;
  cliquer?(cible: CibleProcedure): Promise<void>;
  saisir(cible: CibleProcedure, valeur: string): Promise<void>;
  rechercher(cible: CibleProcedure, resultat: CibleProcedure): Promise<ResultatRecherche>;
}

export function lirePlan(brut: unknown): PlanProcedure | null {
  const valide = planSchema.safeParse(brut);
  if (!valide.success) return null;
  const { entree, etapes } = valide.data;
  if (new Set(entree).size !== entree.length || etapes.some((e) => e.type === "saisir" && !entree.includes(e.variable))) return null;
  if (etapes.some((e) => e.type === "cliquer" && (!["tab", "link", "button"].includes(e.cible.role) || estLibelleSensible(e.cible.nom)))) return null;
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
  options: { departIndex?: number } = {},
) {
  const debut = Date.now();
  let actionsSansIA = 0;
  let resultat: ResultatRecherche | undefined;
  let pointBlocageIndex: number | null = null;
  const etapesResultats: EtapeExecution[] = [];
  const bilan = (issue: IssueProcedure, manquantes: string[] = []) => ({
    issue, manquantes, resultat, pointBlocageIndex, etapesResultats, mesures: {
      actionsSansIA, appelsIA: 0, coutUsd: 0, dureeMs: Date.now() - debut,
      interventionsHumaines: Number(issue !== "terminee" && issue !== "plan_invalide"),
      exceptions: issue === "terminee" ? [] : [issue],
    },
  });
  const plan = lirePlan(brut);
  if (!plan) return bilan("plan_invalide");
  const depart = Math.max(0, Math.min(options.departIndex ?? 0, plan.etapes.length));
  const variablesRestantes = new Set(
    plan.etapes.slice(depart).flatMap((e) => e.type === "saisir" ? [e.variable] : []),
  );
  const manque = plan.entree.filter((k) => {
    if (!variablesRestantes.has(k) && depart > 0) return false;
    const valeur = Object.hasOwn(entrees, k) ? entrees[k] : undefined;
    return typeof valeur !== "string" || !valeur.trim() || valeur.length > 200;
  });
  if (manque.length) return bilan("information_manquante", manque);
  try {
    if (!await continuer()) return bilan("interrompue");
    const page = await navigateur();
    for (let index = depart; index < plan.etapes.length; index++) {
      const etape = plan.etapes[index];
      if (!await continuer()) {
        pointBlocageIndex = index;
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "interrompue", raison: "interrompue" });
        return bilan("interrompue");
      }
      if (!await page.verifierSession()) {
        pointBlocageIndex = index;
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "intervention_humaine", raison: "session_invalide" });
        return bilan("session_invalide");
      }
      if (!await page.unique(etape.cible)) {
        pointBlocageIndex = index;
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "non_maitrisee", raison: "interface_modifiee" });
        return bilan("interface_modifiee");
      }
      if (etape.type === "verifier") {
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "reussie" });
      } else if (etape.type === "cliquer") {
        if (!page.cliquer || estLibelleSensible(etape.cible.nom)) {
          pointBlocageIndex = index;
          etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "non_maitrisee", raison: "action_non_supportee" });
          return bilan("interface_modifiee");
        }
        await page.cliquer(etape.cible);
        actionsSansIA++;
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "reussie" });
      } else if (etape.type === "saisir") {
        await page.saisir(etape.cible, String(entrees[etape.variable]));
        actionsSansIA++;
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "reussie" });
      } else if (etape.type === "rechercher") {
        resultat = await page.rechercher(etape.cible, etape.resultat);
        actionsSansIA++;
        if (!await page.verifierSession()) {
          pointBlocageIndex = index;
          etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "intervention_humaine", raison: "session_invalide" });
          return bilan("session_invalide");
        }
        if (resultat === "multiple") {
          pointBlocageIndex = index;
          etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "intervention_humaine", raison: "resultat_ambigu" });
          return bilan("resultat_ambigu");
        }
        etapesResultats.push({ index, type: etape.type, cible: etape.cible.nom, statut: "reussie" });
      }
    }
    return bilan(await continuer() ? "terminee" : "interrompue");
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    if (msg === "page_blanche") return bilan("page_blanche");
    if (msg === "session_invalide") return bilan("session_invalide");
    return bilan("interface_modifiee");
  }
}
