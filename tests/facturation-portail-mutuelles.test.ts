// Mutuelle qui a son propre portail et où l'opticien facture lui-même (23/12 : Ociane Matmut n'accepte pas les robots),
// comme Mercer Pro Santé pour les plateformes. Tests GRATUITS : aucun appel à l'IA, aucun site, aucune base.
import test from "node:test";
import assert from "node:assert/strict";
import Module from "node:module";
import path from "node:path";
import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  CHOIX_FACTURATION_PORTAIL, consigneFacturationPortail, deNom, estBoutonFacturationPortail, factureParOpticien, journalRefusFacturationPortail,
  memePlateforme, messageRefusFacturationPortail, plateformeProposee, regleFacturationPortail, surSiteDeLaPlateforme, valeursPortail,
  type CarteFacturationPortail,
} from "../lib/facturation-portail";
import { cartesSansMutuelles, chargerFacturationPortail } from "../lib/cartes-plateformes";
import { nomsDuDossier } from "../lib/contexte-dossier";
import { libelleAFacturerSur, ligneFactureLogiciel } from "../lib/facture-logiciel";
import { detailsAvecPortail } from "../lib/facture-emission";
import { adressePlateforme, groupesAFacturer, pdfAFacturer } from "../lib/liste-facturer-plateformes";
import { PARCOURS } from "../lib/departs";

const MERCER = "c15f083f-e90b-4656-9105-000a731d8d09";
const OCIANE = "6930eaed-e76e-47ce-970b-f1c0705d4f77";
const [MIYA, OPTICIEN] = CHOIX_FACTURATION_PORTAIL;
const cartes: CarteFacturationPortail[] = [
  { plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN } },
  { plateforme_id: "p-almerys", nom: "Almerys", reponses: { facturation_portail: MIYA } },
  { mutuelle_id: OCIANE, nom: "Ociane Matmut", reponses: { signature_facture: "Non", facturation_portail: OPTICIEN } },
  { mutuelle_id: "m-mgen", nom: "MGEN", reponses: { facturation_portail: MIYA } },
  { mutuelle_id: "m-matmut", nom: "Matmut", reponses: { donnees_facture: "N° d'adhérent" } },
];
// Règle venue de la carte d'une mutuelle : son portail n'accepte pas les robots (« sans_portail »)
const REGLE_OCIANE = { par: "opticien" as const, plateforme: "Ociane Matmut", noms: ["Ociane Matmut", "OCIANE"], sans_portail: true as const };

test("noms : « OCIANE », « Ociane Matmut » et « OCIANE MATMUT » désignent la même mutuelle, pas « Matmut »", () => {
  for (const [a, b] of [["OCIANE", "Ociane Matmut"], ["Ociane Matmut", "OCIANE MATMUT"], ["ociane", "OCIANE MATMUT"], ["Ociane Matmut", "Ociane-Matmut"]]) {
    assert.equal(memePlateforme(a, b), true, `${a} / ${b}`);
    assert.equal(memePlateforme(b, a), true, `${b} / ${a}`);
  }
  assert.equal(memePlateforme("Matmut", "Ociane Matmut"), false);
  assert.equal(memePlateforme("Ociane Matmut", "MGEN"), false);
  for (const nom of ["OCIANE", "Ociane Matmut", "OCIANE MATMUT"]) assert.equal(factureParOpticien(nom, cartes), true, nom);
  // Par l'identifiant de la mutuelle aussi ; une autre mutuelle (réglée « Miya » ou sans réglage) : non
  assert.equal(factureParOpticien({ id: OCIANE }, cartes), true);
  for (const nom of ["MGEN", "Matmut", "Harmonie Mutuelle"]) assert.equal(factureParOpticien(nom, cartes), false, nom);
});

test("Ociane réglée « opticien » : la règle vaut pour un dossier « mutuelle OCIANE » sans plateforme", () => {
  // Le dossier réel : mutuelle = OCIANE, aucune plateforme
  const noms = nomsDuDossier({ mutuelle: "OCIANE" });
  assert.deepEqual(noms, { plateformes: [], mutuelles: ["OCIANE"] });
  assert.deepEqual(regleFacturationPortail(noms, cartes), REGLE_OCIANE);
  // Une demande sur le portail d'Ociane, ou une demande dont la plateforme est restée « la mutuelle » : même règle
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }, { organisme: "OCIANE", plateforme: "Ociane Matmut" }), cartes)?.plateforme, "Ociane Matmut");
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }, { organisme: "OCIANE", plateforme: "OCIANE" }), cartes)?.plateforme, "Ociane Matmut");
  assert.equal(regleFacturationPortail({ plateformes: ["OCIANE MATMUT"], mutuelles: [] }, cartes)?.plateforme, "Ociane Matmut");
  // La vente nomme la mutuelle, la plateforme est « Je ne sais pas » ou « Autre » : rien n'est nommé, la mutuelle compte
  for (const plateforme of ["Je ne sais pas", "Autre"]) {
    assert.equal(regleFacturationPortail(nomsDuDossier({ vente: { mutuelle: "Ociane Matmut", plateforme } }), cartes)?.plateforme, "Ociane Matmut", plateforme);
  }
  // Le formulaire « Facturé sur le logiciel, pas sur le portail » propose Ociane Matmut
  assert.equal(plateformeProposee(noms, cartes), "Ociane Matmut");
});

