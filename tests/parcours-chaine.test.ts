import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { etapesRetenues, resumeEtapes, type ActionCatalogue, type LienVersion } from "../lib/departs-createur";
import {
  chaineParcours, etatEcriture, etatEssai, etatVersion, phraseCompte, phraseCompteCourte, phraseCompteOnglet, resumeVersions, SANS_MAGASIN, texteRobotCommun,
} from "../lib/parcours-chaine";
import type { Etape } from "../lib/taches-miya";

// lib/savoirs.ts (ce que la mission envoie au robot) est réservé au serveur : le marqueur « server-only » est
// remplacé par sa version vide, comme dans un composant serveur, pour le lire tel quel ici.
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

// ------------------------------------------------------------------ Copie fictive de « Vente · Lunettes ou lentilles avec PEC »
// 6 actions reliées au parcours, 9 appelées à l'intérieur d'autres actions, dont « Demander la prise en charge » (15)
// et « Suivre la demande et récupérer l'accord » (16), appelées par le tiers payant, lui-même appelé par
// « Composer l'équipement ». Les deux ont des versions par plateforme.

type Ligne = { id: string; titre: string; declencheur: string; etapes: Etape[]; procedure: string; site: string | null; regles: unknown; commun_valide_le: string | null };
const action = (id: string, titre: string, etapes: Etape[], o: Partial<Ligne> = {}): Ligne =>
  ({ id, titre, declencheur: "etape", etapes, procedure: "", site: null, regles: null, commun_valide_le: null, ...o });
const appel = (id: string, texte = ""): Etape => ({ texte, brique: id });
const PLATEFORMES = ["Almerys", "Viamedis", "Santéclair", "Itelis", "Kalivia", "Carte Blanche", "Sévéane", "Seveane Pro", "iSanté"];

const lignes: Ligne[] = [
  action("visite", "Créer la visite", [appel("chercher", "Chercher le client"), { texte: "Ouvrir une visite" }, appel("fiche")]),
  action("chercher", "Chercher le client", [{ texte: "Taper le nom" }, { texte: "Cliquer sur Rechercher" }], { site: "MyEasy" }),
  action("fiche", "Créer la fiche client", []),
  action("composer", "Composer l’équipement", [
    appel("ordonnance"), appel("monture"),
    { texte: "", brique: "tiers", mode: "si", condition: "lunettes" },
  ], { regles: { jamais: ["Valider sans le devis signé"] }, commun_valide_le: "2026-12-01" }),
  action("ordonnance", "Saisir l’ordonnance", [{ texte: "Recopier la prescription" }]),
  action("monture", "Choisir la monture et les verres", [{ texte: "Ajouter la monture" }]),
  action("tiers", "Gérer le tiers payant", [{ texte: "Lire la carte mutuelle" }, appel("15"), appel("16")]),
  action("15", "Demander la prise en charge", [{ texte: "Remplir la demande" }, { texte: "Envoyer la demande" }]),
  action("16", "Suivre la demande et récupérer l’accord", []),
  action("devis", "Établir le devis", [appel("rac")]),
  action("rac", "Vérifier le reste à charge", [{ texte: "Comparer avec la grille" }]),
  action("signer", "Faire signer le devis", [{ texte: "Imprimer le devis" }]),
  action("vente", "Transformer le devis en vente", [{ texte: "Cliquer sur Transformer" }]),
  action("commander", "Commander les verres", [appel("noter")]),
  action("noter", "Noter la commande", []),
  // Versions par plateforme : rangées comme des actions, reliées par methodes_competences
  ...PLATEFORMES.map((p, i) => action(`15-${i}`, "Demander la prise en charge", i < 3 ? [{ texte: `Ouvrir ${p}` }] : [], { site: p })),
  action("16-0", "Suivre la demande et récupérer l’accord", [{ texte: "Ouvrir Almerys" }], { site: "Almerys" }),
];
const parcoursPec: Ligne = {
  id: "pec", titre: "Vente · Lunettes ou lentilles avec PEC", declencheur: "pec", procedure: "", site: null,
  regles: { jamais: ["Envoyer sans accord de l’opticien"] }, commun_valide_le: "2026-12-02",
  etapes: [
    appel("visite", "Créer la visite"), { texte: "Complément métier validé : règles" }, appel("composer", "Composer l’équipement"),
    appel("devis", "Établir le devis"), appel("signer"), { texte: "" }, { texte: "Après accord", mode: "attente" },
    appel("vente"), appel("commander"),
  ],
};
const liens: LienVersion[] = [
  ...PLATEFORMES.map((p, i) => ({ competence_id: "15", methode_id: `15-${i}`, magasin_id: i === 8 ? "magasin-x" : null, plateforme: p, fiche: `p:${i}` })),
  { competence_id: "16", methode_id: "16-0", magasin_id: null, plateforme: "Almerys", fiche: "p:0" },
];
const essayees = new Set(["chercher", "15-0"]);

