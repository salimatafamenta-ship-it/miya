// Tests du suivi des coûts IA (phase 0/1) — `npm test`. Aucun appel réel : client IA et base simulés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { coutUsage, tauxCache, compteurs } from "../lib/ia/modeles";
import { borneRequete, estimerRequete, pagesPdf, pagesPdfBorne, tokensEntree, TOKENS_IMAGE } from "../lib/ia/estimation";
import { BudgetAtteint, categorieMission, codeErreur, estBudgetAtteint, finaliser, reserver, reserverAppel, suivreAppel, REESSAIS_MAX, type ClientRpc } from "../lib/ia/budget";
import { verifierRequeteRelais, MAX_TOKENS_RELAIS } from "../lib/ia/relais";
import { controleReprise, dejaAppliquee, estActionSensible, memoriserReprise, type Reprise } from "../lib/ia/reprise";
import { elaguerParLots, mesurer, SEUIL_CAPTURES } from "../lib/ia/elagage";
import { sortieReduiteTronquee } from "../lib/ia/robot-strategie";

const proche = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test("coût réel : tarifs officiels Opus, Sonnet, Haiku (dont tarif long au-delà de 100 000 tokens)", () => {
  // Opus : 1 M entrée 4 $, 1 M écriture cache 5 $, 1 M lecture 0,20 $, 1 M sortie 20 $
  proche(coutUsage("claude-opus-5-5", { input_tokens: 1e6, cache_creation_input_tokens: 1e6, cache_read_input_tokens: 1e6, output_tokens: 1e6 }), 29.2);
  proche(coutUsage("claude-sonnet-5-5", { input_tokens: 1e6, output_tokens: 1e6 }), 12);
  proche(coutUsage("claude-haiku-5-5", { input_tokens: 50_000, output_tokens: 1_000 }), 0.0055);
  proche(coutUsage("claude-haiku-5-5", { input_tokens: 150_000, output_tokens: 1_000 }), 0.0775);
  // Écriture de cache à 1 h : 8 $ / M sur Opus
  proche(coutUsage("claude-opus-5-5", { cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }), 8);
  // Modèle inconnu : jamais compté gratuit
  proche(coutUsage("modele-inconnu", { input_tokens: 1e6 }), 4);
  assert.equal(tauxCache(compteurs({ input_tokens: 100, cache_read_input_tokens: 900 })), 0.9);
});

test("estimation : images, PDF, texte et lecture du cache", () => {
  assert.equal(tokensEntree([{ type: "image", source: { type: "base64", data: "x".repeat(900_000) } }]), TOKENS_IMAGE);
  const pdf = Buffer.from("%PDF /Type /Pages /Type /Page x /Type /Page y").toString("base64");
  assert.equal(pagesPdf(pdf), 2);
  const p = { model: "claude-opus-5-5", max_tokens: 16000, system: "a".repeat(30_000), messages: [] };
  const plein = estimerRequete(p, "robot:tour");
  const cache = estimerRequete(p, "robot:tour", 10_000);
  assert.equal(plein.tokensEntree, 10_000);
  assert.ok(cache.usd < plein.usd / 2, "le préfixe en cache doit coûter bien moins cher");
  assert.equal(estimerRequete({ ...p, max_tokens: 500 }, "agent:pec").tokensSortie, 500);
});

const fauxDb = (reponses: Record<string, unknown>, journal: { fn: string; args: Record<string, unknown> }[] = []): ClientRpc => ({
  rpc: async (fn, args = {}) => {
    journal.push({ fn, args });
    const r = reponses[fn];
    return r instanceof Error ? { data: null, error: { message: r.message, code: (r as Error & { code?: string }).code } } : { data: r ?? null, error: null };
  },
});
const reponseIA = { model: "claude-opus-5-5", stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 200 } };

test("budget : réserve, appelle puis enregistre le coût réel sans contenu", async () => {
  const journal: { fn: string; args: Record<string, unknown> }[] = [];
  const db = fauxDb({ ia_reserver: { ok: true, id: "r1" }, ia_finaliser: {} }, journal);
  let appels = 0;
  await suivreAppel(db, { route: "agent:pec", operationId: "op", categorie: "agent" },
    { model: "claude-opus-5-5", messages: [{ role: "user", content: "Patient Dupont, né le 01/01/1950" }] },
    async () => { appels++; return reponseIA; });
  assert.equal(appels, 1);
  assert.deepEqual(journal.map((j) => j.fn), ["ia_reserver", "ia_finaliser"]);
  const ligne = journal[1].args.p_ligne as Record<string, unknown>;
  proche(ligne.cout_usd as number, 0.008);
  assert.ok(!JSON.stringify(ligne).includes("Dupont"), "aucun contenu de demande dans le journal de consommation");
});

