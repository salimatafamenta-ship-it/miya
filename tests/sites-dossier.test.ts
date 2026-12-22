import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PARCOURS } from "../lib/departs";
import { operationsDuSavoir } from "../lib/garde-mission";
import { OPERATIONS } from "../lib/inscription";
import { accesDesSitesDuDossier, emporteSitesDuDossier, messageAccesDossierManquant, versionDeSite } from "../lib/sites-dossier";
import type { AccesConnu } from "../lib/versions-action";

// Le magasin du 22/12 : MyEasy, la messagerie, SP Santé (vrai compte) et un favori SP Santé importé en double
const acces: AccesConnu[] = [
  { id: "myeasy", nom: "MyEasy", type: "logiciel", url: "https://login.myeasyoptic.com" },
  { id: "gmail", nom: "Gmail", type: "email", url: "https://mail.google.com" },
  { id: "sp-favori", nom: "SP Santé", type: "plateforme", url: "https://www.spsante.fr", compte: false },
  { id: "sp", nom: "SP Santé", type: "plateforme", url: "https://www.spsante.fr/opticiens", compte: true },
  { id: "almerys", nom: "Almerys", type: "plateforme", url: "https://www.almerys.com", indisponible: true },
];

test("sites du dossier : l'accès SP Santé du magasin rejoint la mission, jamais le logiciel ni la messagerie", () => {
  const r = accesDesSitesDuDossier(acces, { plateformes: ["SP Santé"], mutuelles: ["Sogarep"] });
  assert.deepEqual(r.ids, ["sp"]);
  // La mutuelle passe par la plateforme : son accès absent n'est pas réclamé
  assert.deepEqual(r.manquants, []);
  // Déjà pris par la mission : pas en double
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: ["SP Santé"], mutuelles: [] }, ["sp"]).ids, []);
});

test("sites du dossier : un accès absent est signalé, un accès « Je ne l'utilise pas » n'est ni pris ni réclamé", () => {
  const sans = accesDesSitesDuDossier(acces.filter((a) => !a.id.startsWith("sp")), { plateformes: ["SP Santé"], mutuelles: [] });
  assert.deepEqual(sans, { ids: [], manquants: ["SP Santé"] });
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: ["Almerys"], mutuelles: [] }), { ids: [], manquants: [] });
  // Mutuelle sans plateforme nommée : réclamée seulement si le magasin a répondu qu'elle passe par son site, en direct
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: [], mutuelles: ["Mutuelle Exemple"] }).manquants, []);
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: [], mutuelles: ["Mutuelle Exemple"] }, [],
    { "plateforme-mutuelle-exemple.passage": "Par son site, en direct" }).manquants, ["Mutuelle Exemple"]);
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: [], mutuelles: ["Mutuelle Exemple"] }, [],
    { "plateforme-mutuelle-exemple.passage": "Par une plateforme" }).manquants, []);
  // Rien de nommé (« à confirmer ») : rien
  assert.deepEqual(accesDesSitesDuDossier(acces, { plateformes: ["À confirmer"], mutuelles: [] }), { ids: [], manquants: [] });
  assert.equal(messageAccesDossierManquant("SP Santé"), "Ajoutez l'accès SP Santé dans « Sites & accès » : sans lui, Miya ne peut pas aller sur SP Santé pour ce dossier.");
});

test("quand la mission emporte les sites du dossier : prise en charge, facturation, paiements, refus, contrôle, versions par site", () => {
  const pour = (id: string) => emporteSitesDuDossier({ savoirId: id, operations: operationsDuSavoir({ id }) });
  assert.equal(pour(PARCOURS.facturer), true);
  assert.equal(pour(PARCOURS.vente_pec), true);
  assert.equal(pour(PARCOURS.suivi_paiements), true);
  assert.equal(pour(PARCOURS.controle), true);
  assert.equal(pour(PARCOURS.suivi_pec), true);
  assert.equal(pour(PARCOURS.derogation), true);
  // Commander les verres, un devis : non, sauf si leur chaîne a une action avec des versions par plateforme ou mutuelle
  assert.equal(pour(PARCOURS.commander), false);
  assert.equal(pour(PARCOURS.devis), false);
  assert.equal(emporteSitesDuDossier({ savoirId: PARCOURS.devis, operations: operationsDuSavoir({ id: PARCOURS.devis }), versionsParSite: true }), true);
  // Demande libre : toutes les opérations
  assert.equal(emporteSitesDuDossier({ savoirId: null, operations: { principale: null, autres: OPERATIONS.map((o) => o.id) } }), true);
});

