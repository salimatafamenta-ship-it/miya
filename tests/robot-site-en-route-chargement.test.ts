// Le site ouvert en route, côté base (lib/robot-site-en-route-chargement.ts), avec un faux client qui note chaque
// requête : la mission garde le site (autres_acces_ids), ce que Miya sait de lui arrive (procédures, règles mutuelles,
// guide MyEasy), et le site est « pas encore appris » action par action, comme le site l'aurait déclaré au départ.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ajouterSiteEnRoute, type EtatEnRoute } from "../lib/robot-site-en-route-chargement";
import { actionsDeLaMission, reglesNouvelles, siteAApprendreEnRoute } from "../lib/robot-site-en-route";
import { choisirVersion, type VersionAction } from "../lib/versions-action";
import { sitesNonAppris } from "../lib/sites-dossier";
import { GUIDE_MYEASY } from "../lib/guides/myeasy";

type Appel = { table: string; op: string; filtres: [string, unknown][]; colonnes?: string; valeur?: unknown };
type Reponse = { data: unknown; error: unknown };
function fauxClient(repondre: (a: Appel) => unknown) {
  const appels: Appel[] = [];
  const from = (table: string) => {
    const a: Appel = { table, op: "select", filtres: [] };
    const reponse = (): Reponse => { const r = repondre(a); return r === undefined ? { data: null, error: { message: "absente" } } : { data: r, error: null }; };
    const filtre = (k: string, v: unknown) => { a.filtres.push([k, v]); return q; };
    const q: Record<string, unknown> = {
      select: (c?: string) => { a.colonnes = c; return q; },
      update: (v: unknown) => { a.op = "update"; a.valeur = v; return q; },
      eq: filtre, in: filtre, is: filtre, or: filtre, order: () => q, limit: () => q,
      maybeSingle: () => { appels.push(a); const r = reponse(); return Promise.resolve({ ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }); },
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => { appels.push(a); return Promise.resolve(reponse()).then(ok, ko); },
    };
    return q;
  };
  return { db: { from }, appels };
}
const val = (a: Appel, k: string) => a.filtres.find(([c]) => c === k)?.[1];

const MAGASIN = "magasin-a";
// Le parcours « Vente prête à facturer » : « Demander la prise en charge » puis « Envoyer la facture à la mutuelle »
const PARCOURS = "parcours", PEC = "action-pec", FACT = "action-facture";
const versions: VersionAction[] = [
  { competence_id: PEC, methode_id: "v-pec-sp", magasin_id: null, plateforme: "SP Santé", fiche: "p:sp" },
  { competence_id: FACT, methode_id: "v-fact-sp", magasin_id: null, plateforme: "SP Santé", fiche: "p:sp" },
  { competence_id: FACT, methode_id: "v-fact-autre", magasin_id: "magasin-b", plateforme: "SP Santé", fiche: "p:sp" },
];
// La version « Envoyer la facture » de SP Santé existe, sans étapes ; celle de la prise en charge a les siennes
const taches = [
  { id: PEC, titre: "Demander la prise en charge", etapes: [{ texte: "Ouvrir le portail" }] },
  { id: FACT, titre: "Envoyer la facture à la mutuelle", etapes: [{ texte: "Déposer la facture" }] },
  { id: "v-pec-sp", titre: "Demander la prise en charge (SP Santé)", etapes: [{ texte: "Menu Tiers payant" }] },
  { id: "v-fact-sp", titre: "Envoyer la facture (SP Santé)", etapes: [] },
  { id: "v-fact-autre", titre: "Envoyer la facture (SP Santé, magasin b)", etapes: [{ texte: "x" }] },
];