test("demande passée par une plateforme pour une mutuelle réglée « opticien » : pas de règle, on facture sur la plateforme", () => {
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE", vente: { plateforme: "Almerys" } }), cartes), null);
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }, { organisme: "OCIANE", plateforme: "Viamedis" }), cartes), null);
  assert.equal(regleFacturationPortail({ plateformes: ["Almerys"], mutuelles: ["Ociane Matmut"] }, cartes), null);
  assert.equal(plateformeProposee({ plateformes: ["Almerys"], mutuelles: ["OCIANE"] }, cartes), "Almerys");
});

test("Mercer inchangé, même avec les cartes des mutuelles", () => {
  const mercer = { par: "opticien", plateforme: "Mercer Pro Santé", noms: ["Mercer Pro Santé", "Mercer"] };
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer"], mutuelles: ["Humanis"] }, cartes), mercer);
  // Une demande faite sur Mercer pour la mutuelle Ociane se facture sur Mercer (la plateforme nommée l'emporte)
  assert.deepEqual(regleFacturationPortail({ plateformes: ["Mercer"], mutuelles: ["OCIANE"] }, cartes), mercer);
  assert.equal(regleFacturationPortail({ plateformes: [], mutuelles: ["Mercer"] }, cartes)?.plateforme, "Mercer Pro Santé");
  assert.equal(regleFacturationPortail({ plateformes: ["Almerys"], mutuelles: ["Mercer"] }, cartes), null);
  assert.equal(factureParOpticien(MERCER, cartes), true);
});

test("mutuelle non réglée (ou réglée « Miya ») : rien ne change", () => {
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "MGEN" }), cartes), null);
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "Matmut" }), cartes), null);
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "Harmonie Mutuelle" }), cartes), null);
  // Sans la carte d'Ociane (migration pas encore appliquée) : comme avant
  assert.equal(regleFacturationPortail(nomsDuDossier({ mutuelle: "OCIANE" }), cartes.filter((c) => !c.mutuelle_id)), null);
  assert.equal(plateformeProposee({ plateformes: [], mutuelles: ["MGEN"] }, cartes), "");
});

/** Une base fictive : les cartes des plateformes, celles des mutuelles, et les noms du catalogue. */
function base(o: { echecMutuelles?: "erreur" | "exception"; echecPlateformes?: boolean; dossier?: unknown; pec?: unknown } = {}) {
  const lignes = [
    { plateforme_id: MERCER, mutuelle_id: null, reponses: { facturation_portail: OPTICIEN } },
    { plateforme_id: "p-viamedis", mutuelle_id: null, reponses: { canal: "x" } },
    { plateforme_id: null, mutuelle_id: OCIANE, reponses: { pieces: "Carte mutuelle", facturation_portail: OPTICIEN } },
    { plateforme_id: null, mutuelle_id: "m-mgen", reponses: { canal: "x" } },
  ];
  return {
    from: (table: string) => {
      let colonne = "";
      const reponse = () => {
        if (table === "cartes_catalogue") {
          if (colonne === "mutuelle_id" && o.echecMutuelles === "exception") throw new Error("réseau");
          const erreur = colonne === "mutuelle_id" ? !!o.echecMutuelles : !!o.echecPlateformes;
          return { data: erreur ? null : lignes.filter((l) => l[colonne as "plateforme_id" | "mutuelle_id"]), error: erreur ? { message: "x" } : null };
        }
        if (table === "plateformes_tp") return { data: [{ id: MERCER, nom: "Mercer Pro Santé" }], error: null };
        if (table === "mutuelles") return { data: [{ id: OCIANE, nom: "Ociane Matmut" }, { id: "m-mgen", nom: "MGEN" }], error: null };
        if (table === "dossiers") return { data: o.dossier ?? null, error: null };
        if (table === "prises_en_charge") return { data: o.pec ? [o.pec] : [], error: null };
        // Liens mutuelle → plateforme du catalogue (lus depuis le 23/12) : aucun ici
        if (table === "mutuelle_plateformes") return { data: [], error: null };
        return { data: null, error: { message: "table inconnue" } };
      };
      const q = {
        select: () => q, is: () => q, eq: () => q, order: () => q, limit: () => q,
        not: (c: string) => { colonne = c; return q; },
        maybeSingle: () => Promise.resolve().then(reponse),
        then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve().then(reponse).then(ok, ko),
      };
      return q;
    },
  };
}

