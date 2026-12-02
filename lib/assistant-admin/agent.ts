import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { DEFINITIONS_OUTILS, OUTILS_PAR_NOM, type Contexte } from "./outils";
import { aujourdhui } from "@/lib/abonnements";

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
- Demande d'abord confirmation quand l'action est lourde et que la demande ne la nomme pas explicitement :
  suspendre ou résilier un magasin, annuler une facture, générer les factures de tous les abonnés,
  changer le tarif standard, publier une tâche, ou toute action sur plusieurs magasins à la fois.
- Si plusieurs magasins ou tâches correspondent, demande lequel.
- Pour une tâche de Miya : une étape = une action précise à l'écran (où cliquer, quoi saisir), avec un point
  d'attention quand il y a un piège. Crée-la en brouillon ; le créateur la teste dans le navigateur avant de publier.
- Tu ne modifies ni le code ni le design de l'application, et tu ne vois pas les mots de passe ni l'IBAN :
  dis-le simplement si on te le demande (le code se modifie avec Claude Code).
- Montants : précise HT ou TTC. Dates au format jour/mois/année dans tes réponses.`;

export type Evenement =
  | { t: "texte"; v: string }
  | { t: "outil"; id: string; nom: string; ecriture: boolean; input: unknown }
  | { t: "resultat"; id: string; ok: boolean; lien?: string; erreur?: string }
  | { t: "erreur"; v: string };

const tronquer = (s: string, n = 30_000) => (s.length > n ? `${s.slice(0, n)}… (tronqué)` : s);

/**
 * Un tour de conversation : Claude répond, appelle les outils, et ainsi de suite jusqu'à sa réponse finale.
 * `messages` est complété en place (réponses complètes de l'assistant + résultats d'outils) pour être sauvegardé.
 */
export async function* tourDeConversation(
  ctx: Contexte, messages: Anthropic.Beta.BetaMessageParam[],
): AsyncGenerator<Evenement> {
  let reessais = 0;
  for (let tour = 0; tour < MAX_TOURS; tour++) {
    const flux = anthropic().beta.messages.stream({
      model: MODELE,
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium" },
      cache_control: { type: "ephemeral" },
      system: `${SYSTEM}\n\nAujourd'hui : ${aujourdhui()}.`,
      tools: DEFINITIONS_OUTILS,
      messages,
    });

    let message: Anthropic.Beta.BetaMessage;
    try {
      for await (const ev of flux) {
        if (ev.type === "content_block_delta" && ev.delta.type === "text_delta") yield { t: "texte", v: ev.delta.text };
      }
      message = await flux.finalMessage();
      reessais = 0;
    } catch (err) {
      // Entrée d'outil illisible ou connexion coupée : on relance le tour ; les erreurs de l'API remontent
      if (err instanceof Anthropic.APIError || reessais++ >= 2) throw err;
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
      try {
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