/** Comme l'écran : le catalogue des actions (versions comprises), avec leurs règles validées. */
async function catalogueDe(lues: readonly Ligne[]) {
  const { lignesRegles } = await import("../lib/versions-action");
  return new Map<string, ActionCatalogue>(lues.map((l) => [l.id, {
    id: l.id, titre: l.titre, site: l.site, etapes: l.etapes, essayee: essayees.has(l.id), regles: l.commun_valide_le ? lignesRegles(l.regles) : [],
  }]));
}

/** Une base fictive en lecture seule : toute écriture fait échouer le test. */
function baseFictive(lues: readonly Ligne[], parcours: Ligne = parcoursPec) {
  const ecritures: string[] = [];
  const tables: Record<string, Record<string, unknown>[]> = { savoir_faire: [...lues, parcours], methodes_competences: liens };
  const db = {
    from(table: string) {
      const refuser = (op: string) => () => { ecritures.push(`${op} ${table}`); throw new Error(`écriture interdite : ${op} ${table}`); };
      let lignesTable = tables[table] ?? [];
      const requete = {
        select: () => requete,
        eq: (col: string, val: unknown) => { lignesTable = lignesTable.filter((l) => l[col] === val); return requete; },
        maybeSingle: async () => ({ data: lignesTable[0] ?? null, error: null }),
        then: (ok: (r: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: lignesTable, error: null }).then(ok),
        insert: refuser("insert"), update: refuser("update"), upsert: refuser("upsert"), delete: refuser("delete"),
      };
      return requete;
    },
  };
  return { db: db as unknown as SupabaseClient, ecritures };
}

/** Les actions de la procédure envoyée : « 3.3.2. ▶ Demander la prise en charge : » → [rang, titre]. */
const actionsDuTexte = (texte: string) => [...texte.matchAll(/^\s*(\d+(?:\.\d+)*)\. (?:.*?)▶ (.+?) :/gm)].map((m) => [m[1], m[2]]);

test("même liste que le robot : l’écran liste exactement les actions de la procédure envoyée, dans le même ordre", async () => {
  const { procedureComplete } = await import("../lib/savoirs");
  const { db, ecritures } = baseFictive(lignes);
  const envoyee = await procedureComplete(db, "pec");
  assert.ok(envoyee);
  const catalogue = await catalogueDe(lignes);
  const chaine = chaineParcours({ id: "pec", etapes: parcoursPec.etapes }, catalogue, liens);
  const duRobot = actionsDuTexte(envoyee.procedure);
  assert.deepEqual(chaine.maillons.map((m) => [m.rang, m.titre]), duRobot);
  // 6 reliées, 9 appelées, 15 en tout, dont la demande (15) et le suivi (16), sous le tiers payant
  assert.equal(duRobot.length, 15);
  assert.deepEqual(chaine.compte, { reliees: 6, appelees: 9, enTout: 15, distinctes: 15, arrets: 0, aFormer: 2 });
  assert.equal(phraseCompte(chaine.compte), "6 reliées au parcours · 9 appelées par une autre action · 15 en tout");
  assert.equal(phraseCompteCourte(chaine.compte), "15 en tout, dont 6 reliées");
  assert.equal(phraseCompteOnglet(chaine.compte), "15 en tout");
  const demande = chaine.maillons.find((m) => m.id === "15")!;
  const suivi = chaine.maillons.find((m) => m.id === "16")!;
  assert.deepEqual([demande.rang, demande.niveau, demande.appeleePar?.titre], ["3.3.2", 2, "Gérer le tiers payant"]);
  assert.deepEqual([suivi.rang, suivi.niveau, suivi.appeleePar?.titre], ["3.3.3", 2, "Gérer le tiers payant"]);
  // Les gestes écrits et le bloc de règles comptent dans la numérotation, comme pour le robot ; l'étape vide non.
  assert.deepEqual(chaine.maillons.filter((m) => m.niveau === 0).map((m) => [m.rang, m.titre, m.etape]), [
    ["1", "Créer la visite", 0], ["3", "Composer l’équipement", 2], ["4", "Établir le devis", 3], ["5", "Faire signer le devis", 4],
    ["7", "Transformer le devis en vente", 7], ["8", "Commander les verres", 8]]);
  // Chaque action appelée garde l'étape reliée d'où elle part
  assert.equal(demande.etape, 2);
  // Le texte montré (« Voir le texte que le robot reçoit ») est la procédure envoyée, mot pour mot, règles comprises
  const { lignesRegles } = await import("../lib/versions-action");
  assert.equal(texteRobotCommun({ id: "pec", etapes: parcoursPec.etapes, procedure: parcoursPec.procedure, regles: lignesRegles(parcoursPec.regles) }, catalogue, liens), envoyee.procedure);
  assert.match(envoyee.procedure, /Règles de cette action :\n {3}- Jamais : Valider sans le devis signé/);
  assert.match(envoyee.procedure, /\nRègles de cette action :\n- Jamais : Envoyer sans accord de l’opticien$/);
  // Regarder n'écrit rien
  assert.deepEqual(ecritures, []);
});