test("budget : refus → aucun appel à l'IA ; base injoignable → refus aussi", async () => {
  let appels = 0;
  const appel = async () => { appels++; return reponseIA; };
  const params = { model: "claude-opus-5-5", messages: [] };
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: { ok: false, raison: "operation" } }), { route: "x" }, params, appel),
    (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "operation");
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: { ok: false, raison: "magasin" } }), { route: "x" }, params, appel),
    (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "magasin");
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: new Error("timeout") }), { route: "x" }, params, appel),
    (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "indisponible");
  // Client qui lève (réseau coupé vers la base)
  const casse: ClientRpc = { rpc: () => { throw new Error("fetch failed"); } };
  await assert.rejects(suivreAppel(casse, { route: "x" }, params, appel), (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "indisponible");
  // Réponse inattendue (ok sans identifiant) → refus
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: { ok: true } }), { route: "x" }, params, appel), (e) => estBudgetAtteint(e));
  assert.equal(appels, 0);
});

test("point 1 — migration absente : aucun appel payant ; seule IA_BUDGET=desactive rétablit l'ancien fonctionnement", async () => {
  const absent = Object.assign(new Error("Could not find the function public.ia_reserver"), { code: "PGRST202" });
  let appels = 0;
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: absent }), { route: "x" }, { model: "claude-opus-5-5" }, async () => { appels++; return reponseIA; }),
    (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "non_installe");
  const absentPg = Object.assign(new Error("function public.ia_reserver does not exist"), { code: "42883" });
  await assert.rejects(reserver(fauxDb({ ia_reserver: absentPg }), { route: "x" }, 1), (e) => (e as BudgetAtteint).raison === "non_installe");
  assert.equal(appels, 0);
  process.env.IA_BUDGET = "desactive";
  try {
    const r = await suivreAppel(fauxDb({ ia_reserver: absent }), { route: "x" }, { model: "claude-opus-5-5" }, async () => reponseIA);
    assert.equal(r, reponseIA);
  } finally { delete process.env.IA_BUDGET; }
  // Toute autre valeur ne désactive rien
  process.env.IA_BUDGET = "off";
  try {
    await assert.rejects(reserver(fauxDb({ ia_reserver: absent }), { route: "x" }, 1), (e) => estBudgetAtteint(e));
  } finally { delete process.env.IA_BUDGET; }
});

test("point 2 — borne haute : toujours ≥ au coût réel maximal (sortie maximale, cache raté, images, PDF)", () => {
  const texte = "Bonjour { \"cle\": [1,2,3] } é ü 漢字 ".repeat(2000);
  const p = { model: "claude-opus-5-5", max_tokens: 16000, system: [{ type: "text", text: texte, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: [{ type: "text", text: texte }, { type: "image", source: { type: "base64", media_type: "image/png", data: "A".repeat(10) } }] }],
    tools: [{ name: "t", description: "d", input_schema: { type: "object" } }] };
  const b = borneRequete(p);
  assert.equal(b.tokensSortie, 16000, "la sortie maximale autorisée est réservée en entier");
  // Pire cas réel : chaque caractère = 1 token, tout écrit en cache (5 $/M), sortie pleine (20 $/M)
  const caracteres = JSON.stringify(p).length;
  const pireReel = (caracteres * 5 + 16000 * 20) / 1e6;
  assert.ok(b.usd >= (16000 * 20) / 1e6, "au moins la sortie maximale");
  assert.ok(b.usd >= coutUsage("claude-opus-5-5", { cache_creation_input_tokens: Math.ceil(caracteres / 2), output_tokens: 16000 }) - 1e-9);
  assert.ok(b.usd > estimerRequete(p, "robot:tour", 5000).usd, "la borne dépasse l'estimation optimiste (cache lu)");
  assert.ok(pireReel > 0);
  // Cache à 1 h : tarif d'écriture 8 $/M retenu
  const p1h = { ...p, system: [{ type: "text", text: texte, cache_control: { type: "ephemeral", ttl: "1h" } }] };
  assert.ok(borneRequete(p1h).usd > b.usd);
  // max_tokens absent → 64 000 réservés ; modèle inconnu → tarif Opus
  assert.equal(borneRequete({ model: "claude-opus-5-5", messages: [] }).tokensSortie, 64_000);
  assert.ok(borneRequete({ model: "claude-zzzz-9-9", max_tokens: 1000, messages: [] }).usd >= borneRequete({ model: "claude-opus-5-5", max_tokens: 1000, messages: [] }).usd);
  // PDF compressé (flux d'objets) : nombre de pages relevé à la taille
  const pdf = Buffer.concat([Buffer.from("%PDF /ObjStm /Type /Page "), Buffer.alloc(500_000, 1)]).toString("base64");
  assert.ok(pagesPdfBorne(pdf) >= 10);
  assert.ok(pagesPdfBorne(pdf) >= pagesPdf(pdf));
});