test("version de site : fiche plateforme ou mutuelle ; sans fiche, tout sauf un logiciel du magasin", () => {
  assert.equal(versionDeSite({ fiche: "p:12", plateforme: "SP Santé" }), true);
  assert.equal(versionDeSite({ fiche: "m:3", plateforme: "Sogarep" }), true);
  assert.equal(versionDeSite({ fiche: "f:1", plateforme: "MyEasy" }), false);
  assert.equal(versionDeSite({ fiche: null, plateforme: "MyEasy" }, ["MyEasy"]), false);
  assert.equal(versionDeSite({ plateforme: "SP Santé" }, ["MyEasy"]), true);
});

// lib/savoirs.ts est réservé au serveur : le marqueur « server-only » est remplacé par sa version vide (comme
// tests/parcours-chaine.test.ts) pour le lire ici.
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

/** Base fictive en lecture seule pour procedureComplete. */
function base(tables: Record<string, Record<string, unknown>[]>) {
  return {
    from(table: string) {
      let lignes = tables[table] ?? [];
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => { lignes = lignes.filter((l) => l[col] === val); return q; },
        maybeSingle: async () => ({ data: lignes[0] ?? null, error: null }),
        then: (ok: (r: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: lignes, error: null }).then(ok),
      };
      return q;
    },
  } as unknown as SupabaseClient;
}

test("procedureComplete : « Envoyer la facture à la mutuelle » a une version SP Santé vide, la mission sait qu'il lui faut les sites du dossier", async () => {
  const { procedureComplete } = await import("../lib/savoirs");
  const db = base({
    savoir_faire: [
      { id: "parcours", declencheur: "facturer", etapes: [{ texte: "", brique: "a28" }], procedure: "", regles: null, commun_valide_le: null },
      { id: "a28", titre: "Envoyer la facture à la mutuelle", declencheur: "etape", etapes: [{ texte: "Envoyer la facture" }], procedure: "", site: null, regles: null, commun_valide_le: null },
      { id: "v-sp", titre: "Envoyer la facture · SP Santé", declencheur: "etape", etapes: [], procedure: "", site: "SP Santé", regles: null, commun_valide_le: null },
    ],
    methodes_competences: [{ competence_id: "a28", methode_id: "v-sp", magasin_id: null, plateforme: "SP Santé", fiche: "p:7" }],
  });
  const c = await procedureComplete(db, "parcours", { magasin: "m1", plateformes: ["SP Santé"], mutuelles: ["Sogarep"], acces: ["MyEasy", "SP Santé"], logiciels: ["MyEasy"] });
  assert.equal(c?.versionsParSite, true);
  // La version vide n'est toujours pas suivie (le robot garde l'action telle qu'elle est écrite)
  assert.deepEqual(c?.versions, []);
  assert.match(c?.methodes.join("\n") ?? "", /SP Santé n'est pas suivie/);
  // Sans choix de dossier : rien ne change
  assert.equal((await procedureComplete(db, "parcours"))?.versionsParSite, false);
});

test("conversation : la plateforme et la mutuelle du dossier, avec ou sans accès enregistré", async () => {
  const { ligneSitesDuDossier } = await import("../lib/sites-dossier");
  const texte = ligneSitesDuDossier({ plateformes: ["SP Santé"], mutuelles: ["Sogarep"] }, acces);
  assert.match(texte, /^Sites de ce dossier :\n- SP Santé \(plateforme\) : accès enregistré/);
  assert.match(texte, /- Sogarep \(mutuelle\) : aucun accès enregistré/);
  assert.equal(ligneSitesDuDossier({ plateformes: [], mutuelles: [] }, acces), "Sites de ce dossier : aucune plateforme ni mutuelle nommée.");
});
