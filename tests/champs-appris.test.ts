// Ce qu'un assistant du site a appris pour les champs du dossier (lib/champs-appris.ts) : la lecture d'un document passe
// devant la valeur de l'opticien (sauf une lecture qu'il a corrigée), son message compte comme sa saisie, les champs
// ajoutés par la créatrice sont acceptés avec une valeur vérifiée.
// Données 100 % fictives.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHAMPS_DEPART, CHAMPS_SANS_TABLE, appliquerSaisies, lecturesCorrigees, saisieEnPlace, saisieOpticien, saisiesDeLaVente, type ChampDossier } from "../lib/champs-dossier";
import { champsAppris, champsPourAssistant, clesPourAssistant, rapprocher } from "../lib/champs-appris";
import { noteConversation, noterDansChamps } from "../lib/robot-champs";

const liste: ChampDossier[] = CHAMPS_DEPART;

const quand = new Date("2027-01-05T10:00:00.000Z");

test("assistant : la lecture d'un document passe devant la valeur de l'opticien, la note le dit", () => {
  const avant = { numero_pec: "14256", mutuelle: "MUTUELLE FICTIVE", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  const r = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }, { champ: "mutuelle", valeur: "AUTRE MUTUELLE" }], "dans le document", { quand });
  assert.deepEqual(r.ecrire, { numero_pec: "14265", mutuelle: "AUTRE MUTUELLE" });
  assert.deepEqual(r.notes, ["J'ai lu 14265 dans le document, vous aviez mis 14256 : j'ai mis 14265. Si c'est une erreur, corrigez-le dans la fiche."]);
  assert.equal(r.champs.numero_pec, "14265");
  assert.equal(r.champs.mutuelle, "AUTRE MUTUELLE");
  // L'ancienne valeur est gardée dans l'historique, la saisie de l'opticien n'est pas effacée
  assert.deepEqual(r.champs.historique_champs, [
    { cle: "numero_pec", avant: "14256", apres: "14265", par: "miya", source: "dans le document", le: quand.toISOString(), opticien: true },
    { cle: "mutuelle", avant: "MUTUELLE FICTIVE", apres: "AUTRE MUTUELLE", par: "miya", source: "dans le document", le: quand.toISOString() },
  ]);
  // Sa saisie est dépassée : plus « Saisi par vous » sur la valeur lue
  assert.deepEqual(r.champs.saisies_opticien, { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256", depassee: quand.toISOString() } });
  // Même valeur que la sienne : rien à écrire, rien à dire, rien ne change
  const meme = champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14256" }]);
  assert.deepEqual(meme, { ecrire: {}, notes: [], champs: avant });
});

test("assistant : une lecture que l'opticien a déjà corrigée n'est pas réimposée", () => {
  const avant = { numero_pec: "14256", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256", refusees: ["14265"] } } };
  assert.deepEqual(champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }]), { ecrire: {}, notes: [], champs: avant });
  // Une valeur nouvelle passe devant
  assert.deepEqual(champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14270" }]).ecrire, { numero_pec: "14270" });
});

test("assistant : un champ vidé par l'opticien est rempli par une lecture, et Miya le dit", () => {
  const avant = { saisies_opticien: { couleur: { le: "2027-01-02T10:00:00Z", valeur: "" } } };
  const r = champsAppris(avant, liste, [{ champ: "couleur", valeur: "Gris" }], "dans le document");
  assert.deepEqual(r.ecrire, { couleur: "Gris" });
  assert.deepEqual(r.notes, ["J'ai lu Gris dans le document, vous aviez vidé ce champ : je l'ai rempli. Si c'est une erreur, videz-le dans la fiche."]);
});