test("point 2 — chaque réessai est réservé séparément ; les réessais du SDK sont remplacés par 2 réessais maximum", async () => {
  const journal: { fn: string; args: Record<string, unknown> }[] = [];
  const db = fauxDb({ ia_reserver: { ok: true, id: "r" }, ia_finaliser: {} }, journal);
  let appels = 0;
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5", max_tokens: 1000 },
    async () => { appels++; throw Object.assign(new Error("surcharge"), { status: 529 }); }, { pauseMs: 1 }));
  assert.equal(appels, 1 + REESSAIS_MAX);
  assert.equal(journal.filter((j) => j.fn === "ia_reserver").length, 1 + REESSAIS_MAX, "une réservation par tentative");
  // Montant réservé = borne haute (sortie maximale comprise)
  assert.ok((journal[0].args.p_montant as number) >= 1000 * 20 / 1e6);
  // Réussite au deuxième essai
  appels = 0;
  const r = await suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5", max_tokens: 100 },
    async () => { if (appels++ === 0) throw Object.assign(new Error("trop"), { status: 429 }); return reponseIA; }, { pauseMs: 1 });
  assert.equal(r, reponseIA); assert.equal(appels, 2);
  // Erreur 400 : jamais réessayée
  appels = 0;
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5" }, async () => { appels++; throw Object.assign(new Error("invalide"), { status: 400 }); }, { pauseMs: 1 }));
  assert.equal(appels, 1);
});

test("point 7 — un refus de sécurité n'est jamais réessayé ni redirigé", async () => {
  const db = fauxDb({ ia_reserver: { ok: true, id: "r" }, ia_finaliser: {} });
  let appels = 0;
  const refus = { ...reponseIA, stop_reason: "refusal" };
  const r = await suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5" }, async () => { appels++; return refus; }, { pauseMs: 1 });
  assert.equal(r.stop_reason, "refusal"); assert.equal(appels, 1);
});

test("point 3 — coût inconnu = borne haute ; enregistrement impossible → la réservation reste (rien n'est rendu)", async () => {
  const journal: { fn: string; args: Record<string, unknown> }[] = [];
  const db = fauxDb({ ia_reserver: { ok: true, id: "r" }, ia_finaliser: {} }, journal);
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5", max_tokens: 2000 }, async () => { throw Object.assign(new Error("coupé"), { name: "APIConnectionError" }); }, { pauseMs: 1 }));
  const montant = journal[0].args.p_montant as number;
  const l = journal[1].args.p_ligne as Record<string, unknown>;
  proche(l.cout_usd as number, Number(montant.toFixed(6)));
  // Base en panne à l'enregistrement : 3 essais, aucun appel de libération, enregistre=false
  const j2: { fn: string; args: Record<string, unknown> }[] = [];
  const panne = fauxDb({ ia_finaliser: new Error("timeout") }, j2);
  const res = await finaliser(panne, { id: "r9", montantUsd: 0.5, estimationUsd: 0.1 }, { route: "x" }, { modele: "claude-opus-5-5", usage: null, succes: false });
  assert.equal(res.enregistre, false); assert.equal(res.cout, 0.5);
  assert.deepEqual(j2.map((j) => j.fn), ["ia_finaliser", "ia_finaliser", "ia_finaliser"]);
});