function base(o: { versionsLisibles?: boolean; liens?: VersionAction[] } = {}) {
  return (a: Appel): unknown => {
    switch (a.table) {
      case "savoir_faire":
        if (val(a, "id") === PARCOURS) return [{ id: PARCOURS, titre: "Vente prête à facturer", etapes: [{ texte: "", brique: PEC }, { texte: "", brique: FACT }] }];
        if (val(a, "declencheur") === "etape") return taches;
        // Une procédure du magasin existe sur SP Santé, mais pour la prise en charge
        if (val(a, "acces_id") === "sp") return [{ id: "proc-pec", titre: "Demander la prise en charge sur SP Santé", procedure: "1. Menu Tiers payant" }];
        return [];
      case "methodes_competences": return o.versionsLisibles === false ? undefined : (o.liens ?? versions);
      case "plateformes_tp": return [{ nom: "SP Santé" }, { nom: "Almerys" }];
      case "mutuelles": return [{ nom: "MGEN" }];
      case "missions": return a.op === "update" ? [] : [{ autres_acces_ids: [] }];
      case "acces": return [{ plateforme_id: null, mutuelle_id: null }];
      case "lecons": return [];
      default: return [];
    }
  };
}

function etat(o: Partial<EtatEnRoute> = {}): EtatEnRoute {
  return {
    mission: { id: "mission-1", owner_id: MAGASIN, autres_acces_ids: [] }, principalId: "myeasy",
    sites: [{ id: "myeasy", nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" }],
    dejaRecu: { procedures: [], lecons: [], consignes: [], documents: [] }, documents: [], sitesAApprendre: [], donnees: { savoir_faire_id: PARCOURS },
    journal: [], reglesRecues: "", guideMyEasy: true, tacheId: PARCOURS, logiciels: ["MyEasy"], nomsDossier: [], regles: async () => "",
    ...o,
  };
}
const sp = { id: "sp", nom: "SP Santé", url: "https://www.spsante.fr/opticiens", type: "portail_mutuelle" };

test("site ouvert en route : une procédure d'une autre action ne suffit pas, site pas encore appris pour la facture, comme au départ", async () => {
  const { db, appels } = fauxClient(base());
  const e = etat();
  const texte = await ajouterSiteEnRoute(db, e, sp);
  // Pas encore appris pour « Envoyer la facture » : la proposition ira sur la page de cette action, version vide connue
  assert.equal(e.sitesAApprendre.length, 1);
  assert.deepEqual(e.sitesAApprendre[0], {
    plateforme: "SP Santé", noms: ["SP Santé"], action_id: FACT, action: "Envoyer la facture à la mutuelle", version_id: "v-fact-sp", fiche: "p:sp",
  });
  assert.deepEqual(e.donnees.sites_a_apprendre, e.sitesAApprendre);
  assert.match(texte, /Procédures apprises sur ce site/);
  assert.match(texte, /aucune étape apprise : suivez sa fiche/);
  assert.doesNotMatch(texte, /demander_confirmation|Je valide/);
  // La mission garde le site et la liste des sites à apprendre
  const maj = appels.find((a) => a.table === "missions" && a.op === "update");
  assert.deepEqual((maj?.valeur as { autres_acces_ids: string[] }).autres_acces_ids, ["sp"]);
  assert.ok((maj?.valeur as { donnees?: unknown }).donnees);
  assert.equal(val(maj!, "owner_id"), MAGASIN);
  assert.deepEqual(e.mission.autres_acces_ids, ["sp"]);
  assert.equal(e.journal.at(-1)?.texte, "Site ajouté à la mission : SP Santé");
  // Même décision que le site au départ (sitesNonAppris), pour le même dossier
  const avecEtapes = (id: string) => (taches.find((t) => t.id === id)?.etapes.length ?? 0) > 0;
  const auDepart = sitesNonAppris({
    actions: [PEC, FACT].map((id) => ({ id, titre: taches.find((t) => t.id === id)!.titre, choix: choisirVersion(versions, id, MAGASIN, { plateformes: ["SP Santé"], acces: ["MyEasy", "SP Santé"], logiciels: ["MyEasy"], siteAction: null }, avecEtapes) })),
    versions, magasin: MAGASIN, logiciels: ["MyEasy"], plateformes: ["SP Santé"],
  });
  assert.deepEqual(auDepart.map((s) => [s.action_id, s.version_id]), [[FACT, "v-fact-sp"]]);
});

test("site ouvert en route : toutes les versions des actions de la mission ont leurs étapes → pas de consigne de site à apprendre", async () => {
  const appris = versions.map((v) => (v.methode_id === "v-fact-sp" ? { ...v, methode_id: "v-pec-sp" } : v));
  const { db } = fauxClient(base({ liens: appris }));
  const e = etat();
  const texte = await ajouterSiteEnRoute(db, e, sp);
  assert.equal(e.sitesAApprendre.length, 0);
  assert.doesNotMatch(texte, /aucune étape apprise/);
});

test("site ouvert en route : versions illisibles → jugement par les procédures (aucune : à apprendre, avec l'action de la mission si connue)", async () => {
  const { db } = fauxClient(base({ versionsLisibles: false }));
  const e = etat();
  await ajouterSiteEnRoute(db, e, sp);
  assert.equal(e.sitesAApprendre.length, 0, "une procédure existe sur ce site");
  assert.deepEqual(siteAApprendreEnRoute({ cible: sp, connus: [], procedures: 0, actionMission: { id: FACT, titre: "Envoyer la facture" } }),
    { plateforme: "SP Santé", noms: ["SP Santé"], action_id: FACT, action: "Envoyer la facture" });
});

test("site ouvert en route : un accès rangé en « autre » qui porte le nom d'une plateforme du catalogue est jugé comme une plateforme", async () => {
  const { db } = fauxClient(base());
  const e = etat();
  await ajouterSiteEnRoute(db, e, { id: "alm", nom: "Almerys", url: "https://www.almerys.com", type: "autre" });
  assert.equal(e.sitesAApprendre[0]?.plateforme, "Almerys");
  // Un « autre » sans nom de plateforme (ex. un site de commande) n'est pas concerné
  assert.equal(siteAApprendreEnRoute({ cible: { nom: "Boutique", type: "autre" }, connus: [], procedures: 0, plateformesConnues: ["Almerys"] }), null);
});

test("site ouvert en route : les règles mutuelles qui le concernent et le guide MyEasy arrivent, une seule fois", async () => {
  const regle = "- [Pièces] Devis signé (Almerys) : toujours joindre le devis signé";
  const commune = "- [Général] Vérifier les droits (toutes les mutuelles) : avant toute demande";
  const appelsRegles: string[][] = [];
  const e = etat({
    reglesRecues: `Règles mutuelles et tiers payant à respecter (la version du magasin prime) :\n${commune}`, guideMyEasy: false,
    sites: [{ id: "portail", nom: "Portail", type: "portail_mutuelle" }], principalId: "portail",
    regles: async (ids) => { appelsRegles.push(ids); return `Règles mutuelles et tiers payant à respecter (la version du magasin prime) :\n${commune}\n${regle}`; },
  });
  const { db } = fauxClient(base());
  const texte = await ajouterSiteEnRoute(db, e, { id: "myeasy", nom: "MyEasy", url: "https://login.myeasyoptic.com", type: "logiciel" });
  assert.deepEqual(appelsRegles[0], ["portail", "myeasy"]);
  assert.ok(texte.includes(regle));
  assert.ok(!texte.includes(commune), "déjà donnée au départ");
  assert.ok(texte.includes(GUIDE_MYEASY));
  const encore = await ajouterSiteEnRoute(db, e, { id: "myeasy2", nom: "MyEasy magasin", url: "https://login.myeasyoptic.com", type: "logiciel" });
  assert.ok(!encore.includes(regle) && !encore.includes(GUIDE_MYEASY));
  assert.equal(reglesNouvelles("a\n- x", "b\n- x"), "");
});

test("actions de la mission : la tâche quand c'est une action, puis les actions de ses étapes, sans boucle", () => {
  const actions = new Map([
    ["a", { id: "a", titre: "A", etapes: [{ brique: "b" }] }], ["b", { id: "b", titre: "B", etapes: [{ brique: "a" }] }],
  ]);
  assert.deepEqual(actionsDeLaMission("p", { id: "p", etapes: [{ brique: "b" }, { brique: "inconnue" }] }, actions).map((x) => x.id), ["b", "a"]);
  assert.deepEqual(actionsDeLaMission("a", null, actions).map((x) => x.id), ["a", "b"]);
  assert.deepEqual(actionsDeLaMission(null, null, actions), []);
});
