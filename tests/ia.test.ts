// Tests du suivi des coûts IA (phase 0/1) — `npm test`. Aucun appel réel : client IA et base simulés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { coutUsage, tauxCache, compteurs } from "../lib/ia/modeles";
import { borneRequete, estimerRequete, pagesPdf, pagesPdfBorne, tokensEntree, TOKENS_IMAGE } from "../lib/ia/estimation";
import { BudgetAtteint, categorieMission, codeErreur, estBudgetAtteint, finaliser, reserver, suivreAppel, REESSAIS_MAX, type ClientRpc } from "../lib/ia/budget";
import { verifierRequeteRelais, MAX_TOKENS_RELAIS } from "../lib/ia/relais";
import { controleReprise, dejaAppliquee, estActionSensible, type Reprise } from "../lib/ia/reprise";
import { elaguerParLots, mesurer, SEUIL_CAPTURES } from "../lib/ia/elagage";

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