test("lecture des cartes : plateformes puis mutuelles, avec le nom du catalogue ; mutuelles illisibles = comme avant", async () => {
  const toutes = await chargerFacturationPortail(base());
  assert.deepEqual(toutes, [
    { plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN } },
    { mutuelle_id: OCIANE, nom: "Ociane Matmut", reponses: { pieces: "Carte mutuelle", facturation_portail: OPTICIEN } },
  ]);
  assert.equal(cartesSansMutuelles(toutes), false);
  // Lecture des mutuelles en échec (erreur ou exception) : les plateformes seules, comme avant
  for (const echec of ["erreur", "exception"] as const) {
    const plateformes = await chargerFacturationPortail(base({ echecMutuelles: echec }));
    assert.deepEqual(plateformes, [{ plateforme_id: MERCER, nom: "Mercer Pro Santé", reponses: { facturation_portail: OPTICIEN } }], echec);
    assert.equal(cartesSansMutuelles(plateformes), true, echec);
    assert.equal(regleFacturationPortail({ plateformes: ["Mercer"] }, plateformes ?? [])?.plateforme, "Mercer Pro Santé", echec);
  }
  // Lecture des plateformes en échec : null, l'appelant ne change rien
  assert.equal(await chargerFacturationPortail(base({ echecPlateformes: true })), null);
  assert.equal(cartesSansMutuelles(null), false);
});

// lib/savoirs.ts est réservé au serveur : le marqueur « server-only » est remplacé par sa version vide
const M = Module as unknown as { _resolveFilename: (demande: string, ...reste: unknown[]) => string };
const resoudre = M._resolveFilename;
M._resolveFilename = function (this: unknown, demande: string, ...reste: unknown[]) {
  return resoudre.call(this, demande === "server-only" ? path.join(process.cwd(), "node_modules/server-only/empty.js") : demande, ...reste);
};

test("relance d'une facturation Ociane : règle relue ; mutuelles illisibles ce jour-là = la règle posée n'est pas retirée", async () => {
  const { facturationPortailALaRelance } = await import("../lib/savoirs");
  const mission = {
    type: "executer_savoir_faire", titre: "Facturation · Vente prête à facturer", dossier_id: "d1",
    donnees: { savoir_faire_id: PARCOURS.facturer, facturation_portail: REGLE_OCIANE },
  };
  const db = (o: Parameters<typeof base>[0] = {}) => base({ dossier: { champs: { mutuelle: "OCIANE" } }, ...o }) as unknown as SupabaseClient;
  assert.deepEqual(await facturationPortailALaRelance(db(), "o1", mission), { regle: REGLE_OCIANE });
  assert.equal(await facturationPortailALaRelance(db({ echecMutuelles: "erreur" }), "o1", mission), null);
  // Mission sans règle encore : rien n'est inventé, et rien n'est retiré
  assert.deepEqual(await facturationPortailALaRelance(db({ echecMutuelles: "erreur" }), "o1", { ...mission, donnees: { savoir_faire_id: PARCOURS.facturer } }), { regle: null });
  // Demande passée par Almerys : la règle posée par erreur est retirée (on facture sur Almerys)
  assert.deepEqual(await facturationPortailALaRelance(db({ pec: { organisme: "OCIANE", plateforme: "Almerys" } }), "o1", mission), { regle: null });
});

