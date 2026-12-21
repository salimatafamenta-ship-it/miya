import type { SupabaseClient } from "@supabase/supabase-js";
import { PLATEFORMES, QUESTIONS_FACULTATIVES, SUJET_PAR_ID, sujetPlateforme, TOUTES_CONNAISSANCES, facturationPlateforme, slug, type Sujet } from "./connaissances";
import type { Question } from "./questionnaire";
import { MAILS_TYPES, mailsTypesEnTexte } from "./mails-types";
import { avecDefauts, chargerDefautsPlateformes } from "./cartes-plateformes";
import { libelleReponseFiche } from "./inscription";

/** Réglage de base de l'équipe Miya (carte plateforme), utilisé tant que le magasin n'a pas répondu. */
export const avecReglagesDeBase = (c: Connaissances, defauts: Record<string, string>) =>
  avecDefauts<Connaissance>(c, defauts, (valeur) => ({ valeur, source: "base", date: "" }));

/**
 * Le sujet d'un identifiant : les sujets fixes, ou une plateforme / mutuelle ajoutée au catalogue commun
 * (« plateforme:<nom> ») même si elle n'est pas dans la liste de départ.
 */
export async function trouverSujet(db: SupabaseClient, id: string): Promise<Sujet | undefined> {
  const fixe = SUJET_PAR_ID.get(id);
  if (fixe || !id.startsWith("plateforme:")) return fixe;
  try {
    const cle = id.slice("plateforme:".length);
    const [p, m] = await Promise.all([
      db.from("plateformes_tp").select("nom").is("owner_id", null),
      db.from("mutuelles").select("nom").is("owner_id", null),
    ]);
    const nom = [...(p.data ?? []), ...(m.data ?? [])].map((x) => x.nom as string).find((n) => slug(n) === cle);
    return nom ? sujetPlateforme(nom) : undefined;
  } catch { return undefined; }
}

/** Une réponse connue : sa valeur, d'où elle vient, quand. */
// libelle et consigne : seulement pour une question ajoutée par la créatrice (« perso.… »), gardés à côté de la réponse
export type Connaissance = { valeur: string | string[]; source: "opticien" | "deduit" | "appris" | "base"; date: string; libelle?: string; consigne?: string };
export type Connaissances = Record<string, Connaissance>;

const vide = (v: unknown) => v == null || v === "" || (Array.isArray(v) && !v.length);

/**
 * Questions encore utiles d'un sujet, selon les réponses déjà données : une plateforme ou un verrier
 * « non utilisé » n'a plus d'autre question.
 */
export function questionsUtiles(sujet: Sujet, reponses: Record<string, unknown>): Question[] {
  const canal = sujet.questions.find((q) => q.id.endsWith(".canal"));
  if (canal && /je ne (l'utilise|commande) pas/i.test(String(reponses[canal.id] ?? ""))) return [canal];
  return sujet.questions;
}

/** Un sujet est connu quand toutes ses questions utiles ont une réponse (les « habitudes » sont facultatives). */
export function sujetConnu(sujet: Sujet, c: Connaissances): boolean {
  const reponses = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.valeur]));
  return questionsUtiles(sujet, reponses).filter((q) => !QUESTIONS_FACULTATIVES.some((f) => q.id.endsWith(f))).every((q) => !vide(c[q.id]?.valeur));
}

/**
 * Première fois qu'une tâche touche ces sujets : prépare la fenêtre de questions pour l'opticien
 * (une seule fois par sujet ; rien si le sujet est déjà connu). Ne bloque jamais la tâche.
 */
export async function demanderSiNouveau(db: SupabaseClient, ownerId: string, sujets: string[]) {
  if (!sujets.length) return;
  try {
    const { data: m } = await db.from("magasins").select("parametres").eq("owner_id", ownerId).maybeSingle();
    // Une plateforme dont la créatrice a rempli la carte n'ouvre pas de questionnaire : son réglage de base s'applique
    const c = avecReglagesDeBase(((m?.parametres as Record<string, unknown> | null)?.connaissances ?? {}) as Connaissances,
      await chargerDefautsPlateformes(db));
    const nouveaux = sujets.filter((id) => { const s = SUJET_PAR_ID.get(id); return s && !sujetConnu(s, c); });
    if (!nouveaux.length) return;
    // « unique (owner_id, sujet) » : un sujet déjà demandé (répondu, plus tard, ignoré) n'est pas recréé
    await db.from("connaissances_demandes").upsert(nouveaux.map((sujet) => ({ owner_id: ownerId, sujet })),
      { onConflict: "owner_id,sujet", ignoreDuplicates: true });
  } catch (e) { console.error("Connaissances : demande impossible", e); }
}

