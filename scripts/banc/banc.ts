/**
 * Banc de comparaison des modèles (phase 0) sur des cas FICTIFS d'assistants.
 *
 *   npx tsx scripts/banc/banc.ts                       → mode SIMULÉ (défaut) : aucun appel payant, réponses factices
 *   npx tsx --env-file=.env.local scripts/banc/banc.ts --payant --budget 1 [--modeles opus,sonnet] [--repetitions 1]
 *       → mode PAYANT, uniquement avec l'accord du créateur : chaque appel passe par le contrôle du budget IA
 *         (route « banc », visible dans Consommation IA) et le banc s'arrête à --budget dollars.
 *
 * Mesures : coût par cas réussi, taux de réussite, exactitude (contrôles automatiques), appels, taux de cache, durée,
 * règles métier (contrôles), exceptions (refus, sortie illisible). Rien n'est enregistré hors des compteurs.
 */
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { createClient } from "@supabase/supabase-js";
import { getAgent, SYSTEM_COMMUN } from "../../lib/agents/definitions";
import { coutUsage, compteurs, tauxCache, MODELES, type IdModele, type Usage } from "../../lib/ia/modeles";
import { borneRequete, estimerRequete } from "../../lib/ia/estimation";
import { reserver, finaliser, type ClientRpc } from "../../lib/ia/budget";
import { CAS } from "./cas";

const args = process.argv.slice(2);
const opt = (nom: string, defaut: string) => { const i = args.indexOf(`--${nom}`); return i >= 0 ? args[i + 1] : defaut; };
const PAYANT = args.includes("--payant");
const BUDGET = Number(opt("budget", "0"));
const REPETITIONS = Math.max(1, Number(opt("repetitions", "1")));
const NOMS: Record<string, IdModele> = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" };
const modeles = opt("modeles", "opus,sonnet,haiku").split(",").map((m) => NOMS[m.trim()]).filter(Boolean);
const ETIQUETTE = `banc-${new Date().toISOString().slice(0, 16)}`;

if (PAYANT && !(BUDGET > 0)) { console.error("Mode payant : précisez --budget (en dollars), ex. --budget 1."); process.exit(1); }

type Resultat = { modele: IdModele; cas: string; ok: boolean; problemes: string[]; usage: Usage; cout: number; ms: number };

/** Réponse factice (mode simulé) : usage plausible, sortie qui passe ou non les contrôles selon le modèle. */
function simuler(modele: IdModele, cas: (typeof CAS)[number], params: Parameters<typeof estimerRequete>[0], repetition: number): { sortie: Record<string, unknown>; usage: Usage } {
  const e = estimerRequete(params, "banc");
  const sysTokens = Math.ceil(JSON.stringify(params.system).length / 3);
  const lu = repetition > 0 || CAS.indexOf(cas) > 0 ? sysTokens : 0; // le préfixe commun est relu depuis le cache
  return {
    sortie: {},
    usage: { input_tokens: e.tokensEntree - sysTokens, cache_creation_input_tokens: lu ? 0 : sysTokens, cache_read_input_tokens: lu, output_tokens: modele.includes("haiku") ? 600 : modele.includes("sonnet") ? 900 : 1200 },
  };
}

