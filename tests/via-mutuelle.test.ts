// « Par quelle plateforme passe cette mutuelle ? » lue partout de la même façon (lib/via-mutuelle.ts) : la réponse de la
// fiche, ou à défaut les plateformes reliées dans le catalogue ; la règle des missions et le classement s'en servent
// quand le dossier ne nomme que la mutuelle. Noms inventés ; base en mémoire (tests/faux-db-classement.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { plateformesVia, plateformeUniqueVia, viaDeLaMutuelle, viaDesLiens } from "../lib/via-mutuelle";
import { cartesCompletes, chargerFacturationPortail } from "../lib/cartes-plateformes";
import { regleFacturationPortail } from "../lib/facturation-portail";
import { chargerFichesCatalogue } from "../lib/classement-portail-passage";
import { FausseBase } from "./faux-db-classement";

const OPTICIEN = "L'opticien facture lui-même sur le portail";
const NOMS = new Map([["pa", "Plateforme Alpha"], ["pb", "Plateforme Beta"]]);
const LIENS = [
  { mutuelle_id: "ma", plateforme_id: "pa" }, { mutuelle_id: "mb", plateforme_id: "pa" }, { mutuelle_id: "mb", plateforme_id: "pb" },
  { mutuelle_id: "mb", plateforme_id: "pa" }, { mutuelle_id: "mc", plateforme_id: "inconnue" },
];

test("via : la réponse de la fiche, sinon les plateformes reliées dans le catalogue (sans doublon)", () => {
  assert.equal(viaDesLiens("ma", LIENS, NOMS), "Plateforme Alpha");
  assert.equal(viaDesLiens("mb", LIENS, NOMS), "Plateforme Alpha ; Plateforme Beta");
  assert.equal(viaDesLiens("mc", LIENS, NOMS), "");
  assert.equal(viaDeLaMutuelle({ via: "Plateforme Beta" }, "ma", LIENS, NOMS), "Plateforme Beta");
  assert.equal(viaDeLaMutuelle({ via: "" }, "ma", LIENS, NOMS), "Plateforme Alpha");
  assert.equal(viaDeLaMutuelle({}, "ma", LIENS, NOMS), "Plateforme Alpha");
  assert.deepEqual(plateformesVia({ via: "Plateforme Alpha ; Son propre portail" }), { plateformes: ["Plateforme Alpha"], propre: true, selon: false });
  assert.equal(plateformeUniqueVia({ via: "Plateforme Alpha" }), "Plateforme Alpha");
  assert.equal(plateformeUniqueVia({ via: "Plateforme Alpha ; Plateforme Beta" }), null);
  assert.equal(plateformeUniqueVia({ via: "Plateforme Alpha ; Ça dépend de la carte" }), null);
  assert.equal(plateformeUniqueVia({ via: "Son propre portail" }), null);
});

function catalogue(o: { liens?: boolean; viaFiche?: string } = {}) {
  return new FausseBase({
    plateformes_tp: [{ id: "pa", nom: "Plateforme Alpha", owner_id: null }, { id: "pb", nom: "Plateforme Beta", owner_id: null }],
    mutuelles: [{ id: "ma", nom: "Mutuelle Une", owner_id: null, url: null, domaines: null }, { id: "mb", nom: "Mutuelle Deux", owner_id: null, url: null, domaines: null }],
    cartes_catalogue: [
      { id: "c1", plateforme_id: "pa", mutuelle_id: null, reponses: { facturation_portail: OPTICIEN } },
      // « via » effacé par l'ancien enregistrement des habitudes de base, toujours confirmé ; les liens restent
      { id: "c2", plateforme_id: null, mutuelle_id: "ma", reponses: o.viaFiche ? { via: o.viaFiche } : {}, confirmes: ["via"] },
    ],
    ...(o.liens === false ? {} : { mutuelle_plateformes: [{ mutuelle_id: "ma", plateforme_id: "pa" }, { mutuelle_id: "mb", plateforme_id: "pa" }, { mutuelle_id: "mb", plateforme_id: "pb" }] }),
  });
}

test("« via » effacé mais liens présents : la règle des missions et le classement trouvent la plateforme de la mutuelle", async () => {
  const db = catalogue();
  const cartes = await chargerFacturationPortail(db.client);
  assert.ok(cartes);
  assert.equal(cartesCompletes(cartes), true);
  assert.deepEqual(cartes.find((c) => c.mutuelle_id === "ma"), { mutuelle_id: "ma", nom: "Mutuelle Une", reponses: {}, passe_par: "Plateforme Alpha" });
  // Mutuelle qui passe par deux plateformes : rien (Miya ne choisit pas)
  assert.equal(cartes.some((c) => c.mutuelle_id === "mb"), false);
  const regle = regleFacturationPortail({ plateformes: [], mutuelles: ["Mutuelle Une"] }, cartes);
  assert.equal(regle?.plateforme, "Plateforme Alpha");
  assert.equal(regleFacturationPortail({ plateformes: [], mutuelles: ["Mutuelle Deux"] }, cartes), null);
  // Les fiches du classement aussi
  const fiches = await chargerFichesCatalogue(db.client);
  assert.equal(fiches?.find((f) => f.id === "ma")?.reponses.via, "Plateforme Alpha");
  assert.equal(fiches?.find((f) => f.id === "mb")?.reponses.via, "Plateforme Alpha ; Plateforme Beta");
});

test("la réponse de la fiche passe avant les liens ; liens illisibles : lecture incomplète, rien n'est retiré", async () => {
  const fiche = await chargerFacturationPortail(catalogue({ viaFiche: "Plateforme Beta" }).client);
  assert.equal(fiche?.find((c) => c.mutuelle_id === "ma")?.passe_par, "Plateforme Beta");
  const db = catalogue();
  db.enPanne.add("mutuelle_plateformes");
  const cartes = await chargerFacturationPortail(db.client);
  assert.ok(cartes);
  assert.equal(cartesCompletes(cartes), false);
  assert.equal(cartes.some((c) => c.mutuelle_id === "ma"), false);
  assert.equal(await chargerFichesCatalogue(db.client), null);
});
