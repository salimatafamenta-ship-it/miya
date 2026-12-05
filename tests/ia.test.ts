// Tests du suivi des coûts IA (phase 0/1) — `npm test`. Aucun appel réel : client IA et base simulés.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { coutUsage, tauxCache, compteurs } from "../lib/ia/modeles";
import { estimerRequete, pagesPdf, tokensEntree, TOKENS_IMAGE } from "../lib/ia/estimation";
import { BudgetAtteint, categorieMission, codeErreur, estBudgetAtteint, suivreAppel, type ClientRpc } from "../lib/ia/budget";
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
  await assert.rejects(suivreAppel(fauxDb({ ia_reserver: new Error("timeout") }), { route: "x" }, params, appel),
    (e) => estBudgetAtteint(e) && (e as BudgetAtteint).raison === "indisponible");
  assert.equal(appels, 0);
});

test("budget : suivi non installé → l'appel passe comme avant", async () => {
  const absent = Object.assign(new Error("Could not find the function public.ia_reserver"), { code: "PGRST202" });
  const r = await suivreAppel(fauxDb({ ia_reserver: absent, ia_finaliser: absent }), { route: "x" }, { model: "claude-opus-5-5" }, async () => reponseIA);
  assert.equal(r, reponseIA);
});

test("budget : une erreur de l'API est comptée comme échec à coût nul, une coupure à l'estimation", async () => {
  const journal: { fn: string; args: Record<string, unknown> }[] = [];
  const db = fauxDb({ ia_reserver: { ok: true, id: "r" }, ia_finaliser: {} }, journal);
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5" }, async () => { throw Object.assign(new Error("surcharge"), { status: 529 }); }));
  const l1 = journal[1].args.p_ligne as Record<string, unknown>;
  assert.equal(l1.cout_usd, 0); assert.equal(l1.succes, false); assert.equal(l1.erreur, "http_529");
  await assert.rejects(suivreAppel(db, { route: "x" }, { model: "claude-opus-5-5" }, async () => { throw Object.assign(new Error("coupé"), { name: "APIConnectionError" }); }));
  const l2 = journal[3].args.p_ligne as Record<string, unknown>;
  assert.ok((l2.cout_usd as number) > 0); assert.equal(l2.erreur, "reseau");
  assert.equal(codeErreur("message avec des espaces et é"), "message_avec_des_espaces_et__");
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