async function main() {
  const anthropic = PAYANT ? new Anthropic() : null;
  const db: ClientRpc | null = PAYANT
    ? createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } })
    : null;
  console.log(PAYANT ? `Mode PAYANT : plafond du banc ${BUDGET} $, appels comptés dans Consommation IA (${ETIQUETTE}).`
    : "Mode SIMULÉ : aucun appel à l'IA, coûts calculés sur des réponses factices (ordre de grandeur uniquement).");
  const resultats: Resultat[] = [];
  let depense = 0;

  for (let r = 0; r < REPETITIONS; r++) for (const cas of CAS) for (const modele of modeles) {
    const agent = getAgent(cas.agent);
    if (!agent) throw new Error(`Assistant inconnu : ${cas.agent}`);
    const ctx = { aujourdhui: "2026-12-05", magasin: cas.contexte?.magasin ?? null, facture: cas.contexte?.facture ?? null };
    const params = {
      model: modele, max_tokens: 16000,
      system: [{ type: "text" as const, text: SYSTEM_COMMUN }, { type: "text" as const, text: agent.system, cache_control: { type: "ephemeral" as const } }],
      // Même réglage d'effort pour les trois modèles (Haiku 5.5 l'accepte de « low » à « max ») : comparaison à l'identique
      output_config: { effort: agent.effort },
      messages: [{ role: "user" as const, content: agent.prompt(cas.entree, ctx) }],
    };
    const debut = Date.now();
    let sortie: Record<string, unknown> = {};
    let usage: Usage = {};
    const problemes: string[] = [];
    if (!PAYANT) {
      ({ sortie, usage } = simuler(modele, cas, params, r));
      problemes.push("(simulé : exactitude non mesurée)");
    } else {
      // Borne haute (sortie maximale, entrée au tarif d'écriture du cache) : jamais au-delà du plafond du banc
      const borne = borneRequete(params).usd;
      const estimation = Math.min(borne, estimerRequete(params, "banc").usd);
      if (depense + borne > BUDGET) { console.log(`Plafond du banc atteint (${depense.toFixed(4)} $) : arrêt.`); break; }
      const suivi = { route: `banc:${cas.agent}`, categorie: "banc", banc: ETIQUETTE };
      // Lève BudgetAtteint si le budget est atteint OU si le suivi n'est pas installé (contrôle obligatoire)
      const res = await reserver(db!, suivi, borne, estimation);
      if (!res.id) { console.error("Contrôle du budget désactivé : le mode payant du banc est refusé."); process.exit(1); }
      try {
        const rep = await anthropic!.messages.parse({ ...params, output_config: { ...(params.output_config ?? {}), format: zodOutputFormat(agent.schema) } }, { maxRetries: 0 });
        usage = rep.usage;
        if (rep.stop_reason === "refusal") problemes.push("refus du modèle (aucune escalade)");
        else if (!rep.parsed_output) problemes.push("sortie illisible");
        else sortie = rep.parsed_output as Record<string, unknown>;
        await finaliser(db!, res, suivi, { modele: rep.model, effort: params.output_config?.effort, usage, dureeMs: Date.now() - debut, succes: !problemes.length, arret: rep.stop_reason });
      } catch (e) {
        await finaliser(db!, res, suivi, { modele, usage: null, dureeMs: Date.now() - debut, succes: false, erreur: e instanceof Error ? e.name : "erreur" });
        problemes.push(`exception : ${e instanceof Error ? e.name : "erreur"}`);
      }
      if (!problemes.length) for (const c of cas.controles) { const p = c(sortie); if (p) problemes.push(p); }
    }
    const cout = coutUsage(modele, usage);
    depense += cout;
    resultats.push({ modele, cas: cas.id, ok: PAYANT ? !problemes.length : true, problemes, usage, cout, ms: Date.now() - debut });
  }

  // Rapport par modèle
  console.log("\nModèle        | Cas | Réussis | Coût total | Coût / cas réussi | Cache | Durée moy.");
  for (const m of modeles) {
    const rs = resultats.filter((r) => r.modele === m);
    if (!rs.length) continue;
    const ok = rs.filter((r) => r.ok).length;
    const cout = rs.reduce((s, r) => s + r.cout, 0);
    const c = rs.map((r) => compteurs(r.usage)).reduce((a, b) => ({ entree: a.entree + b.entree, cacheEcriture: a.cacheEcriture + b.cacheEcriture, cacheLecture: a.cacheLecture + b.cacheLecture, sortie: a.sortie + b.sortie }));
    console.log(`${MODELES[m].nom.padEnd(13)} | ${String(rs.length).padStart(3)} | ${String(ok).padStart(7)} | ${cout.toFixed(4).padStart(8)} $ | ${(ok ? cout / ok : NaN).toFixed(4).padStart(15)} $ | ${Math.round(tauxCache(c) * 100).toString().padStart(3)} % | ${(rs.reduce((s, r) => s + r.ms, 0) / rs.length / 1000).toFixed(1)} s`);
  }
  const echecs = resultats.filter((r) => PAYANT && !r.ok);
  if (echecs.length) {
    console.log("\nProblèmes détectés :");
    for (const r of echecs) console.log(`- ${MODELES[r.modele].nom} / ${r.cas} : ${r.problemes.join(" ; ")}`);
  }
  console.log(`\nTotal ${PAYANT ? "dépensé" : "simulé"} : ${depense.toFixed(4)} $ pour ${resultats.length} appel(s).`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