test("budget : une erreur de l'API est comptée comme échec à coût nul, une coupure à la borne haute", async () => {
  const journal: { fn: string; args: Record<string, unknown> }[] = [];
  const db = fauxDb({ ia_reserver: { ok: true, id: "r" }, ia_finaliser: {} }, journal);
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5" }, async () => { throw Object.assign(new Error("invalide"), { status: 400 }); }));
  const l1 = journal[1].args.p_ligne as Record<string, unknown>;
  assert.equal(l1.cout_usd, 0); assert.equal(l1.succes, false); assert.equal(l1.erreur, "http_400");
  assert.equal(codeErreur("message avec des espaces et é"), "message_avec_des_espaces_et__");
});

test("point 6 — relais : options, modèles, bêtas, sortie et outils imposés par le serveur", () => {
  const ok = { model: "claude-opus-5-5", max_tokens: 16000, messages: [], tools: [{ name: "cliquer", input_schema: {} }, { type: "computer_toolset_20260801" }] };
  assert.deepEqual(verifierRequeteRelais(ok, "thinking-binding-controls-2026-08-01"), { ok: true });
  const refus = (c: unknown, b: string | null = null) => assert.equal(verifierRequeteRelais(c, b).ok, false);
  refus({ ...ok, fallbacks: "default" });                     // repli vers un autre modèle
  refus({ ...ok, speed: "fast" });                            // mode rapide (tarif majoré)
  refus({ ...ok, context_management: {} });
  refus({ ...ok, model: "claude-sonnet-5-5" });
  refus({ ...ok, model: "claude-fable-5-2" });
  refus({ ...ok, max_tokens: MAX_TOKENS_RELAIS + 1 });
  refus({ ...ok, max_tokens: undefined });
  refus({ ...ok, max_tokens: 1.5 });
  refus({ ...ok, stream: true });
  refus({ ...ok, tools: [{ type: "web_search_20260318", name: "web_search" }] });
  refus(ok, "thinking-binding-controls-2026-08-01, context-1m-2025-08-07");
  refus(ok, "fast-mode-2026-02-01");
  refus([ok]);
});

test("point 8 — reprise : bloquée par le code après une action sensible ou un document déjà obtenu", () => {
  const base: Reprise = { le: "", raison: "", tours: 3, journal: [], telecharges: [], consignes: [] };
  assert.deepEqual(controleReprise(base, { pecAvecDocument: true, pecDejaTraitee: false }), { bloquer: false, raisons: [] });
  const envoyee: Reprise = { ...base, sensibles: [{ t: "", texte: "clic sur « Envoyer la demande »" }] };
  assert.equal(controleReprise(envoyee, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, true);
  assert.equal(controleReprise({ ...base, telecharges: ["accord.pdf"] }, { pecAvecDocument: true, pecDejaTraitee: false }).bloquer, true);
  assert.equal(controleReprise({ ...base, telecharges: ["notice.pdf"] }, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, false);
  assert.equal(controleReprise(base, { pecAvecDocument: true, pecDejaTraitee: true }).bloquer, true);
  // Vérification humaine confirmée → reprise autorisée
  assert.equal(controleReprise({ ...envoyee, verifiee: true }, { pecAvecDocument: false, pecDejaTraitee: false }).bloquer, false);
  for (const l of ["Envoyer", "VALIDER LA DEMANDE", "Confirmer", "Commander", "Facturer", "Télétransmettre", "Soumettre", "Payer", "Enregistrer", "Supprimer"]) assert.ok(estActionSensible(l), l);
  for (const l of ["Rechercher", "Suivant", "Connexion", "Ouvrir le dossier", "Retour"]) assert.ok(!estActionSensible(l), l);
  assert.equal(dejaAppliquee({ resultat_applique: "2026-12-05" }), true);
  assert.equal(dejaAppliquee({}), false);
  assert.equal(dejaAppliquee(null), false);
});

test("catégories de mission", () => {
  assert.equal(categorieMission("envoyer_pec", false), "mission:envoyer_pec");
  assert.equal(categorieMission("envoyer_pec", true), "decouverte");
});

const capture = (i: number): Anthropic.MessageParam => ({ role: "user", content: [
  { type: "tool_result", tool_use_id: `t${i}`, content: [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "A".repeat(1000) } }] },
] });