test("même liste que le robot : « Points de départ » compte pareil (même calcul)", async () => {
  const catalogue = await catalogueDe(lignes);
  const r = resumeEtapes(etapesRetenues({ id: "pec", etapes: parcoursPec.etapes }, catalogue, liens, SANS_MAGASIN).etapes);
  const c = chaineParcours({ id: "pec", etapes: parcoursPec.etapes }, catalogue, liens).compte;
  assert.deepEqual([r.directes, r.imbriquees, r.actions], [c.reliees, c.appelees, c.enTout]);
});

test("état de chaque action : écrite ou à former, essayée ou non, versions par plateforme", async () => {
  const catalogue = await catalogueDe(lignes);
  const { maillons } = chaineParcours({ id: "pec", etapes: parcoursPec.etapes }, catalogue, liens);
  const demande = maillons.find((m) => m.id === "15")!;
  assert.equal(resumeVersions(demande.versions), `9 versions : ${PLATEFORMES.join(", ")}`);
  assert.deepEqual(etatEcriture(demande), { texte: "écrite", ok: true });
  assert.deepEqual(etatEssai(demande), { texte: "essayée dans 1 version", ok: true });
  assert.equal(etatVersion(demande.versions[0]), "écrite, essayée");
  assert.equal(etatVersion(demande.versions[4]), "sans étapes · à former, jamais essayée");
  assert.match(etatVersion(demande.versions[8]), /pour un seul magasin$/);
  // Le suivi n'a pas d'étapes communes, mais une version écrite : il n'est pas « à former »
  const suivi = maillons.find((m) => m.id === "16")!;
  assert.deepEqual(etatEcriture(suivi), { texte: "sans étapes communes · écrite dans 1 version", ok: true });
  assert.deepEqual(etatEssai(suivi), { texte: "jamais essayée", ok: false });
  const fiche = maillons.find((m) => m.id === "fiche")!;
  assert.deepEqual([etatEcriture(fiche).texte, resumeVersions(fiche.versions)], ["sans étapes · à former", ""]);
  assert.deepEqual(etatEssai(maillons.find((m) => m.id === "chercher")!), { texte: "essayée", ok: true });
  // La condition de l'étape suit l'action appelée (« seulement si lunettes »)
  assert.equal(maillons.find((m) => m.id === "tiers")!.mode, "si");
});

test("boucle, action disparue et trop de niveaux : affichées, et le robot ne les déplie pas non plus", async () => {
  const { procedureComplete } = await import("../lib/savoirs");
  const profond = Array.from({ length: 8 }, (_, i) => action(`n${i}`, `Niveau ${i}`, i < 7 ? [appel(`n${i + 1}`)] : [{ texte: "fin" }]));
  const autres = [
    ...lignes.filter((l) => l.id !== "noter"),
    action("noter", "Noter la commande", [appel("commander")]), // « Commander les verres » s'appelle lui-même par « Noter la commande »
    ...profond,
  ];
  const etapes: Etape[] = [...parcoursPec.etapes, appel("disparue", "Ancienne action"), appel("n0")];
  const { db } = baseFictive(autres, { ...parcoursPec, etapes });
  const envoyee = await procedureComplete(db, "pec");
  const catalogue = await catalogueDe(autres);
  const chaine = chaineParcours({ id: "pec", etapes }, catalogue, liens);
  // Les actions dépliées sont les mêmes, dans le même ordre ; les arrêts aussi, à la même place
  assert.deepEqual(chaine.maillons.filter((m) => !m.arret).map((m) => [m.rang, m.titre]), actionsDuTexte(envoyee!.procedure));
  const boucle = chaine.maillons.find((m) => m.arret && m.id === "commander")!;
  assert.equal(boucle.arret, "Cette action s’appelle elle-même : elle n’est pas reprise ici, ni pour le robot.");
  assert.match(envoyee!.procedure, new RegExp(`^\\s*${boucle.rang.replace(/\./g, "\\.")}\\. .*\\(boucle de mini-tâches\\)$`, "m"));
  const disparue = chaine.maillons.find((m) => m.id === null)!;
  assert.match(disparue.arret!, /introuvable/);
  assert.match(envoyee!.procedure, new RegExp(`^${disparue.rang}\\. Ancienne action \\(mini-tâche introuvable\\)$`, "m"));
  const tropLoin = chaine.maillons.find((m) => m.arret && /Trop de niveaux/.test(m.arret))!;
  assert.match(envoyee!.procedure, new RegExp(`^\\s*${tropLoin.rang.replace(/\./g, "\\.")}\\. .*\\(trop de niveaux de mini-tâches\\)$`, "m"));
  assert.equal(chaine.compte.arrets, 3);
});

test("onglet du temps 2 : un parcours fait seulement d’étapes écrites n’affiche pas « 0 en tout »", async () => {
  const catalogue = await catalogueDe(lignes);
  const c = chaineParcours({ id: "releve", etapes: [{ texte: "Relever les paiements reçus" }] }, catalogue, liens).compte;
  assert.deepEqual([c.reliees, c.appelees, c.enTout], [0, 0, 0]);
  // Rien : l'onglet garde alors son ancien texte (« 0 action dans l’ordre »)
  assert.equal(phraseCompteOnglet(c), null);
});
