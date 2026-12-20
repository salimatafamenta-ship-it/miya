"use server";

// Import d'une grille tarifaire : lecture d'une photo ou d'un PDF, et brouillon d'import du magasin.
// La lecture passe par le même appel à l'IA que les assistants (budget, plafonds, choix du modèle) ; le document
// n'est ni conservé ni transmis ailleurs. Rien n'est écrit dans la grille ici : c'est l'écran appelant qui
// enregistre la grille validée. Toute lecture et toute écriture portent sur le seul magasin du compte connecté.
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { appelerClaude } from "@/lib/agents/run";
import { estBudgetAtteint } from "@/lib/ia/budget";
import { SERVICE_INDISPONIBLE, alerterCreateur } from "@/lib/alerte-createur";
import { brouillonPropre, brouillonsDe, inscriptionAvecBrouillon, pagesPropres, type BrouillonImport, type PageLue } from "@/lib/grilles";

export type LectureGrille =
  | {
      ok: true;
      /** Pages lues, numérotées à partir du numéro demandé. */
      pages: PageLue[];
      /** Nombre de pages du fichier (1 pour une photo). */
      totalPages: number;
      /** Page du fichier à lire ensuite, ou null si tout est lu. */
      suivante: number | null;
    }
  | { ok: false; erreur: string };

const IMAGES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
/** Pages d'un PDF envoyées ensemble à la lecture (au-delà, la réponse risque d'être coupée). */
const PAGES_PAR_LECTURE = 3;
const PAGES_MAX = 40;
const TAILLE_MAX = 9 * 1024 * 1024;

const SYSTEME = `Tâche : recopier une grille tarifaire de verres d'optique (photo ou PDF), ligne par ligne, sans rien interpréter.
- Une ligne par verre ou par supplément : libellé, référence, indice, traitements inclus, couleurs, panier, type.
- Panier et type : seulement s'ils sont écrits sur la ligne ou dans le titre de la partie de la page où elle se trouve
  (« Panier A », « 100 % Santé », « Classe B », « Unifocaux », « Progressifs », « Suppléments »…), recopiés tels quels.
- montants : chaque montant de la ligne, avec le titre exact de sa colonne tel qu'il est écrit (ex. « Prix de vente TTC
  par verre », « Prix d'achat HT », « Remboursement ») et la valeur exactement comme elle est écrite, avec son symbole et
  ses mentions (HT, TTC, par paire). Ne calcule rien, ne convertis rien, ne choisis pas entre les colonnes.
- Un caractère d'un montant que tu ne lis pas avec certitude : remplace-le par « ? ». N'invente jamais une valeur.
- Une information absente : chaîne vide.
- Une page floue, coupée ou impossible à lire : illisible = true, avec les lignes que tu as pu lire.
- Ignore ce qui n'est pas une ligne de tarif (conditions de vente, adresses, pieds de page).`;

const SCHEMA = z.object({
  pages: z.array(z.object({
    page: z.number(),
    illisible: z.boolean(),
    lignes: z.array(z.object({
      libelle: z.string(), reference: z.string(), indice: z.string(), traitements: z.string(), couleurs: z.string(),
      panier: z.string(), type: z.string(),
      montants: z.array(z.object({ titre: z.string(), valeur: z.string() })),
    })),
  })),
});

const entier = (v: FormDataEntryValue | null, defaut: number) => {
  const n = Number(typeof v === "string" ? v : NaN);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : defaut;
};

/**
 * Lit une photo, ou jusqu'à trois pages d'un PDF à partir de la page `debut`, et rend les lignes telles qu'elles
 * sont écrites. Champs du formulaire : `fichier`, `debut` (page du fichier, 1 par défaut), `numero` (numéro donné
 * à la première page lue dans l'import, 1 par défaut). Chaque ligne rendue reste « À vérifier » dans l'import.
 */