/** Ce que Miya sait, en phrases lisibles pour l'IA (« question : réponse »), rangé par sujet. */
export function connaissancesEnTexte(parametres: Record<string, unknown> | null | undefined, defauts: Record<string, string> = {}): string {
  const c = avecReglagesDeBase((parametres?.connaissances ?? {}) as Connaissances, defauts);
  const labels = new Map(TOUTES_CONNAISSANCES.map((q) => [q.id, q.label]));
  // Plateformes du catalogue absentes de la liste de départ : mêmes questions
  for (const id of Object.keys(c)) {
    const m = /^plateforme-([a-z0-9-]+)\.(.+)$/.exec(id);
    if (m && !labels.has(id)) { const q = sujetPlateforme(m[1]).questions.find((x) => x.id === id); if (q) labels.set(id, q.label); }
    // Réponses de fiche venues de l'inscription (suivi du paiement, verriers autorisés, passage d'une mutuelle…)
    if (!labels.has(id)) { const l = libelleReponseFiche(id); if (l) labels.set(id, l); }
    // Question ajoutée par la créatrice : son libellé est gardé à côté de la réponse
    if (!labels.has(id) && id.startsWith("perso.")) { const l = typeof c[id]?.libelle === "string" ? c[id].libelle!.trim() : ""; if (l) labels.set(id, l.slice(0, 200)); }
  }
  const lignes: string[] = [];
  for (const [id, k] of Object.entries(c)) {
    if (vide(k?.valeur) || !labels.has(id) || id.startsWith("mail.")) continue;
    const sujet = [...SUJET_PAR_ID.values()].find((s) => s.questions.some((q) => q.id === id));
    const titre = sujet?.titre ?? (id.startsWith("plateforme-") ? `Plateforme ${id.split(".")[0].slice("plateforme-".length)}`
      : id.startsWith("verrier-") ? `Verrier ${id.split(".")[0].slice("verrier-".length)}` : id.startsWith("perso.") ? "Question ajoutée" : "");
    const v = Array.isArray(k.valeur) ? k.valeur.join(", ") : k.valeur;
    const consigne = id.startsWith("perso.") && typeof k.consigne === "string" && k.consigne.trim() ? ` (ce que Miya doit en faire : ${k.consigne.trim().slice(0, 500)})` : "";
    lignes.push(`- [${titre}] ${labels.get(id)} → ${v}${consigne}${k.source === "deduit" ? " (déduit, à confirmer)" : k.source === "base" ? " (réglage de base de l'équipe Miya)" : ""}`);
  }
  const savoir = lignes.length ? `Ce que Miya sait de ce magasin (réponses de l'opticien, à respecter) :\n${lignes.join("\n")}\n\n` : "";
  return savoir + mailsTypesEnTexte(c);
}

/** Paramètres sans le bloc des connaissances (envoyé à part, en texte lisible). */
export const sansConnaissances = (p: Record<string, unknown> | null | undefined) => {
  // « inscription » : où l'opticien en est dans son formulaire, sans intérêt pour le travail
  const { connaissances: _c, inscription: _i, ...reste } = p ?? {};
  return reste;
};

/**
 * Réponses déjà données dans le questionnaire d'accueil, reprises pour pré-remplir les fenêtres
 * (on ne redemande pas ce que l'opticien a déjà dit ; il confirme d'un clic).
 */
export function depuisQuestionnaire(p: Record<string, unknown> | null | undefined): Record<string, string | string[]> {
  const q = p ?? {};
  const s = (k: string) => (typeof q[k] === "string" ? (q[k] as string).trim() : "");
  const traitements = Array.isArray(q.traitements) ? (q.traitements as string[]) : [];
  const r: Record<string, string | string[]> = {};
  if (s("acompte")) r["prix.acompte"] = s("acompte");
  if (s("relance_mutuelle")) r["paiement.relance_jours"] = s("relance_mutuelle");
  if (s("gamme_unifocal")) r["vente.verres_unifocal"] = s("gamme_unifocal");
  if (s("gamme_progressif")) r["vente.verres_progressif"] = s("gamme_progressif");
  if (s("horaires")) r["orga.horaires"] = s("horaires");
  if (s("fournisseurs_montures")) r["stock.fournisseurs"] = s("fournisseurs_montures");
  if (traitements.includes("Antireflet")) r["vente.option_antireflet"] = "Toujours inclus";
  if (traitements.includes("Filtre lumière bleue")) r["vente.option_lumiere_bleue"] = "Toujours inclus";
  const montage = s("envoi_monture");
  if (montage) r["commande.montage"] = /^Jamais/.test(montage) ? "Au magasin" : /^Toujours/.test(montage) ? "Par le verrier" : "Selon la monture";
  const mails = s("emails_auto");
  if (mails) r["auto.emails"] = /seule/.test(mails) ? "Miya le fait seule" : "Miya prépare, je valide";
  if (/^Systématiquement/.test(s("pec_auto"))) r["pec.moment"] = "Dès le devis, avant que le client parte";
  // E-mails types : le modèle de Miya, que l'opticien modifie à son goût
  for (const m of MAILS_TYPES) r[m.id] = m.texte;
  // Facturation aux plateformes : ce qu'on sait déjà (Almerys, CGRM, Génération…), sinon le cas général du portail
  for (const p of PLATEFORMES) r[`plateforme-${slug(p)}.facturation`] = facturationPlateforme(slug(p));
  // Documents manquants : par défaut, Miya ne relance que l'opticien
  r["docs.relance"] = "Moi seulement (je contacte le client)";
  return r;
}