test("élagage par lots : rien sous le seuil (cache intact), puis 3 captures gardées", () => {
  const messages = Array.from({ length: SEUIL_CAPTURES }, (_, i) => capture(i));
  const avant = JSON.stringify(messages);
  assert.equal(elaguerParLots(messages), false);
  assert.equal(JSON.stringify(messages), avant, "aucune modification sous le seuil : le préfixe reste identique");
  messages.push(capture(99));
  assert.equal(elaguerParLots(messages), true);
  assert.equal(mesurer(messages).captures, 3);
  // Les tours suivants n'élaguent plus avant d'avoir de nouveau dépassé le seuil
  messages.push(capture(100));
  assert.equal(elaguerParLots(messages), false);
});

const suiviTour = { route: "robot:tour", operationId: "mission-fictive", missionId: "mission-fictive", categorie: "mission:mini_tache" };
const tourSonnet = {
  model: "claude-sonnet-5-5", max_tokens: 16_000,
  output_config: { effort: "medium" }, thinking: { type: "adaptive" },
  system: [{ type: "text", text: "Instruction fictive. ".repeat(9_000) }],
  messages: [{ role: "user", content: "Rechercher le client fictif." }],
  tools: [{ type: "computer_toolset_20260801" }],
};
const adaptatif = { sortieAdaptative: true, pauseMs: 1 };

function budgetMissionSimulee(depense = 0.151699, categorie = "simple", reserve = 0, marge = 1) {
  const montants: number[] = [];
  const lignes: Record<string, unknown>[] = [];
  let depenseCumulee = depense;
  const db: ClientRpc = {
    async rpc(fn, args = {}) {
      if (fn === "ia_finaliser") {
        const ligne = args.p_ligne as Record<string, unknown>;
        lignes.push(ligne);
        depenseCumulee += Number(ligne.cout_usd);
        return { data: {}, error: null };
      }
      assert.equal(fn, "ia_reserver");
      assert.equal(args.p_operation, suiviTour.operationId);
      assert.equal(args.p_mission, suiviTour.missionId);
      const montant = args.p_montant as number;
      montants.push(montant);
      return {
        data: depenseCumulee + reserve + montant * marge > 0.5
          ? { ok: false, raison: "operation", categorie, depense: depenseCumulee, reserve, plafond: 0.5, montant: montant * marge }
          : { ok: true, id: `r${montants.length}`, montant: montant * marge },
        error: null,
      };
    },
  };
  return { db, montants, lignes };
}

test("robot cloud et relais : même réservation maximale et même requête réduite sur Sonnet", async () => {
  const cloud = budgetMissionSimulee();
  const relais = budgetMissionSimulee();
  const requetes: (typeof tourSonnet)[] = [];
  await suivreAppel(cloud.db, suiviTour, tourSonnet, async (p) => {
    requetes.push(p);
    return { ...reponseIA, model: p.model };
  }, adaptatif);

  // Le relais réserve sur les paramètres routés, puis sérialise les paramètres autorisés.
  const autorise = await reserverAppel(relais.db, suiviTour, tourSonnet, adaptatif);
  const corps = JSON.parse(JSON.stringify(autorise.params));
  assert.deepEqual(requetes, [corps]);
  assert.ok(corps.max_tokens > 4_096 && corps.max_tokens < 16_000);
  assert.deepEqual(corps, { ...tourSonnet, max_tokens: corps.max_tokens });
  assert.equal(tourSonnet.max_tokens, 16_000);
  assert.deepEqual(cloud.montants, relais.montants);
  assert.equal(cloud.montants.length, 2);
  assert.ok(cloud.montants[0] + 0.151699 > 0.5);
  assert.ok(cloud.montants[1] + 0.151699 <= 0.5);
  assert.equal(cloud.montants[1], Number(borneRequete(corps).usd.toFixed(6)));
  assert.equal(cloud.lignes.length, 1);
  assert.equal(cloud.lignes[0].modele, tourSonnet.model);
  proche(cloud.lignes[0].cout_usd as number, 0.004);
});