export async function lireGrilleDocument(form: FormData): Promise<LectureGrille> {
  const { supabase, user } = await requireUser();
  const f = form.get("fichier");
  if (!f || typeof f === "string" || f.size === 0) return { ok: false, erreur: "Choisissez une photo ou un PDF." };
  const nom = f.name.toLowerCase();
  const pdf = f.type === "application/pdf" || nom.endsWith(".pdf");
  if (/\.(heic|heif)$/.test(nom) || /hei[cf]/.test(f.type))
    return { ok: false, erreur: "Les photos HEIC ne peuvent pas être lues. Utilisez « Prendre une photo » sur cet écran, ou enregistrez la photo en JPG." };
  if (!pdf && !IMAGES.includes(f.type)) return { ok: false, erreur: "Ce fichier n’est ni une photo (JPG, PNG) ni un PDF." };
  if (f.size > TAILLE_MAX) return { ok: false, erreur: "Ce fichier dépasse 9 Mo : envoyez une photo moins lourde ou seulement les pages utiles." };

  const { data: magasin } = await supabase.from("magasins").select("mode_demo").eq("owner_id", user.id).maybeSingle();
  if (!magasin) return { ok: false, erreur: "Votre magasin est introuvable. Rechargez la page." };
  // Mode démo : aucun appel à l'IA, aucun crédit consommé
  if (magasin.mode_demo)
    return { ok: false, erreur: "Mode démo actif : la lecture d’une photo ou d’un PDF a besoin de l’intelligence artificielle. Collez le tableau depuis Excel ou saisissez la grille, ou désactivez le mode démo dans Réglages." };

  const octets = Buffer.from(await f.arrayBuffer());
  const debut = entier(form.get("debut"), 1), numero = entier(form.get("numero"), 1);
  let base64 = octets.toString("base64"), total = 1, fin = 1;
  if (pdf) {
    let doc: PDFDocument;
    try { doc = await PDFDocument.load(octets, { ignoreEncryption: true }); } catch { return { ok: false, erreur: "Ce PDF ne s’ouvre pas. Essayez une photo des pages." }; }
    total = doc.getPageCount();
    if (total > PAGES_MAX) return { ok: false, erreur: `Ce PDF a ${total} pages : envoyez seulement les pages de vos verres (${PAGES_MAX} au plus).` };
    if (debut > total) return { ok: false, erreur: "Cette page n’existe pas dans le PDF." };
    fin = Math.min(total, debut + PAGES_PAR_LECTURE - 1);
    if (debut > 1 || fin < total) {
      const extrait = await PDFDocument.create();
      for (const p of await extrait.copyPages(doc, Array.from({ length: fin - debut + 1 }, (_, i) => debut - 1 + i))) extrait.addPage(p);
      base64 = Buffer.from(await extrait.save()).toString("base64");
    }
  } else if (debut > 1) return { ok: false, erreur: "Une photo n’a qu’une page." };
  const premiere = numero, derniere = numero + (pdf ? fin - debut : 0);

  try {
    const sortie = await appelerClaude({
      system: SYSTEME, schema: SCHEMA, effort: "medium",
      fichiers: [{ nom: f.name.slice(0, 120), type: pdf ? "application/pdf" : f.type, base64 }],
      suivi: { ownerId: user.id, operationId: randomUUID(), route: "grille", categorie: "agent" },
      texte: premiere === derniere
        ? `Le document joint est la page ${premiere} de la grille. Donne-lui le numéro ${premiere}.`
        : `Le document joint contient les pages ${premiere} à ${derniere} de la grille, dans l'ordre : numérote-les de ${premiere} à ${derniere}.`,
    });
    return { ok: true, pages: pagesPropres(sortie, premiere, derniere), totalPages: total, suivante: pdf && fin < total ? fin + 1 : null };
  } catch (e) {
    if ((e instanceof Anthropic.APIError && /credit balance/i.test(e.message)) || e instanceof Anthropic.AuthenticationError)
      await alerterCreateur("IA indisponible : crédits épuisés ou clé invalide", `${e instanceof Error ? e.message : String(e)}\nLecture d'une grille tarifaire.`);
    const erreur = estBudgetAtteint(e) || e instanceof Anthropic.AuthenticationError || (e instanceof Anthropic.APIError && /credit balance/i.test(e.message))
      ? SERVICE_INDISPONIBLE
      : e instanceof Anthropic.RateLimitError ? "Trop de demandes en même temps, réessayez dans une minute."
      : e instanceof Anthropic.APIError ? `Service Miya momentanément indisponible (${e.status}), réessayez dans quelques minutes.`
      : e instanceof Error ? e.message
      : "La lecture n’a pas abouti, réessayez.";
    return { ok: false, erreur };
  }
}

const verrierValide = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0 && v.length < 120;

/** Brouillon d'import d'un verrier, pour le magasin du compte connecté. */
export async function lireBrouillonGrille(verrier: string): Promise<BrouillonImport | null> {
  const { supabase, user } = await requireUser();
  if (!verrierValide(verrier)) return null;
  const { data } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
  return brouillonsDe(data?.parametres as Record<string, unknown> | null)[verrier] ?? null;
}

/**
 * Garde (ou retire, avec null) le brouillon d'import d'un verrier. Seule la partie « brouillons » des réglages du
 * magasin change : la grille et toutes les autres réponses restent telles qu'elles sont.
 */
export async function enregistrerBrouillonGrille(verrier: string, brouillon: BrouillonImport | null): Promise<{ ok: boolean; erreur?: string }> {
  const { supabase, user } = await requireUser();
  if (!verrierValide(verrier)) return { ok: false, erreur: "Verrier inconnu." };
  const propre = brouillon ? brouillonPropre({ ...brouillon, verrier, date: new Date().toISOString() }, verrier) : null;
  if (brouillon && !propre) return { ok: false, erreur: "Ce brouillon est vide." };
  const { data: m, error } = await supabase.from("magasins").select("parametres").eq("owner_id", user.id).maybeSingle();
  if (error || !m) return { ok: false, erreur: "Votre magasin est introuvable. Rechargez la page." };
  const p = { ...((m.parametres as Record<string, unknown> | null) ?? {}) };
  p.inscription = inscriptionAvecBrouillon(p.inscription, verrier, propre);
  const { error: echec } = await supabase.from("magasins").update({ parametres: p }).eq("owner_id", user.id);
  return echec ? { ok: false, erreur: "Le brouillon n’a pas été gardé : réessayez." } : { ok: true };
}
