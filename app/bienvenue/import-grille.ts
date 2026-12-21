"use server";

// Import d'une grille tarifaire : lecture d'une photo ou d'un PDF, et clé du brouillon d'import du compte.
// La lecture passe par le même appel à l'IA que les assistants (budget, plafonds, choix du modèle) ; le document
// n'est ni conservé ni transmis ailleurs. Rien n'est écrit dans la grille ici : c'est l'écran appelant qui
// enregistre la grille validée. Toute lecture et toute écriture portent sur le seul magasin du compte connecté.
import { createHash, randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { requireUser } from "@/lib/supabase/server";
import { appelerClaude } from "@/lib/agents/run";
import { estBudgetAtteint } from "@/lib/ia/budget";
import { SERVICE_INDISPONIBLE, alerterCreateur } from "@/lib/alerte-createur";
import { pagesPropres, type PageLue } from "@/lib/grilles";
import { TAILLE_MAX, preparerDocument } from "@/lib/grilles-document";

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
  if (f.size > TAILLE_MAX) return { ok: false, erreur: "Ce fichier dépasse 9 Mo : envoyez une photo moins lourde ou seulement les pages utiles." };
  const prepare = await preparerDocument({ nom: f.name, type: f.type, octets: new Uint8Array(await f.arrayBuffer()) }, entier(form.get("debut"), 1), entier(form.get("numero"), 1));
  if ("erreur" in prepare) return { ok: false, erreur: prepare.erreur };

  const { data: magasin } = await supabase.from("magasins").select("mode_demo").eq("owner_id", user.id).maybeSingle();
  if (!magasin) return { ok: false, erreur: "Votre magasin est introuvable. Rechargez la page." };
  // Mode démo : aucun appel à l'IA, aucun crédit consommé
  if (magasin.mode_demo)
    return { ok: false, erreur: "Mode démo actif : la lecture d’une photo ou d’un PDF a besoin de l’intelligence artificielle. Collez le tableau depuis Excel ou saisissez la grille, ou désactivez le mode démo dans Réglages." };
  const { premiere, derniere } = prepare;

  try {
    const sortie = await appelerClaude({
      system: SYSTEME, schema: SCHEMA, effort: "medium",
      fichiers: [{ nom: f.name.slice(0, 120), type: prepare.type, base64: prepare.base64 }],
      suivi: { ownerId: user.id, operationId: randomUUID(), route: "grille", categorie: "agent" },
      texte: premiere === derniere
        ? `Le document joint est la page ${premiere} de la grille. Donne-lui le numéro ${premiere}.`
        : `Le document joint contient les pages ${premiere} à ${derniere} de la grille, dans l'ordre : numérote-les de ${premiere} à ${derniere}.`,
    });
    return { ok: true, pages: pagesPropres(sortie, premiere, derniere), totalPages: prepare.totalPages, suivante: prepare.suivante };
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

/**
 * Clé du brouillon d'import du compte connecté, gardé dans le navigateur. Le brouillon n'est pas rangé dans les réglages
 * du magasin : le robot en service (version du 7 décembre) lit tous ces réglages, et les lignes en attente lui
 * arriveraient. La clé est tirée du compte (jamais son identifiant en clair) : deux comptes sur le même ordinateur
 * ne voient pas le brouillon l'un de l'autre.
 */
export async function cleBrouillonGrille(): Promise<string> {
  const { user } = await requireUser();
  return createHash("sha256").update(`miya-grille:${user.id}`).digest("hex").slice(0, 24);
}
