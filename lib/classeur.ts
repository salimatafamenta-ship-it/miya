// Lecture d'un classeur Excel récent (.xlsx) sans dépendance : un .xlsx est une archive ZIP de fichiers XML.
// Module pur : la décompression est fournie par l'appelant (navigateur : DecompressionStream ; tests : zlib).
// Seules les valeurs des cellules sont lues (texte tel qu'affiché pour les textes, nombre brut pour les nombres) ;
// formules, mises en forme et images sont ignorées. L'ancien format .xls n'est pas lu.

export type Feuille = {
  nom: string;
  /** Lignes non vides de la feuille, cellule par cellule. */
  lignes: string[][];
  /** Numéro de ligne Excel de chaque ligne gardée (pour « Feuille X, ligne 12 »). */
  rangs: number[];
};
export type Decompresser = (donnees: Uint8Array) => Promise<Uint8Array>;

const LIGNES_MAX = 5000, COLONNES_MAX = 60, FEUILLES_MAX = 30;

/** Fichiers de l'archive ZIP (répertoire central), sans les décompresser. */
function entreesZip(o: Uint8Array): Map<string, { methode: number; debut: number; taille: number }> {
  const v = new DataView(o.buffer, o.byteOffset, o.byteLength);
  let fin = -1;
  for (let i = o.length - 22; i >= Math.max(0, o.length - 22 - 65_535); i--) if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error("archive illisible");
  const nombre = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const entrees = new Map<string, { methode: number; debut: number; taille: number }>();
  const texte = new TextDecoder();
  for (let k = 0; k < nombre; k++) {
    if (p + 46 > o.length || v.getUint32(p, true) !== 0x02014b50) throw new Error("archive illisible");
    const methode = v.getUint16(p + 10, true), taille = v.getUint32(p + 20, true);
    const n = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true), commentaire = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nom = texte.decode(o.subarray(p + 46, p + 46 + n));
    if (local + 30 > o.length || v.getUint32(local, true) !== 0x04034b50) throw new Error("archive illisible");
    const debut = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    entrees.set(nom.replace(/^\/+/, ""), { methode, debut, taille });
    p += 46 + n + extra + commentaire;
  }
  return entrees;
}

const ENTITES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decoder = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITES[e.toLowerCase()]);
const attribut = (balise: string, nom: string) => decoder(new RegExp(`\\s${nom}="([^"]*)"`).exec(balise)?.[1] ?? "");
/** Texte d'un élément riche (<si>, <is>) : les morceaux <t>, sans les annotations phonétiques. */
const texteRiche = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)].map((m) => decoder(m[1] ?? "")).join("");
/** « AB » → 27 (colonnes numérotées à partir de 0). */
const colonne = (ref: string) => [...ref.replace(/\d+$/, "").toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

/** Un nombre tel qu'Excel le stocke, sans les décimales parasites des calculs (45.900000000000006 → 45.9). */
function nombre(v: string): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return String(Math.round(n * 1e6) / 1e6);
}

/** Cellules d'une feuille, à partir de son XML et des textes partagés du classeur. */
export function lignesDeFeuille(xml: string, partages: string[]): { lignes: string[][]; rangs: number[] } {
  const lignes: string[][] = [], rangs: number[] = [];
  let rangAuto = 0;
  for (const m of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    if (lignes.length >= LIGNES_MAX) break;
    const r = Number(attribut(m[1], "r")) || rangAuto + 1;
    rangAuto = r;
    const ligne: string[] = [];
    let colAuto = -1;
    for (const c of (m[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attribut(c[1], "r");
      const i = ref ? colonne(ref) : colAuto + 1;
      colAuto = i;
      if (i < 0 || i >= COLONNES_MAX) continue;
      const type = attribut(c[1], "t"), corps = c[2] ?? "";
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(corps)?.[1];
      let valeur = "";
      if (type === "s") valeur = partages[Number(v)] ?? "";
      else if (type === "inlineStr") valeur = texteRiche(/<is\b[^>]*>([\s\S]*?)<\/is>/.exec(corps)?.[1] ?? "");
      else if (type === "str" || type === "e") valeur = decoder(v ?? "");
      else if (type === "b") valeur = v === "1" ? "Oui" : v === "0" ? "Non" : "";
      else if (v !== undefined) valeur = nombre(decoder(v));
      while (ligne.length < i) ligne.push("");
      ligne[i] = valeur.replace(/\s+/g, " ").trim();
    }
    if (ligne.some(Boolean)) { lignes.push(ligne); rangs.push(r); }
  }
  return { lignes, rangs };
}

/** Feuilles d'un classeur .xlsx, dans l'ordre du classeur. Lève une erreur si le fichier n'est pas un classeur lisible. */
export async function feuillesDuClasseur(octets: Uint8Array, decompresser: Decompresser): Promise<Feuille[]> {
  const entrees = entreesZip(octets);
  const lire = async (chemin: string): Promise<string | null> => {
    const e = entrees.get(chemin.replace(/^\/+/, ""));
    if (!e) return null;
    const brut = octets.subarray(e.debut, e.debut + e.taille);
    if (e.methode === 0) return new TextDecoder().decode(brut);
    if (e.methode === 8) return new TextDecoder().decode(await decompresser(brut));
    throw new Error("compression inconnue");
  };
  const classeur = await lire("xl/workbook.xml");
  if (!classeur) throw new Error("pas un classeur");
  const liens = new Map<string, string>();
  for (const m of ((await lire("xl/_rels/workbook.xml.rels")) ?? "").matchAll(/<Relationship\b[^>]*>/g)) liens.set(attribut(m[0], "Id"), attribut(m[0], "Target"));
  const partages = [...((await lire("xl/sharedStrings.xml")) ?? "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => texteRiche(m[1] ?? ""));
  const feuilles: Feuille[] = [];
  for (const m of [...classeur.matchAll(/<sheet\b[^>]*>/g)].slice(0, FEUILLES_MAX)) {
    if (attribut(m[0], "state") === "hidden" || attribut(m[0], "state") === "veryHidden") continue;
    const cible = liens.get(attribut(m[0], "r:id"));
    if (!cible) continue;
    const chemin = cible.startsWith("/") ? cible.slice(1) : `xl/${cible.replace(/^\.\//, "")}`;
    const xml = await lire(chemin);
    if (xml === null) continue;
    feuilles.push({ nom: attribut(m[0], "name") || `Feuille ${feuilles.length + 1}`, ...lignesDeFeuille(xml, partages) });
  }
  return feuilles;
}
