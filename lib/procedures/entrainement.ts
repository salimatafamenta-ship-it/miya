import { z } from "zod";
import { lirePlan, proposerProcedure, type PlanProcedure } from "./moteur";

const texte = z.string().trim().min(1).max(100);
const sessionSchema = z.strictObject({
  origine: z.string().url(),
  chemin: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]*$/).max(200),
  compte: texte,
  bouton: texte.regex(/^(rechercher|chercher|search)$/i),
  resultat: texte,
});

export type SessionEntrainement = z.infer<typeof sessionSchema>;

export function sessionEntrainement(urlBrute: string, champs: { compte: string; bouton: string; resultat: string }) {
  try {
    const url = new URL(urlBrute);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const session = sessionSchema.safeParse({ ...champs, origine: url.origin, chemin: url.pathname });
    return session.success ? session.data : null;
  } catch { return null; }
}

export function lireEntrainement(brut: unknown) {
  const lu = z.strictObject({
    accesId: z.string().uuid(), session: sessionSchema, plan: z.unknown(),
  }).safeParse(brut);
  if (!lu.success) return null;
  const { accesId, session } = lu.data;
  const plan = lirePlan(lu.data.plan);
  const valide = sessionEntrainement(session.origine + session.chemin, {
    compte: session.compte, bouton: session.bouton, resultat: session.resultat,
  });
  if (!valide || valide.origine !== session.origine || valide.chemin !== session.chemin || !plan || !estRechercheEntrainement(plan, session)) return null;
  return { accesId, session, plan };
}

export function estRechercheEntrainement(plan: PlanProcedure, session: SessionEntrainement) {
  const [saisie, recherche, extra] = plan.etapes;
  return !extra && plan.entree.length === 1 && plan.entree[0] === "reference"
    && saisie?.type === "saisir" && saisie.cible.role === "textbox"
    && recherche?.type === "rechercher" && recherche.cible.role === "button"
    && recherche.cible.nom === session.bouton && recherche.resultat.role === "region"
    && recherche.resultat.nom === session.resultat;
}

export function creerPlanRecherche(revision: string, champ: string, session: SessionEntrainement) {
  return proposerProcedure(revision, [
    { type: "saisir", cible: { role: "textbox", nom: champ }, variable: "reference" },
    { type: "rechercher", cible: { role: "button", nom: session.bouton }, resultat: { role: "region", nom: session.resultat } },
  ])?.plan ?? null;
}

export function entrainementAutorise(owner: string, pilote = process.env.MIYA_MAGASIN_ENTRAINEMENT) {
  return !!pilote && owner === pilote;
}