test("conversation : ce que l'opticien écrit est SA valeur, marquée comme saisie par lui", () => {
  const avant = { numero_vente: "14256", saisies_opticien: { numero_vente: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  const r = champsAppris(avant, liste, [{ champ: "numero_vente", valeur: "14265" }, { champ: "couleur", valeur: "Gris" }],
    "dans votre message", { parOpticien: true, quand });
  assert.deepEqual(r.ecrire, { numero_vente: "14265", couleur: "Gris" });
  assert.deepEqual(r.notes, []);
  // 14256 était sa propre saisie : elle n'est pas refusée
  assert.deepEqual(r.champs.saisies_opticien, {
    numero_vente: { le: quand.toISOString(), valeur: "14265" },
    couleur: { le: quand.toISOString(), valeur: "Gris" },
  });
  assert.equal(r.champs.historique_champs, undefined);
  // Une valeur écrite par Miya et corrigée dans le message : elle ne lui sera pas réimposée
  const lu = champsAppris({ numero_pec: "F-5409" }, liste, [{ champ: "numero_pec", valeur: "P-1" }], "dans votre message", { parOpticien: true, quand });
  assert.deepEqual(lu.champs.saisies_opticien, { numero_pec: { le: quand.toISOString(), valeur: "P-1", refusees: ["F-5409"] } });
  assert.deepEqual(champsAppris(lu.champs, liste, [{ champ: "numero_pec", valeur: "F-5409" }]).ecrire, {});
  // Une valeur refusée est toujours dite
  const refus = champsAppris({}, liste, [{ champ: "montant_total", valeur: "trois cents" }], "dans votre message", { parOpticien: true });
  assert.deepEqual(refus.ecrire, {});
  assert.equal(refus.notes.length, 1);
});

test("assistant : une valeur réécrite depuis la saisie n'est plus protégée", () => {
  const avant = { numero_pec: "999", saisies_opticien: { numero_pec: { le: "2027-01-02T10:00:00Z", valeur: "14256" } } };
  assert.deepEqual(champsAppris(avant, liste, [{ champ: "numero_pec", valeur: "14265" }]).ecrire, { numero_pec: "14265" });
});

test("assistant : champs ajoutés par la créatrice acceptés, valeur vérifiée selon le type", () => {
  const r = champsAppris({}, liste, [
    { champ: "date_facture", valeur: "05/01/2027" },
    { champ: "montant_accorde", valeur: "1250,5 €" },
    { champ: "statut_commande", valeur: "Commandée" },
    { champ: "date_livraison", valeur: "demain" },
    { champ: "statut_commande_x", valeur: "Commandée" },
    { champ: "vente", valeur: "écrasée" },
    { champ: "saisies_opticien", valeur: "x" },
    { champ: "numero_vente", valeur: "   " },
  ]);
  assert.deepEqual(r.ecrire, { date_facture: "2027-01-05", montant_accorde: "1250,50", statut_commande: "Commandée" });
  // La date illisible n'est pas notée, et la conversation le dit
  assert.deepEqual(r.notes, ["Je n'ai pas noté « demain » (Date de livraison prévue), lu dans le document : ce n'est pas une date valable. Vous pouvez saisir la valeur dans la fiche."]);
});

test("assistant : un champ masqué par la créatrice n'est plus rempli, sauf les 12 d'origine (comme avant)", () => {
  const masque = liste.map((c) => (c.cle === "date_facture" || c.cle === "couleur" ? { ...c, actif: false } : c));
  const r = champsAppris({}, masque, [{ champ: "date_facture", valeur: "05/01/2027" }, { champ: "couleur", valeur: "Gris" }]);
  assert.deepEqual(r.ecrire, { couleur: "Gris" });
  // Sans la table : les 12 champs d'origine, acceptés comme avant
  assert.deepEqual(champsAppris({}, CHAMPS_SANS_TABLE, [{ champ: "offre", valeur: "A (100% Santé)" }]).ecrire, { offre: "A (100% Santé)" });
});

test("assistant : rien de secret n'entre dans le dossier", () => {
  const r = champsAppris({}, liste, [{ champ: "couleur", valeur: "mot de passe : abc" }, { champ: "montant_total", valeur: "mot de passe : abc" }]);
  assert.deepEqual(r, { ecrire: {}, notes: [], champs: {} });
});

test("conversation : les marques internes ne partent pas à l'assistant", () => {
  const vu = champsPourAssistant({ mutuelle: "M", historique_champs: [], saisies_opticien: {}, etape_suivie: { vus: [] }, vente: { choix: "pec" } });
  assert.deepEqual(vu, { mutuelle: "M", vente: { choix: "pec" } });
  assert.deepEqual(champsPourAssistant(null), {});
  // Une ligne par champ : clé, nom, ce que le champ attend, consigne de la créatrice
  const cles = clesPourAssistant(liste);
  assert.match(cles, /^- mutuelle · Mutuelle · texte · Le nom de la mutuelle du client/);
  assert.match(cles, /\n- offre · Offre · un choix parmi : A \(100% Santé\) \/ B \(libre\) · Offre A/);
  assert.match(cles, /\n- numero_facture · N° de facture · texte · .*Jamais le numéro de vente ni celui de la prise en charge\./);
  assert.match(cles, /\n- statut_commande · Statut de la commande · un choix parmi : À commander \/ Commandée \/ Reçue \/ Annulée/);
  assert.match(cles, /\n- montant_total · Total TTC · montant en euros/);
  // Pour un dossier lentilles : pas les champs des lunettes
  assert.doesNotMatch(clesPourAssistant(liste, "Lentilles"), /- offre ·/);
  assert.match(clesPourAssistant(liste, "Lentilles"), /- quantite_boites ·/);
});

test("assistant : un choix ou un montant écrit autrement est rapproché de ce que le champ attend", () => {
  const r = champsAppris({}, liste, [
    { champ: "offre", valeur: "B" },
    { champ: "transition", valeur: "oui" },
    { champ: "statut_commande", valeur: "commandée" },
    { champ: "montant_total", valeur: "350 EUR" },
    { champ: "part_mutuelle", valeur: "300 euros" },
  ]);
  assert.deepEqual(r.ecrire, { offre: "B (libre)", transition: "Oui", statut_commande: "Commandée", montant_total: "350", part_mutuelle: "300" });
  assert.deepEqual(r.notes, []);
  // L'écriture de la consigne du champ elle-même (« A (100 % Santé) ») et sans accent
  assert.deepEqual(champsAppris({}, liste, [{ champ: "offre", valeur: "a (100 % sante)" }]).ecrire, { offre: "A (100% Santé)" });
  // Le début d'un mot ne suffit pas : « C » ne vaut pas « Commandée »
  assert.equal(rapprocher(liste.find((c) => c.cle === "statut_commande")!, "C"), "C");
  assert.equal(rapprocher(liste.find((c) => c.cle === "statut_commande")!, "reçue"), "Reçue");
});

test("assistant : une valeur refusée est dite dans la conversation, avec les choix possibles", () => {
  const r = champsAppris({}, liste, [{ champ: "statut_commande", valeur: "en route" }, { champ: "montant_total", valeur: "trois cents" }], "dans votre message");
  assert.deepEqual(r.ecrire, {});
  assert.deepEqual(r.notes, [
    "Je n'ai pas noté « en route » (Statut de la commande), lu dans votre message : les choix possibles sont : À commander / Commandée / Reçue / Annulée. Vous pouvez saisir la valeur dans la fiche.",
    "Je n'ai pas noté « trois cents » (Total TTC), lu dans votre message : ce n'est pas un montant en euros valable. Vous pouvez saisir la valeur dans la fiche.",
  ]);
});

test("assistant sans document : ce n'est pas une lecture, la valeur saisie par l'opticien est gardée sans rien dire", () => {
  const avant = { montant_total: "300", saisies_opticien: { montant_total: { le: "2027-01-02T10:00:00Z", valeur: "300" } } };
  const r = champsAppris(avant, liste, [{ champ: "montant_total", valeur: "320" }, { champ: "mutuelle", valeur: "MUTUELLE FICTIVE" }],
    "par l'assistant", { garderSaisies: true, quand });
  assert.deepEqual(r.ecrire, { mutuelle: "MUTUELLE FICTIVE" });
  assert.deepEqual(r.notes, []);
  assert.equal(r.champs.montant_total, "300");
});

test("conversation : l'opticien peut changer n'importe quel champ par son message", () => {
  const com = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  assert.doesNotMatch(com, /que tu ne peux pas changer/);
  assert.doesNotMatch(com, /ne change pas par la conversation/);
  assert.match(com, /clesPourAssistant\(listeChamps, \(d\.type as string \| null\) \?\? null\)/);
});

test("branchements : la lecture d'un document et la conversation passent par champsAppris", () => {
  const run = readFileSync(new URL("../lib/agents/run.ts", import.meta.url), "utf8");
  assert.match(run, /const avecDocument = fichiers\.length > 0;/);
  // Champs relus juste avant d'écrire, écriture seulement si le dossier n'a pas bougé (lib/champs-ecriture.ts)
  assert.match(run, /ecrireSurChampsRelus\(db, ownerId, dossierId, \(champs\) =>/);
  assert.match(run, /champsAppris\(champs, listeChamps, \(output\.champs_dossier \?\? \[\]\) as ChampAppris\[\],\s+avecDocument \? "dans le document" : "par l'assistant", \{ garderSaisies: !avecDocument, documents \}\)/);
  // Les documents lus et leur date d'arrivée (maintenant pour un document qui arrive, la sienne pour un document du dossier)
  assert.match(run, /const documents = fichiers\.map\(\(f\) => \(\{ nom: f\.nom, le: f\.arriveLe \?\? arrivesMaintenant \}\)\);/);
  assert.match(run, /maj: Object\.keys\(lus\.ecrire\)\.length \? \{ champs: lus\.champs, resume \} : null/);
  assert.match(run, /texte: \[String\(output\.observation \?\? ""\), \.\.\.notes\]/);
  assert.doesNotMatch(run, /champs: champsLus/);
  const com = readFileSync(new URL("../lib/agents/commentaire.ts", import.meta.url), "utf8");
  assert.match(com, /ecrireSurChampsRelus\(db, ownerId, dossierId, \(champsFrais\) =>/);
  assert.match(com, /champsAppris\(champsFrais, listeChamps, r\.champs_a_modifier,\s+"dans votre message", \{ parOpticien: true \}\)/);
  assert.doesNotMatch(com, /update\(maj\)/);
  // Relancer un assistant sur les documents du dossier : chacun garde sa date d'arrivée (pas un fait nouveau à lui seul)
  assert.match(com, /from\("documents"\)\.select\("id, nom, type, chemin, created_at"\)/);
  assert.match(com, /arriveLe: doc\.created_at \?\? ""/);
  assert.match(com, /Champs : \$\{JSON\.stringify\(champsPourAssistant\(d\.champs\)\)\}/);
  const page = readFileSync(new URL("../app/espace/dossiers/[id]/page.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(page, /peut encore la remplacer/);
  assert.match(page, /sa lecture passe devant/);
  // Chaque case changée ou vidée : la valeur que l'opticien voyait part avec (« vu:<clé> »), et le serveur la donne à
  // appliquerSaisies avec les valeurs reprises qu'il recalcule lui-même (demandes et factures du dossier, même magasin)
  const fiche = readFileSync(new URL("../app/espace/dossiers/[id]/ChampsDossier.tsx", import.meta.url), "utf8");
  assert.match(fiche, /envoi\.set\(`vu:\$\{c\.cle\}`, departDe\(c\)\)/);
  assert.doesNotMatch(fiche, /envoi\.append\("efface"/);
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const enregistrer = actions.slice(actions.indexOf("export async function enregistrerChampsDossier"), actions.indexOf("export async function ajouterCommentaire"));
  assert.match(enregistrer, /form\.get\(`vu:\$\{c\.cle\}`\) \?\? form\.get\(`efface:\$\{c\.cle\}`\) \?\? ""\)\.slice\(0, 500\)/);
  assert.match(enregistrer, /from\("prises_en_charge"\)[^;]*\.eq\("dossier_id", id\)\.eq\("owner_id", user\.id\)/);
  assert.match(enregistrer, /from\("factures"\)[^;]*\.eq\("dossier_id", id\)\.eq\("owner_id", user\.id\)/);
  assert.match(enregistrer, /valeursReprises\(\{ champs: d\.champs, pecs: lp\?\.data \?\? \[\], factures: lf\?\.data \?\? \[\] \}, \[\.\.\.vus\.keys\(\)\]\)/);
  assert.match(enregistrer, /appliquerSaisies\(d\.champs, liste, saisie, new Date\(\), vus, reprises\)/);
  // Une leçon pour Miya seulement quand l'opticien corrige une valeur qu'il voyait, qui n'était pas la sienne et que
  // Miya avait écrite dans ce champ (pas une valeur seulement reprise de la demande)
  assert.match(enregistrer, /else if \(c\.avant && c\.refusee && c\.deMiya\) await corrigerMiya\(supabase, user\.id, id, c\.nom, valeurAffichee\(champ, c\.refusee\)/);
});

test("« Nouvelle vente » : ce que l'opticien y tape est sa saisie, comme dans la fiche", () => {
  const tapees = { mutuelle: "MUTUELLE A", numero_pec: "10001", monture: "MONTURE A", prix_monture: "120", transition: "Oui", couleur: "Gris" };
  // Nouveau dossier : chaque valeur tapée porte la marque de l'opticien, sans valeur refusée
  const marques = saisiesDeLaVente({}, { ...tapees, vente: { choix: "pec" } }, quand);
  assert.deepEqual(Object.keys(marques).sort(), Object.keys(tapees).sort());
  const dossier = { ...tapees, saisies_opticien: marques, vente: { choix: "pec" } };
  assert.deepEqual(saisieEnPlace(dossier, "mutuelle"), { le: quand.toISOString(), valeur: "MUTUELLE A" });
  // Un document lit une autre mutuelle : sa lecture passe devant, et Miya dit « vous aviez mis »
  const doc = champsAppris(dossier, liste, [{ champ: "mutuelle", valeur: "MUTUELLE Z" }], "dans le document", { quand: new Date("2027-01-05T11:00:00.000Z") });
  assert.equal(doc.champs.mutuelle, "MUTUELLE Z");
  assert.deepEqual(doc.notes, ["J'ai lu MUTUELLE Z dans le document, vous aviez mis MUTUELLE A : j'ai mis MUTUELLE Z. Si c'est une erreur, corrigez-le dans la fiche."]);
  // L'opticien change sa valeur de la vente dans la fiche : ce n'est pas une lecture corrigée
  const fiche = appliquerSaisies(dossier, liste, new Map([["mutuelle", "MUTUELLE B"]]), new Date("2027-01-05T12:00:00.000Z"),
    new Map([["mutuelle", "MUTUELLE A"]])).champs;
  assert.deepEqual(lecturesCorrigees(fiche, "mutuelle"), []);
  // Le robot relit sa valeur de la vente : elle passe devant, avec la phrase
  const relu = noterDansChamps(fiche, liste, "Lunettes", [{ cle: "mutuelle", valeur: "MUTUELLE A" }], { source: "dans le logiciel", quand: new Date("2027-01-05T13:00:00.000Z") });
  assert.equal(relu.champs.mutuelle, "MUTUELLE A");
  assert.match(noteConversation(relu.ecrits, liste, "dans le logiciel") ?? "", /Vous aviez mis MUTUELLE B pour « Mutuelle »/);
});

test("« Nouvelle vente » sur un dossier existant (changement de tâche) : les autres marques restent", () => {
  const avant = {
    mutuelle: "MUTUELLE A", monture: "MONTURE LUE",
    saisies_opticien: { verres: { le: "2027-01-02T10:00:00.000Z", valeur: "", refusees: ["VERRES LUS"] }, mutuelle: { le: "2027-01-02T10:00:00.000Z", valeur: "MUTUELLE A", refusees: ["MUTUELLE LUE"] } },
  };
  const marques = saisiesDeLaVente(avant, { mutuelle: "MUTUELLE A", monture: "MONTURE B", saisies_opticien: { piege: true } }, quand);
  // Valeur inchangée : sa marque d'avant reste telle quelle ; valeur changée : marquée, sans refuser la lecture remplacée
  assert.deepEqual(marques.mutuelle, avant.saisies_opticien.mutuelle);
  assert.deepEqual(marques.monture, { le: quand.toISOString(), valeur: "MONTURE B" });
  assert.deepEqual(marques.verres, avant.saisies_opticien.verres);
  assert.equal("piege" in marques, false);
  assert.equal("saisies_opticien" in marques, false);
  // Le code de la vente s'en sert, pour un nouveau dossier comme pour un changement de tâche
  const actions = readFileSync(new URL("../app/espace/actions.ts", import.meta.url), "utf8");
  const creer = actions.slice(actions.indexOf("async function creerVente"), actions.indexOf("async function changerTacheDuDossier"));
  assert.match(creer, /const listeChamps = \(await lireChampsDossier\(supabase\)\)\.champs;/);
  assert.match(creer, /const valeursTapees: Record<string, string> = venteAuFormat\(\{\}, \{[^;]*\.\.\.champsDepuisFiche\(fiche\),\s+\}, listeChamps\);/);
  assert.match(creer, /const saisiesVente = saisiesDeLaVente\(\{\}, valeursTapees, new Date\(\), listeChamps\);/);
  assert.match(creer, /changerTacheDuDossier\([^;]*liste: listeChamps \}\);/);
  assert.match(creer, /\.\.\.valeursTapees,\s+\.\.\.\(Object\.keys\(saisiesVente\)\.length \? \{ \[CLE_SAISIES\]: saisiesVente \} : \{\}\),/);
  const changer = actions.slice(actions.indexOf("async function changerTacheDuDossier"), actions.indexOf("async function enTeteSansEnvoi"));
  assert.match(changer, /const valeursVente = venteAuFormat\(avant, tapees, nouvelle\.liste\);/);
  assert.match(changer, /const saisies = saisiesDeLaVente\(avant, valeursVente, new Date\(maintenant\), nouvelle\.liste\);/);
  assert.match(changer, /\.\.\.garde, \.\.\.valeursVente,\s+\.\.\.\(Object\.keys\(saisies\)\.length \? \{ \[CLE_SAISIES\]: saisies \} : \{\}\),/);
  assert.equal(saisieOpticien({ ...avant, saisies_opticien: marques, monture: "MONTURE B" }, "monture")?.valeur, "MONTURE B");
});