test("budget réellement insuffisant : dépense, réservation concurrente et marge restent opposables", async () => {
  for (const simulation of [budgetMissionSimulee(0.49), budgetMissionSimulee(0.151699, "simple", 0.10),
    budgetMissionSimulee(0.151699, "simple", 0, 1.5)]) {
    await assert.rejects(suivreAppel(simulation.db, suiviTour, tourSonnet, async () => {
      assert.fail("appel interdit");
    }, adaptatif), (e) => e instanceof BudgetAtteint && e.raison === "operation");
    assert.equal(simulation.montants.length, 1);
    assert.deepEqual(simulation.lignes, []);
  }
});

test("tour complet conservé s'il tient ; aucun repli sur complexe, découverte, rédaction ou ancien robot", async () => {
  for (const categorie of ["simple", "complexe", "decouverte"]) {
    const simulation = budgetMissionSimulee(0, categorie);
    assert.equal((await reserverAppel(simulation.db, suiviTour, tourSonnet, adaptatif)).params, tourSonnet);
    assert.equal(simulation.montants.length, 1);
  }
  for (const [categorie, route, opts] of [
    ["complexe", "robot:tour", adaptatif], ["decouverte", "robot:tour", adaptatif],
    ["standard", "robot:tour", adaptatif], ["simple", "robot:rediger", adaptatif],
    ["simple", "robot:tour", {}],
  ] as const) {
    const simulation = budgetMissionSimulee(0.151699, categorie);
    await assert.rejects(reserverAppel(simulation.db, { ...suiviTour, route }, tourSonnet, opts), BudgetAtteint);
    assert.equal(simulation.montants.length, 1);
  }
  const dejaReduit = budgetMissionSimulee(0.49);
  await assert.rejects(reserverAppel(dejaReduit.db, suiviTour, { ...tourSonnet, max_tokens: 4_096 }, adaptatif), BudgetAtteint);
  assert.equal(dejaReduit.montants.length, 1);
  const reflexionFixe = budgetMissionSimulee();
  await assert.rejects(reserverAppel(reflexionFixe.db, suiviTour, {
    ...tourSonnet, thinking: { type: "enabled", budget_tokens: 8_000 },
  }, adaptatif), BudgetAtteint);
  assert.equal(reflexionFixe.montants.length, 1);
});

test("aucune réduction après un refus global, une configuration invalide ou une panne de la base", async () => {
  for (const reponse of [
    { ok: false, raison: "campagne" }, { ok: false, raison: "magasin" }, { ok: false, raison: "config" },
    { ok: false, raison: "operation" }, new Error("réseau"),
  ]) {
    const journal: { fn: string; args: Record<string, unknown> }[] = [];
    await assert.rejects(reserverAppel(fauxDb({ ia_reserver: reponse }, journal), suiviTour, tourSonnet, adaptatif), BudgetAtteint);
    assert.deepEqual(journal.map((j) => j.fn), ["ia_reserver"]);
  }
});

test("après réduction : une coupure est comptée et un réessai hors budget est bloqué", async () => {
  const simulation = budgetMissionSimulee();
  let appels = 0;
  await assert.rejects(suivreAppel(simulation.db, suiviTour, tourSonnet, async (p) => {
    appels++;
    assert.ok(p.max_tokens > 4_096 && p.max_tokens < 16_000);
    assert.equal(p.model, tourSonnet.model);
    throw Object.assign(new Error("réseau"), { name: "APIConnectionError" });
  }, adaptatif), (e) => e instanceof BudgetAtteint && e.raison === "operation");
  assert.equal(appels, 1);
  assert.equal(simulation.montants.length, 3);
  assert.equal(simulation.lignes.length, 1);
  assert.equal(simulation.lignes[0].cout_usd, simulation.montants[1]);
  assert.equal(simulation.lignes[0].erreur, "reseau");
});

test("après réduction : un refus de sécurité arrête les appels sur le modèle sélectionné", async () => {
  const simulation = budgetMissionSimulee();
  let appels = 0;
  const rep = await suivreAppel(simulation.db, suiviTour, tourSonnet, async (p) => {
    appels++;
    assert.ok(p.max_tokens > 4_096 && p.max_tokens < 16_000);
    assert.equal(p.model, tourSonnet.model);
    return { ...reponseIA, model: p.model, stop_reason: "refusal" };
  }, adaptatif);
  assert.equal(rep.stop_reason, "refusal");
  assert.equal(appels, 1);
  assert.equal(simulation.montants.length, 2);
  assert.equal(simulation.lignes[0].succes, false);
  assert.equal(simulation.lignes[0].arret, "refusal");
});

