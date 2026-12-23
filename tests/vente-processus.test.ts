import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONSIGNE_SANS_ENVOI, COUVERTURES, PLATEFORME_AUTRE, PLATEFORME_INCONNUE, RESPONSABLES_VERRES, champsDepuisFiche, lignesFiche, lireFiche, lireVente,
  modeDeVente, pieceRangee, titreDeVente, type FicheVente,
} from "../lib/vente";
import { BROUILLONS, CONSIGNE_VISITE, autorisationsDuChoix, choixDisponibles, consignesDuChoix, etapeDuChoix, lireDepart, raccourciVente, type LigneBrouillon } from "../lib/departs";
import { ecartsHabitudes, habitudesVente, organismesVente, plateformePourMutuelle } from "../lib/vente-habitudes";
import { PLATEFORMES_VENTE } from "../lib/dossiers";
import { bilanLot, controlerLot, formulaireDeLigne, lignesAEnvoyer, lireLigneLot, type LigneLot, type ResultatLigne } from "../lib/vente-lot";

const formulaire = (champs: Record<string, string> = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ type: "Lunettes", ...champs })) f.set(k, v);
  return f;
};
const fiche = (champs: Record<string, string> = {}): FicheVente => {
  const lue = lireFiche(formulaire(champs));
  assert.ok(lue.fiche, lue.erreur);
  return lue.fiche;
};
/** Réglages d'un magasin inscrit avec le nouveau formulaire. */
const magasinNouveau = (reponses: Record<string, string>) => ({
  inscription: { version: 2, nouveau: true },
  connaissances: Object.fromEntries(Object.entries(reponses).map(([k, valeur]) => [k, { valeur, source: "opticien", date: "2026-12-20" }])),
});

test("quatre boutons : l’ancienne case « lancer » reste comprise, une valeur inconnue ne lance rien", () => {
  assert.equal(modeDeVente(formulaire({ lancer: "on" })), "confier");
  assert.equal(modeDeVente(formulaire()), "brouillon");
  for (const m of ["brouillon", "preparer", "confier", "confier_suivant"]) assert.equal(modeDeVente(formulaire({ mode: m, lancer: "on" })), m);
  assert.equal(modeDeVente(formulaire({ mode: "envoyer_tout" })), null);
  // Le texte qui protège « Préparer sans envoyer » interdit les trois gestes engageants
  for (const mot of ["ne transmets RIEN", "AUCUNE commande", "AUCUNE facture"]) assert.ok(CONSIGNE_SANS_ENVOI.includes(mot), mot);
});

test("six rubriques : l’ancien formulaire reste accepté, chaque nouveau champ est lu et nommé en cas d’erreur", () => {
  const ancien = fiche({ telephone: "06 12 34 56 78", mutuelle: "MGEN", plateforme: "Almerys", od: "-2,00", og: "-1,75", notes: "Monture rouge" });
  assert.equal(ancien.client.telephone, "06 12 34 56 78");
  assert.deepEqual([ancien.correction.od, ancien.correction.og, ancien.notes], ["-2,00", "-1,75", "Monture rouge"]);
  const f = fiche({
    nom: "Durand", prenom: "Léa", naissance: "03/04/1980", adherent: "123", plateforme: PLATEFORME_AUTRE, plateforme_autre: "Mutuelle Locale",
    od_sphere: "-2,25", od_cylindre: "-0,50", od_axe: "90", og_sphere: "-1", accord_montant: "150,50", accord_date: "2026-12-18",
    commande_fournisseur: "Essilor", classement: "jours", classement_valeur: "3", suite_facture: "valider", priorite: "urgente",
  });
  assert.equal(f.client.naissance, "1980-04-03");
  assert.equal(f.correction.od, "sphère -2,25, cylindre -0,50, axe 90°");
  assert.deepEqual(f.correction.detail?.og, { sphere: "-1", cylindre: "", axe: "", addition: "" });
  assert.equal(f.accord.montant, "150.50");
  assert.equal(titreDeVente("", f), "DURAND Léa");
  assert.equal(titreDeVente("MARTIN Paul", f), "MARTIN Paul");
  assert.match(lireFiche(formulaire({ naissance: "31/02/2020" })).erreur ?? "", /la date de naissance/);
  assert.match(lireFiche(formulaire({ classement: "jours", classement_valeur: "beaucoup" })).erreur ?? "", /nombre de jours/);
  assert.match(lireFiche(formulaire({ suite_facture: "toujours" })).erreur ?? "", /Émission de la facture/);
  assert.equal(fiche({ plateforme: "À identifier" }).organisme.plateforme, PLATEFORME_INCONNUE);
});