test("consigne, garde-fou, messages, liste et PDF : avec le nom de la mutuelle, sans « plateforme Ociane Matmut »", async () => {
  const c = consigneFacturationPortail(REGLE_OCIANE);
  assert.match(c, /^CONSIGNE PRIORITAIRE — facturation sur le portail « Ociane Matmut »/);
  assert.match(c, /Sur « Ociane Matmut », c'est l'opticien qui facture lui-même/);
  assert.match(c, /non facturée sur Ociane Matmut/);
  assert.match(c, /anti-robot/);
  assert.match(c, /Ne cherche aucun moyen de passer/);
  assert.doesNotMatch(c, /plateforme « ?Ociane/i);
  assert.doesNotMatch(c, /part de la plateforme\)/);
  assert.match(messageRefusFacturationPortail(REGLE_OCIANE, "Facturer"), /le portail « Ociane Matmut » n'accepte pas les robots/);
  assert.match(journalRefusFacturationPortail(REGLE_OCIANE, "Facturer"), /« Facturer » non cliqué : le portail Ociane Matmut n'accepte pas les robots, Miya n'y fait rien\. C'est vous qui facturez sur ce portail/);
  // Le portail d'Ociane (accès du magasin « portail_mutuelle ») : garde-fou actif ; le logiciel du magasin : non
  const portail = { nom: "espace-professionnels-sante.ociane.matmut.fr", type: "portail_mutuelle", url: "https://espace-professionnels-sante.ociane.matmut.fr" };
  assert.equal(surSiteDeLaPlateforme(portail, "https://espace-professionnels-sante.ociane.matmut.fr/factures", REGLE_OCIANE), true);
  assert.equal(surSiteDeLaPlateforme({ nom: "MyEasy", type: "logiciel", url: "https://myeasy.exemple" }, "https://myeasy.exemple/factures", REGLE_OCIANE), false);
  assert.equal(estBoutonFacturationPortail("Facturer"), true);
  // Fin de mission : valeurs relevées sous le nom de la mutuelle
  const resume = "Facture n°7001 émise le 23/12/2026 dans le logiciel, non facturée sur Ociane Matmut (à facturer par l'opticien). " +
    "Accord de prise en charge n° non relevé. Date de délivrance 23/12/2026. Montant pris en charge 120,00 €";
  const valeurs = valeursPortail({ succes: true, numero: "7001", resume }, REGLE_OCIANE);
  assert.deepEqual(valeurs, { plateforme: "Ociane Matmut", accord: "", date_delivrance: "2026-12-23", montant: 120 });
  const ligne = ligneFactureLogiciel("o1", { dossierId: "d1", numero: "7001", date: "2026-12-23", par: "robot", portail: valeurs }, "CLIENT Test");
  assert.equal(ligne.details.transmission, "portail_opticien");
  assert.equal((detailsAvecPortail({ part_mutuelle: 120 }, REGLE_OCIANE, "", null).portail as { plateforme: string }).plateforme, "Ociane Matmut");
  // Libellé du dossier, liste « À facturer sur les plateformes », bouton « Ouvrir … » et PDF
  assert.equal(libelleAFacturerSur("Ociane Matmut"), "Facturé sur le logiciel · à facturer sur Ociane Matmut");
  const groupes = groupesAFacturer([{ id: "f1", dossier_id: "d1", numero: "7001", statut: "emise", date_emission: "2026-12-23", details: ligne.details }],
    [{ id: "d1", titre: "CLIENT Test", champs: { mutuelle: "OCIANE" } }]);
  assert.deepEqual(groupes.map((g) => [g.plateforme, g.lignes.length]), [["Ociane Matmut", 1]]);
  const acces = [
    { nom: "Matmut", url: "https://matmut.exemple/pro", type: "portail_mutuelle" },
    { nom: "espace-professionnels-sante.ociane.matmut.fr", url: "https://espace-professionnels-sante.ociane.matmut.fr/accueil", type: "portail_mutuelle" },
  ];
  assert.equal(adressePlateforme("Ociane Matmut", acces), "https://espace-professionnels-sante.ociane.matmut.fr/accueil");
  assert.equal(adressePlateforme("Ociane Matmut", acces.slice(0, 1)), "https://matmut.exemple/pro"); // faute de mieux, comme avant
  const pdf = await pdfAFacturer({ magasin: "Magasin test", date: "2026-12-23", groupes });
  assert.ok(pdf.length > 500);
  // « sur le site d'Ociane Matmut » (fiche du dossier), « de Mercer Pro Santé »
  assert.equal(deNom("Ociane Matmut"), "d’Ociane Matmut");
  assert.equal(deNom("OCIANE"), "d’OCIANE");
  assert.equal(deNom("Mercer Pro Santé"), "de Mercer Pro Santé");
});

test("migration : additive, champ « mutuelle » rangé près de la facturation, carte d'Ociane fusionnée et confirmée", () => {
  const sql = readFileSync(path.join(process.cwd(), "supabase/migrations/20270120_facturation_portail_mutuelles.sql"), "utf8");
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
  assert.doesNotMatch(code, /\b(delete|drop|truncate|alter)\b/i);
  assert.match(code, /'mutuelle', 'facturation_portail', 'Qui facture sur le portail'/);
  assert.match(code, /array\['Miya facture sur le portail', 'L''opticien facture lui-même sur le portail'\]/);
  assert.match(code, /signature_facture/);
  assert.match(code, /donnees_facture/);
  assert.match(code, new RegExp(`mutuelle_id = '${OCIANE}'`));
  assert.match(code, /coalesce\(reponses, '\{\}'::jsonb\) \|\| jsonb_build_object\('facturation_portail'/);
  assert.match(code, /array_append\(confirmes, 'facturation_portail'\)/);
  assert.match(code, /not exists \(select 1 from public\.cartes_catalogue where mutuelle_id = /);
});