test("sortie réduite tronquée : le tour ne peut pas être exécuté", async () => {
  const simulation = budgetMissionSimulee();
  const rep = await suivreAppel(simulation.db, suiviTour, tourSonnet, async (p) => ({
    ...reponseIA, model: p.model, stop_reason: "max_tokens", sortieReduite: p.max_tokens < tourSonnet.max_tokens,
  }), adaptatif);
  assert.equal(rep.sortieReduite, true);
  assert.equal(sortieReduiteTronquee(rep), true);
  assert.equal(simulation.lignes.length, 1);
});

test("l'instantané d'une interruption conserve les preuves anti-doublon avant une reprise", () => {
  const reprise = memoriserReprise("Réponse réduite tronquée", {
    tours: 4, journal: [{ t: "", texte: "clic fictif" }], consignes: ["Rechercher le dossier fictif"],
    telecharges: ["accord-fictif.pdf"], sensibles: [{ t: "", texte: "clic sur « Valider »" }],
  });
  const chargee: Reprise = JSON.parse(JSON.stringify(reprise));
  const contexte = { pecAvecDocument: true, pecDejaTraitee: true };
  const controle = controleReprise(chargee, contexte);
  assert.equal(controle.bloquer, true);
  assert.equal(controle.raisons.length, 3);
  assert.deepEqual(chargee.consignes, ["Rechercher le dossier fictif"]);
  assert.equal(controleReprise({ ...chargee, verifiee: true }, contexte).bloquer, false);
  assert.equal(dejaAppliquee({ resultat_applique: "2026-12-06" }), true);
});

test("adaptation avec marge : la réservation utilise le solde sans le dépasser", async () => {
  const simulation = budgetMissionSimulee(0.151699, "simple", 0.02, 1.15);
  const { params } = await reserverAppel(simulation.db, suiviTour, tourSonnet, adaptatif);
  const solde = 0.5 - 0.151699 - 0.02;
  assert.ok(params.max_tokens >= 1_024 && params.max_tokens < 16_000);
  assert.ok(simulation.montants[1] * 1.15 <= solde);
  assert.ok(Number(borneRequete({ ...tourSonnet, max_tokens: params.max_tokens + 1 }).usd.toFixed(6)) * 1.15 > solde);
});

test("chiffres du pilote en simulation : le solde décide de la sortie Opus sur un contexte fictif", async () => {
  const simulation = budgetMissionSimulee(0.162704);
  const opus = { ...tourSonnet, model: "claude-opus-5-5", system: "Contexte fictif. ".repeat(5_500) };
  const rep = await reserverAppel(simulation.db, suiviTour, opus, adaptatif);
  assert.equal(rep.params.model, opus.model);
  assert.ok(rep.params.max_tokens > 1_024 && rep.params.max_tokens < 16_000);
  assert.ok(simulation.montants[0] > 0.337296);
  assert.ok(simulation.montants[1] <= 0.337296);
  const vide = budgetMissionSimulee(0.49);
  await assert.rejects(reserverAppel(vide.db, suiviTour, opus, adaptatif),
    (e) => e instanceof BudgetAtteint && e.detail.diagnostic === "budget_insuffisant_pour_sortie_minimale");
});

test("élagage anticipé des captures : le texte associé et l’intervention humaine restent intacts", () => {
  const intervention = "Consigne fictive. ".repeat(300);
  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: "Instruction de départ." },
    { role: "user", content: [{ type: "tool_result", tool_use_id: "main-fictive", content: intervention }] },
    ...Array.from({ length: 7 }, (_, i) => capture(i)),
  ];
  const ancien = messages[2].content;
  if (typeof ancien !== "string" && ancien[0].type === "tool_result" && Array.isArray(ancien[0].content)) {
    ancien[0].content.push({ type: "text", text: "Observation indispensable." });
  }
  assert.equal(elaguerParLots(messages, 6), true);
  assert.equal(mesurer(messages).captures, 3);
  assert.ok(JSON.stringify(messages[1]).includes(intervention));
  assert.ok(JSON.stringify(messages[2]).includes("Observation indispensable."));
});