test("rien ne reste en texte libre : téléphone, adhérent, corrections et notes arrivent dans les instructions et les champs du dossier", () => {
  const f = fiche({ telephone: "0611", adherent: "A-77", mutuelle: "MGEN", plateforme: "Almerys", monture: "Ray-Ban RB5154", prix_monture: "120",
    transition: "Oui", couleur: "Gris", notes: "Client pressé", pec_reference: "PEC-1" });
  const lignes = lignesFiche(f).join("\n");
  for (const attendu of ["tél. 0611", "n° d'adhérent A-77", "Mutuelle : MGEN, plateforme : Almerys", "Monture : Ray-Ban RB5154, 120 €", "Remarques : Client pressé", "référence PEC-1"])
    assert.ok(lignes.includes(attendu), attendu);
  assert.deepEqual(champsDepuisFiche(f), { mutuelle: "MGEN", numero_pec: "PEC-1", monture: "Ray-Ban RB5154", prix_monture: "120", transition: "Oui", couleur: "Gris" });
  // « Autre » : le nom lu sur la carte est la plateforme du dossier (consigne « site du dossier ») ; inconnue : à identifier
  // sur la carte, sinon le site du dossier. Jamais « faire confirmer le portail par l'opticien » (23/12)
  const autre = lignesFiche(fiche({ plateforme: PLATEFORME_AUTRE, plateforme_autre: "MCA" })).join();
  assert.match(autre, /MCA \(nom lu sur la carte par l'opticien\) : c'est la plateforme de ce dossier ; suis la consigne « site du dossier »/);
  assert.doesNotMatch(autre, /n'en choisis aucun|faire confirmer/);
  assert.match(lignesFiche(fiche({ plateforme: PLATEFORME_INCONNUE })).join(), /à identifier sur la carte/);
  assert.deepEqual(lignesFiche(fiche()), []);
  // Une ordonnance reste rangée comme ordonnance temporaire, sa précision devant le nom du fichier
  assert.deepEqual(pieceRangee("Ordonnance lentilles"), { type: "Ordonnance", prefixe: "lentilles" });
  assert.deepEqual(pieceRangee("Carte mutuelle"), { type: "Carte mutuelle", prefixe: "" });
});

test("« Où en est le dossier ? » : les sept choix et les anciens champs sont lus de la même façon", () => {
  const vente = { equipement: "Lunettes", ra: false, derogation: false };
  const lu = (s: Partial<{ choix: string; depart: string; points: number; commandePartie: string }>, v = vente) =>
    lireDepart({ choix: "", depart: "", points: 0, commandePartie: "", ...s }, v);
  const pec = lu({ choix: "pec" });
  assert.ok("choix" in pec && pec.choix.id === "pec" && pec.origine === "choix" && pec.commandePartie === null);
  assert.deepEqual(pec.cible, { depart: "pec" });
  const ancien = lu({ depart: "facturer" });
  assert.ok("choix" in ancien && ancien.choix.id === "facturer" && ancien.origine === "ancien");
  // Ancien formulaire : un RA l'emporte sur le départ choisi, comme avant ; le nouveau choix RA passe par « PEC à faire »
  const ra = lu({ depart: "devis" }, { ...vente, ra: true });
  assert.ok("cible" in ra && ra.cible.depart === "ra");
  const raLentilles = lu({ depart: "ra" }, { ...vente, equipement: "Lentilles" });
  assert.ok("erreur" in raLentilles);
  assert.deepEqual(lu({ points: 2 }), { personnalise: true });
  assert.ok("erreur" in lu({ choix: "pec", depart: "pec" }));
  assert.ok("erreur" in lu({}));
  assert.ok("erreur" in lu({ choix: "inconnu" }));
  // Choix 5 : « La commande est-elle déjà partie ? » ; sans réponse, Miya suit
  const partie = lu({ choix: "commande", commandePartie: "oui" });
  assert.ok("cible" in partie && partie.cible.point === BROUILLONS.commande_passee && partie.commandePartie === true);
  const aPasser = lu({ choix: "commande", commandePartie: "non" });
  assert.ok("cible" in aPasser && aPasser.cible.point === BROUILLONS.commande_a_passer);
  const doute = lu({ choix: "commande" });
  assert.ok("cible" in doute && doute.cible.point === BROUILLONS.commande_passee && doute.commandePartie === null);
  assert.equal(etapeDuChoix("commande", { commandePartie: true }), "commande");
  assert.equal(etapeDuChoix("commande", { commandePartie: null }), "devis");
  // Sans mutuelle, pas de demande de prise en charge à faire
  assert.ok("erreur" in lu({ choix: "pec" }, { ...vente, sansMutuelle: true } as never));
  // Raccourcis : RA et dérogation créent une vente « PEC à faire » ; les autres renvoient vers un dossier existant
  assert.deepEqual(raccourciVente("ra"), { champs: { choix: "pec", type: "Lunettes", type_optique: "Renouvellement avec adaptation (RA)" } });
  assert.ok(raccourciVente("refus") && "lien" in raccourciVente("refus")!);
});

test("garde-fous écrits pour le robot, pour chaque choix", () => {
  for (const id of ["devis", "pec", "pec_envoyee", "accord_recu", "commande", "facturer", "facture"] as const) {
    const c = consignesDuChoix(id);
    assert.ok(c.length >= 2 && c.includes(CONSIGNE_VISITE), id);
  }
  assert.match(consignesDuChoix("pec_envoyee").join(" "), /Ne renvoie JAMAIS la demande à l'aveugle/);
  assert.match(consignesDuChoix("accord_recu").join(" "), /ne rejoue PAS la demande/);
  assert.match(consignesDuChoix("facture").join(" "), /ne crée JAMAIS une nouvelle facture/);
  assert.match(consignesDuChoix("commande", { commandePartie: true }).join(" "), /Ne passe AUCUNE nouvelle commande/);
  assert.match(consignesDuChoix("commande").join(" "), /consulte le fournisseur/);
  assert.match(consignesDuChoix("devis").join(" "), /n'envoie aucune demande/);
});

test("autorisations : « Jamais Miya » sur l’opération principale ne laisse que la préparation ; l’opticien qui commande n’empêche pas la PEC", () => {
  const jamais = autorisationsDuChoix("pec", { equipement: "Lunettes" }, magasinNouveau({ "auto.pec": "Jamais Miya" }));
  assert.equal(jamais.preparerSeulement, true);
  assert.match(jamais.principale!.consigne, /interdit/);
  const seule = magasinNouveau({ "auto.pec": "Miya le fait seule", "auto.commande": "Miya le fait seule", "auto.facture": "Miya le fait seule" });
  const opticien = autorisationsDuChoix("pec", { equipement: "Lunettes", commande: "opticien" }, seule);
  assert.equal(opticien.preparerSeulement, false);
  assert.equal(opticien.principale?.decision, "seule");
  assert.ok(!opticien.lignes.some((l) => l.operation === "auto.commande"));
  assert.ok(autorisationsDuChoix("pec", { equipement: "Lentilles", commande: "miya" }, seule).lignes.some((l) => l.operation === "auto.commande_lentilles"));
  // Sans réponse, un magasin nouveau n'a rien autorisé : Miya prépare et demande
  assert.equal(autorisationsDuChoix("pec", { equipement: "Lunettes" }, magasinNouveau({})).principale?.decision, "valider");
  // Un ancien compte garde son réglage général
  assert.equal(autorisationsDuChoix("pec", { equipement: "Lunettes" }, {}, "totale").principale?.decision, "seule");
  // Une réponse donnée pour la vente rend Miya plus prudente, jamais plus libre que le magasin
  const suites = autorisationsDuChoix("facturer", { equipement: "Lunettes", suites: { facture: "jamais", envoiMutuelle: "seule" } },
    magasinNouveau({ "auto.facture": "Miya le fait seule", "auto.envoi_facture": "Miya prépare, je valide" }));
  assert.equal(suites.lignes.find((l) => l.operation === "auto.facture")?.decision, "jamais");
  assert.equal(suites.lignes.find((l) => l.operation === "auto.facture")?.exception, "exception pour cette vente");
  assert.equal(suites.lignes.find((l) => l.operation === "auto.envoi_facture")?.decision, "valider");
  assert.equal(suites.preparerSeulement, true);
  // Validation avant envoi demandée pour la vente
  assert.equal(autorisationsDuChoix("pec", { equipement: "Lunettes", validerAvantEnvoi: true }, seule).principale?.decision, "valider");
  // Choix qui ne font que consulter et suivre : pas d'opération principale, jamais « préparer seulement »
  for (const id of ["pec_envoyee", "facture"] as const) assert.equal(autorisationsDuChoix(id, { equipement: "Lunettes" }, magasinNouveau({})).principale, null);
  assert.equal(autorisationsDuChoix("commande", { equipement: "Lunettes", commandePartie: false }, seule).principale?.operation, "auto.commande");
});

test("brouillons : un choix relié à un brouillon retiré ou réservé à un autre magasin n’est plus proposé", () => {
  const ligne = (cle: keyof typeof BROUILLONS, autres: Partial<LigneBrouillon> = {}): LigneBrouillon => ({
    id: BROUILLONS[cle], nom: cle, processus_id: "p", deja_realise: null, actif: true, magasin_id: null, magasins_ids: null, ...autres,
  });
  const lignes = [ligne("pec_envoyee"), ligne("accord_recu", { actif: false }), ligne("commande_passee"), ligne("facture_emise", { magasins_ids: ["autre"] })];
  const dispo = Object.fromEntries(choixDisponibles(lignes, "moi").map((c) => [c.id, c]));
  assert.equal(dispo.devis.disponible, true);
  assert.equal(dispo.pec_envoyee.disponible, true);
  assert.equal(dispo.accord_recu.disponible, false);
  assert.equal(dispo.facture.disponible, false);
  assert.deepEqual(dispo.commande.commandePartie, { oui: true, non: false });
  assert.equal(choixDisponibles([], "moi").filter((c) => c.disponible).length, 3);
});

test("habitudes du magasin : valeurs de départ reprises, sans réponse les valeurs actuelles, écarts signalés comme exceptions", () => {
  const vide = habitudesVente({});
  assert.equal(vide.couverture, COUVERTURES[1]);
  assert.equal(vide.responsable, RESPONSABLES_VERRES[3]);
  assert.deepEqual(vide.reprises, []);
  const h = habitudesVente({ tiers_payant: "Non", facturer_quand: "Dès l’accord", ...magasinNouveau({ "auto.commande": "Jamais Miya", "auto.relance": "Miya le fait seule", "auto.lettrage": "Miya prépare, je valide" }) });
  assert.equal(h.couverture, COUVERTURES[2]);
  assert.equal(h.responsable, RESPONSABLES_VERRES[1]);
  assert.deepEqual(h.classement, { quand: "accord", valeur: "" });
  assert.equal(h.suites.paiements, "valider");
  const vente = lireVente(formulaire({ couverture: COUVERTURES[1], responsable_verres: RESPONSABLES_VERRES[1] })).vente!;
  const ecarts = ecartsHabitudes(h, vente, fiche({ classement: "reception", exception_budget: "300" }));
  assert.deepEqual(ecarts.map((e) => e.champ), ["couverture", "classement", "budget"]);
  // Magasin sans réponse : rien n'est une exception
  assert.deepEqual(ecartsHabitudes(vide, vente, fiche()), []);
  // « Devis » ou « Facturé » : « Qui commande » n'est pas proposé ; sa valeur par défaut n'est jamais une exception
  const sansCommande = lireVente(formulaire({ couverture: COUVERTURES[2], rechercher_garanties: "non" })).vente!;
  assert.equal(sansCommande.commande?.responsable, RESPONSABLES_VERRES[3]);
  assert.deepEqual(ecartsHabitudes(h, sansCommande, fiche(), { responsable: false }).map((e) => e.champ), []);
  assert.deepEqual(ecartsHabitudes(h, sansCommande, fiche(), { responsable: true }).map((e) => e.champ), ["responsable"]);
});

test("organismes : tout le catalogue commun, mutuelles en direct comprises, ceux du magasin d’abord ; liste fixe en repli", () => {
  const cat = {
    plateformes: [{ id: "p1", nom: "Almerys" }, { id: "p2", nom: "Viamedis" }, { id: "p3", nom: "SP Santé" }],
    mutuelles: [{ id: "m1", nom: "MGEN" }, { id: "m2", nom: "CCMO" }, { id: "m3", nom: "AXA" }],
    liens: [{ mutuelle_id: "m1", plateforme_id: "p1" }, { mutuelle_id: "m3", plateforme_id: "p1" }, { mutuelle_id: "m3", plateforme_id: "p2" }],
  };
  const o = organismesVente(cat, { plateformes: ["Viamedis"], reseaux: ["Kalixia"], mutuelles_direct: "Oui", mutuelles: ["CCMO"] });
  assert.deepEqual(o.plateformes.map((p) => p.nom), ["Viamedis", "Almerys", "SP Santé"]);
  assert.deepEqual(o.mutuelles.map((m) => m.nom), ["CCMO", "AXA", "MGEN"]);
  // Inscription actuelle : la liste fait foi ; « Aucune en direct » et l'ancien « Non » ne mettent aucune mutuelle en tête
  assert.deepEqual(organismesVente(cat, { mutuelles: ["CCMO"] }).mutuelles.filter((m) => m.duMagasin).map((m) => m.nom), ["CCMO"]);
  assert.deepEqual(organismesVente(cat, { mutuelles: ["Aucune en direct"] }).mutuelles.map((m) => m.nom), ["AXA", "CCMO", "MGEN"]);
  assert.ok(!organismesVente(cat, { mutuelles_direct: "Non", mutuelles: ["CCMO"] }).mutuelles.some((m) => m.duMagasin));
  assert.equal(o.reseaux[0].nom, "Kalixia");
  assert.ok(!o.plateformes.some((p) => p.nom === "Kalixia"));
  assert.equal(plateformePourMutuelle("MGEN", cat), "Almerys");
  assert.equal(plateformePourMutuelle("AXA", cat), null);
  assert.equal(plateformePourMutuelle("Inconnue", cat), null);
  const repli = organismesVente(null, {});
  assert.equal(repli.catalogue, false);
  assert.ok(repli.plateformes.every((p) => PLATEFORMES_VENTE.includes(p.nom) && p.nom !== PLATEFORME_INCONNUE && p.nom !== PLATEFORME_AUTRE));
  assert.deepEqual([repli.inconnue, repli.autre], [PLATEFORME_INCONNUE, PLATEFORME_AUTRE]);
});

// ------------------------------------------------------------------------------------------------ Plusieurs dossiers

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LOT = "11111111-1111-4111-8111-111111111111";
function quaranteLignes(): LigneLot[] {
  return Array.from({ length: 40 }, (_, i) => ({
    id: uuid(i + 1), numero: i + 1, beneficiaire: `CLIENT${i + 1} Prénom`, equipement: i % 4 === 3 ? "Lentilles" : "Lunettes",
    mutuelle: `Mutuelle ${i + 1}`, plateforme: i % 2 ? "Almerys" : "Viamedis",
    pieces: [{ fichier: new Blob([`ordonnance ${i + 1}`]), type: "Ordonnance", nom: `ordo-${i + 1}.pdf` }],
  }));
}

test("plusieurs dossiers : 40 lignes donnent 40 ventes séparées, chacune avec son identifiant, ses pièces et son équipement", async () => {
  const lignes = quaranteLignes();
  const commun = { mode: "confier", choix: "pec", couverture: COUVERTURES[1], responsable_verres: RESPONSABLES_VERRES[1], notes: "ne doit pas passer", exception_budget: "999" };
  const formulaires = lignes.map((l) => formulaireDeLigne(commun, l, LOT));
  assert.equal(new Set(formulaires.map((f) => f.get("vente_id"))).size, 40);
  for (const [i, f] of formulaires.entries()) {
    const l = lignes[i];
    assert.equal(f.get("titre"), l.beneficiaire);
    assert.deepEqual(lireLigneLot(f), { lot: LOT, ligne: l.numero });
    // Ce qui appartient à une vente ne passe jamais d'une ligne à l'autre
    assert.equal(f.get("notes"), null);
    assert.equal(f.get("exception_budget"), null);
    const pieces = f.getAll("pieces") as File[];
    assert.equal(pieces.length, 1);
    assert.equal(await pieces[0].text(), `ordonnance ${l.numero}`);
    const lue = lireVente(f);
    assert.equal(lue.vente?.equipement, l.equipement, `ligne ${l.numero}`);
    // Lentilles : pas de commande de verres ni de sous-dossier, c'est un dossier à part
    if (l.equipement === "Lentilles") assert.equal(lue.vente?.commande, null);
    else assert.equal(lue.vente?.commande?.responsable, RESPONSABLES_VERRES[1]);
    assert.ok(lireFiche(f).fiche);
    assert.equal(modeDeVente(f), "confier");
    const depart = lireDepart({ choix: String(f.get("choix")), depart: "", points: 0, commandePartie: "" }, { equipement: l.equipement, ra: false, derogation: false });
    assert.ok("choix" in depart && depart.choix.id === "pec");
  }
  // Même bénéficiaire en lunettes puis en lentilles : deux dossiers distincts, aucune alerte
  assert.ok(controlerLot([{ ...lignes[0], equipement: "Lunettes" }, { ...lignes[1], beneficiaire: lignes[0].beneficiaire, equipement: "Lentilles" }]).every((e) => e.etat === "pret"));
});

test("plusieurs dossiers : une ligne à compléter attend seule, les autres partent ; un renvoi ne recrée rien", () => {
  const lignes = quaranteLignes();
  lignes[4] = { ...lignes[4], beneficiaire: "" };
  lignes[9] = { ...lignes[9], pieces: [], mutuelle: "" };
  lignes[20] = { ...lignes[20], beneficiaire: lignes[21].beneficiaire, equipement: lignes[21].equipement };
  const etats = controlerLot(lignes);
  assert.deepEqual(etats.filter((e) => e.etat !== "pret").map((e) => [e.numero, e.etat]), [[5, "a_completer"], [10, "a_completer"], [21, "a_verifier"], [22, "a_verifier"]]);
  const premiers = lignesAEnvoyer(lignes, {});
  assert.equal(premiers.length, 36);
  // Coupure juste après l'envoi de 30 lignes : seules les 6 restantes repartent
  const resultats: Record<string, ResultatLigne> = {};
  for (const l of premiers.slice(0, 30)) resultats[l.id] = { numero: l.numero, venteId: l.id, etat: "cree", dossierId: `d-${l.id}`, message: "" };
  assert.equal(lignesAEnvoyer(lignes, resultats).length, 6);
  // Double clic : la même ligne revient « déjà créée » avec le même dossier, le compteur ne double pas
  const l0 = premiers[0];
  const tous = [...Object.values(resultats), { numero: l0.numero, venteId: l0.id, etat: "deja_cree" as const, dossierId: `d-${l0.id}`, message: "" }];
  assert.deepEqual(bilanLot(tous), { dossiers: 30, missions: 0, erreurs: 0 });
  // Identifiants en double ou invalides : à renouveler, jamais envoyés
  assert.equal(controlerLot([lignes[0], { ...lignes[1], id: lignes[0].id }])[1].etat, "a_completer");
  assert.equal(lireLigneLot(formulaire()), null);
  assert.ok(lireLigneLot(formulaire({ lot: LOT, lot_ligne: "0" })) && "erreur" in lireLigneLot(formulaire({ lot: LOT, lot_ligne: "0" }))!);
});
