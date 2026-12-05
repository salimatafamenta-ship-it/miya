import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { DEFINITIONS_OUTILS, OUTILS_PAR_NOM, type Contexte } from "./outils";
import { aujourdhui } from "@/lib/abonnements";
import { randomUUID } from "node:crypto";
import { borneRequete, estimerRequete, tokensEntree } from "@/lib/ia/estimation";
import { finaliser, nonFacture, codeErreur, reessayable, reserver, REESSAIS_MAX, type Suivi } from "@/lib/ia/budget";
import { compteurs } from "@/lib/ia/modeles";
import { dbBudget } from "@/lib/ia/serveur";

const MODELE = "claude-opus-5-5";
const MAX_TOURS = 20;
let client: Anthropic | null = null;
const anthropic = () => (client ??= new Anthropic());

const SYSTEM = `Tu es l'assistant de l'espace Admin de Miya, la plateforme qui fait l'administratif des opticiens
(prises en charge, devis, facturation, tiers payant) avec des agents Claude et un robot navigateur.
Tu parles au créateur de Miya (Sola Santé). Tu réponds en français, simplement et brièvement, comme un collègue.

Ce que tu peux faire avec tes outils : consulter et piloter les magasins clients (abonnement, essai, prix négocié,
notes internes, mode démo ou réel), les factures d'abonnement, les paramètres de la plateforme (tarif, essai,
annonce à tous les opticiens, émetteur des factures), les prospects du marketing (demandes du site, listes
importées, statut et notes de suivi), les tâches de Miya (écrites étape par étape, puis publiées
pour les opticiens) et les règles des assistants.

Façon de travailler :
- Avant de modifier quelque chose, retrouve-le avec un outil de lecture : n'invente jamais un identifiant.
- Si la demande est claire, fais-la directement, puis dis en une ou deux phrases ce qui a changé.
- Actions lourdes (suspendre ou résilier un magasin, annuler une facture, générer les factures de tous les abonnés,
  changer le tarif standard, publier une tâche) : appelle l'outil normalement ; il n'est PAS exécuté tout de suite,
  le créateur voit un bouton « Confirmer » sous ta réponse. Dis-lui en une phrase de confirmer avec le bouton,
  sans rappeler l'outil. Un message « [Bouton] … » t'indique ensuite s'il a confirmé ou annulé.
- Pour toute autre action sur plusieurs magasins à la fois, demande d'abord confirmation par écrit.
- Pour modifier une tâche qui utilise des mini-tâches, recopie le champ « brique » de ces étapes (sinon le lien est perdu).
- Si plusieurs magasins ou tâches correspondent, demande lequel.
- Pour une tâche de Miya : une étape = une action précise à l'écran (où cliquer, quoi saisir), avec un point
  d'attention quand il y a un piège. Crée-la en brouillon ; le créateur la teste dans le navigateur avant de publier.
- Tu ne modifies ni le code ni le design de l'application, et tu ne vois pas les mots de passe ni l'IBAN :
  dis-le simplement si on te le demande (le code se modifie avec Claude Code).
- Montants : précise HT ou TTC. Dates au format jour/mois/année dans tes réponses.
Style d'écriture (identité Miya) :
- Aucun emoji ni pictogramme Unicode décoratif dans le texte que tu rédiges.
- Vouvoiement, phrases courtes, ton professionnel et chaleureux, sans jargon inutile.
- Tu parles à la première personne (« j'ai préparé », « je n'ai pas trouvé »).
- N'affirme jamais qu'une action a été faite (envoi, enregistrement, paiement) si elle n'est pas confirmée.
- Ne modifie jamais le contenu d'origine d'un document : signale plutôt ce qui doit être vérifié.`;

export type Evenement =
  | { t: "texte"; v: string }
  | { t: "outil"; id: string; nom: string; ecriture: boolean; input: unknown }
  | { t: "resultat"; id: string; ok: boolean; lien?: string; erreur?: string }
  | { t: "confirmation"; id: string; texte: string }
  | { t: "erreur"; v: string };

const tronquer = (s: string, n = 30_000) => (s.length > n ? `${s.slice(0, n)}… (tronqué)` : s);

/**
 * Un tour de conversation : Claude répond, appelle les outils, et ainsi de suite jusqu'à sa réponse finale.
 * `messages` est complété en place (réponses complètes de l'assistant + résultats d'outils) pour être sauvegardé.
 */
