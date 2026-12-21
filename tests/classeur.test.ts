import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { feuillesDuClasseur, lignesDeFeuille } from "../lib/classeur";
import { extraireLignes, identificationDepuis, reperColonnes } from "../lib/grilles";

/** Archive ZIP minimale (sans contrôle CRC, que la lecture n'utilise pas). */
function zip(fichiers: Record<string, string>, compresser = true): Uint8Array {
  const locaux: Buffer[] = [], central: Buffer[] = [];
  let decalage = 0;
  for (const [nom, contenu] of Object.entries(fichiers)) {
    const brut = Buffer.from(contenu, "utf8"), donnees = compresser ? deflateRawSync(brut) : brut, n = Buffer.from(nom);
    const l = Buffer.alloc(30);
    l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(compresser ? 8 : 0, 8); l.writeUInt32LE(donnees.length, 18); l.writeUInt32LE(brut.length, 22); l.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(compresser ? 8 : 0, 10); c.writeUInt32LE(donnees.length, 20); c.writeUInt32LE(brut.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(decalage, 42);
    locaux.push(l, n, donnees); central.push(c, n);
    decalage += 30 + n.length + donnees.length;
  }
  const tailleCentral = central.reduce((s, b) => s + b.length, 0);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0); fin.writeUInt16LE(Object.keys(fichiers).length, 8); fin.writeUInt16LE(Object.keys(fichiers).length, 10);
  fin.writeUInt32LE(tailleCentral, 12); fin.writeUInt32LE(decalage, 16);
  return new Uint8Array(Buffer.concat([...locaux, ...central, fin]));
}
const inflate = async (d: Uint8Array) => new Uint8Array(inflateRawSync(d));

const CLASSEUR = {
  "xl/workbook.xml": `<?xml version="1.0"?><workbook xmlns:r="x"><sheets>
    <sheet name="Unifocaux &amp; suppléments" sheetId="1" r:id="rId1"/><sheet name="Cachée" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Progressifs" sheetId="3" r:id="rId3"/>
  </sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Target="/xl/worksheets/sheet3.xml"/></Relationships>`,
  "xl/sharedStrings.xml": `<sst><si><t>Libellé</t></si><si><t>Prix de vente TTC par verre</t></si><si><r><t>Unifocal </t></r><r><t xml:space="preserve">1.5 durci</t></r><rPh><t>ignorer</t></rPh></si><si><t>Verre &quot;Confort&quot;</t></si></sst>`,
  "xl/worksheets/sheet1.xml": `<worksheet><sheetData>
    <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
    <row r="2"/>
    <row r="3"><c r="A3" t="s"><v>2</v></c><c r="B3" t="b"><v>1</v></c><c r="C3"><v>45.900000000000006</v></c></row>
    <row r="4"><c r="A4" t="s"><v>3</v></c><c r="C4" t="inlineStr"><is><t>1 250,00 €</t></is></c><c r="D4" t="e"><v>#N/A</v></c></row>
  </sheetData></worksheet>`,
  "xl/worksheets/sheet2.xml": `<worksheet><sheetData><row r="1"><c r="A1" t="str"><v>secret</v></c></row></sheetData></worksheet>`,
  "xl/worksheets/sheet3.xml": `<worksheet><sheetData><row r="5"><c r="B5" t="str"><v>Progressif</v></c><c r="AB5"><v>120</v></c></row></sheetData></worksheet>`,
};

test("un classeur Excel est lu feuille par feuille, sans la feuille masquée", async () => {
  for (const compresser of [true, false]) {
    const feuilles = await feuillesDuClasseur(zip(CLASSEUR, compresser), inflate);
    assert.deepEqual(feuilles.map((f) => f.nom), ["Unifocaux & suppléments", "Progressifs"]);
    assert.deepEqual(feuilles[0].lignes, [
      ["Libellé", "", "Prix de vente TTC par verre"],
      ["Unifocal 1.5 durci", "Oui", "45.9"],
      ["Verre \"Confort\"", "", "1 250,00 €", "#N/A"],
    ]);
    assert.deepEqual(feuilles[0].rangs, [1, 3, 4]);
    assert.equal(feuilles[1].lignes[0][1], "Progressif");
    assert.equal(feuilles[1].lignes[0][27], "120");
    assert.deepEqual(feuilles[1].rangs, [5]);
  }
});

test("les montants d'une feuille suivent le même chemin qu'un CSV", async () => {
  const [f] = await feuillesDuClasseur(zip(CLASSEUR), inflate);
  const r = reperColonnes(f.lignes);
  const lignes = extraireLignes(f.lignes, r, { ...identificationDepuis(r), panier: "A", type: "Unifocaux" });
  assert.deepEqual(lignes.map((l) => [l.libelle, l.prix]), [["Unifocal 1.5 durci", "45,90"], ["Verre \"Confort\"", "1250,00"]]);
});

test("un fichier qui n'est pas un classeur est refusé", async () => {
  await assert.rejects(feuillesDuClasseur(new Uint8Array(Buffer.from("Libellé;Prix\nA;1")), inflate));
  await assert.rejects(feuillesDuClasseur(zip({ "word/document.xml": "<w/>" }), inflate));
});

test("une feuille sans numéros de ligne ni de cellule garde l'ordre", () => {
  const { lignes, rangs } = lignesDeFeuille(`<sheetData><row><c t="str"><v>A</v></c><c><v>2</v></c></row><row><c t="str"><v>B &lt;1&gt;</v></c></row></sheetData>`, []);
  assert.deepEqual(lignes, [["A", "2"], ["B <1>"]]);
  assert.deepEqual(rangs, [1, 2]);
});