export async function* tourDeConversation(
  ctx: Contexte, messages: Anthropic.Beta.BetaMessageParam[], signal?: AbortSignal,
): AsyncGenerator<Evenement> {
  let reessais = 0;
  // Une demande du créateur = une opération pour le plafond de dépense (catégorie réglable « assistant_createur »)
  const suivi: Suivi = { ownerId: null, operationId: randomUUID(), route: "assistant_createur", categorie: "assistant_createur" };
  // Historique déjà envoyé au tour précédent : servi par le cache (estimation seulement)
  let prefixeEnCache = tokensEntree(messages.slice(0, -1));
  for (let tour = 0; tour < MAX_TOURS; tour++) {
    if (signal?.aborted) return;
    // Aucun repli vers un autre modèle : un refus de sécurité reste un refus (pas de « fallbacks »)
    const params = {
      model: MODELE,
      max_tokens: 32000,
      output_config: { effort: "medium" as const },
      cache_control: { type: "ephemeral" as const },
      system: `${SYSTEM}\n\nAujourd'hui : ${aujourdhui()}.`,
      tools: DEFINITIONS_OUTILS,
      messages,
    };
    // Réserve la borne haute avant l'appel : lève BudgetAtteint si un plafond serait dépassé
    const borne = borneRequete(params).usd;
    const reservation = await reserver(dbBudget(), suivi, borne, Math.min(borne, estimerRequete(params, suivi.route, prefixeEnCache).usd));
    const debut = Date.now();
    // Réessais du SDK désactivés : chaque nouvel essai passe par une nouvelle réservation (ci-dessous)
    const flux = anthropic().beta.messages.stream(params, { signal, maxRetries: 0 });

    let message: Anthropic.Beta.BetaMessage;
    try {
      for await (const ev of flux) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield { t: "texte", v: ev.delta.text };
      }
      message = await flux.finalMessage();
      reessais = 0;
      await finaliser(dbBudget(), reservation, suivi, {
        modele: message.model, effort: "medium", usage: message.usage, dureeMs: Date.now() - debut,
        succes: message.stop_reason !== "refusal", arret: message.stop_reason,
      });
      const c = compteurs(message.usage);
      prefixeEnCache = c.entree + c.cacheEcriture + c.cacheLecture;
    } catch (err) {
      // Coût inconnu (arrêt, coupure) : on retient la borne haute ; erreur de l'API : rien de facturé
      await finaliser(dbBudget(), reservation, suivi, {
        modele: MODELE, effort: "medium", usage: null, dureeMs: Date.now() - debut, succes: false,
        erreur: codeErreur(err), coutSiInconnu: nonFacture(err) ? 0 : undefined,
      });
      // Entrée d'outil illisible, connexion coupée ou surcharge passagère : on relance le tour (nouvelle réservation).
      // Les autres erreurs de l'API remontent ; un refus du modèle n'arrive jamais ici (réponse normale).
      if (signal?.aborted || (err instanceof Anthropic.APIError && !reessayable(err)) || reessais++ >= REESSAIS_MAX) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** (reessais - 1)));
      continue;
    }

    if (message.stop_reason === "refusal") {
      yield { t: "erreur", v: "Claude a refusé cette demande." };
      return;
    }
    if (message.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: message.content });
      continue;
    }
    const appels = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (!appels.length) {
      messages.push({ role: "assistant", content: message.content });
      return;
    }
    if (message.stop_reason === "max_tokens") {
      yield { t: "erreur", v: "Réponse trop longue, coupée avant la fin. Reformulez en plus petit." };
      return;
    }

    messages.push({ role: "assistant", content: message.content });
    const resultats: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const appel of appels) {
      const o = OUTILS_PAR_NOM.get(appel.name);
      yield { t: "outil", id: appel.id, nom: appel.name, ecriture: !!o?.ecriture, input: appel.input };
      if (!o) {
        resultats.push({ type: "tool_result", tool_use_id: appel.id, is_error: true, content: "Outil inconnu." });
        yield { t: "resultat", id: appel.id, ok: false, erreur: "Outil inconnu" };
        continue;
      }
      // Les entrées arrivent sans validation côté serveur (streaming) : on vérifie avant d'exécuter
      const entree = o.schema.safeParse(appel.input);
      if (!entree.success) {
        resultats.push({ type: "tool_result", tool_use_id: appel.id, is_error: true, content: `Entrée invalide : ${entree.error.message}` });
        yield { t: "resultat", id: appel.id, ok: false, erreur: "Entrée invalide" };
        continue;
      }
      if (signal?.aborted) {
        resultats.push({ type: "tool_result", tool_use_id: appel.id, is_error: true, content: "Interrompu par le créateur (bouton Stop)." });
        yield { t: "resultat", id: appel.id, ok: false, erreur: "Interrompu" };
        continue;
      }
      try {
        // Action lourde : seul le bouton « Confirmer » du créateur l'exécutera
        const aConfirmer = o.confirmer ? await o.confirmer(ctx, entree.data) : null;
        if (aConfirmer) {
          resultats.push({ type: "tool_result", tool_use_id: appel.id, content: `NON EXÉCUTÉ pour l'instant : « ${aConfirmer} » attend que le créateur clique sur « Confirmer » sous ta réponse. Ne rappelle pas cet outil.` });
          yield { t: "confirmation", id: appel.id, texte: aConfirmer };
          continue;
        }
        const sortie = await o.executer(ctx, entree.data);
        resultats.push({ type: "tool_result", tool_use_id: appel.id, content: tronquer(JSON.stringify(sortie.donnees)) });
        yield { t: "resultat", id: appel.id, ok: true, lien: sortie.lien };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        resultats.push({ type: "tool_result", tool_use_id: appel.id, is_error: true, content: msg });
        yield { t: "resultat", id: appel.id, ok: false, erreur: msg };
      }
    }
    messages.push({ role: "user", content: resultats });
  }
  yield { t: "erreur", v: "Trop d'étapes pour une seule demande : je m'arrête là. Dites-moi comment continuer." };
}

/** Exécute une action lourde après le clic « Confirmer » du créateur (entrée revalidée). */
export async function executerConfirme(ctx: Contexte, nom: string, input: unknown) {
  const o = OUTILS_PAR_NOM.get(nom);
  if (!o) throw new Error("Outil inconnu.");
  const entree = o.schema.safeParse(input);
  if (!entree.success) throw new Error("Entrée invalide.");
  return o.executer(ctx, entree.data);
}

/** Après un arrêt : des appels d'outil sans résultat rendraient la conversation illisible pour l'API. */
export function reparerApresArret(messages: Anthropic.Beta.BetaMessageParam[]) {
  const der = messages[messages.length - 1];
  if (der?.role !== "assistant" || !Array.isArray(der.content)) return;
  const appels = der.content.filter((b) => b.type === "tool_use") as Anthropic.Beta.BetaToolUseBlockParam[];
  if (appels.length) messages.push({
    role: "user",
    content: appels.map((a) => ({ type: "tool_result" as const, tool_use_id: a.id, is_error: true, content: "Interrompu par le créateur (bouton Stop)." })),
  });
}
