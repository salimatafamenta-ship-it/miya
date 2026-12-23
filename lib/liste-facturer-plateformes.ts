// « À facturer sur les plateformes » : les factures faites dans le logiciel du magasin que l'opticien doit encore
// facturer lui-même sur le site d'une plateforme (Mercer Pro Santé refuse la facturation depuis le Chrome piloté par
// Miya). Une liste à l'écran, un PDF à imprimer (un bloc par plateforme, une case « Fait » à cocher sur papier).
// Fonctions pures, sans lecture de base (testées dans tests/liste-facturer-plateformes.test.ts) ; la lecture est dans
// lib/liste-facturer-plateformes-serveur.ts.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { clientDuTitre, plateformeAFacturer } from "./facture-logiciel";
import { memePlateforme, motsCles, surSiteDeLaPlateforme } from "./facturation-portail";
import { naissanceDuDossier } from "./vente-conversation";

const objet = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const texte = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Une facture lue en base (table `factures`), avec son dossier. */
export type FactureLue = {
  id: string; dossier_id: string | null; numero: string; statut: string; date_emission?: string | null;
  montant_ttc?: number | string | null; part_mutuelle?: number | string | null; client_nom?: string | null; details?: unknown;
};
export type DossierLu = { id: string; titre: string; champs?: unknown };

/** Une ligne de la liste : ce que l'opticien saisit sur le portail. Une valeur inconnue reste vide. */
export type LigneAFacturer = {
  factureId: string; dossierId: string; client: string; naissance: string; accord: string;
  /** AAAA-MM-JJ */ delivrance: string; numero: string; montant: number | null;
};
export type GroupeAFacturer = { plateforme: string; lignes: LigneAFacturer[] };

const nombre = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : Number.NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Les factures à facturer par l'opticien sur une plateforme (étape 1 faite, étape 2 à faire), regroupées par
 * plateforme (ordre alphabétique), les plus anciennes d'abord dans chaque groupe. Deux noms du même portail
 * (« Ociane » saisi à la main, « Ociane Matmut » du catalogue ; « Mercer », « Mercer Pro Santé ») font un seul groupe,
 * sous le nom le plus long. Montant : celui pris en charge relevé pour le portail, sinon la part mutuelle de la
 * facture ; jamais le montant TTC (ce n'est pas ce que la plateforme paie). Une facture sans dossier n'est pas listée.
 */
export function groupesAFacturer(factures: readonly FactureLue[], dossiers: readonly DossierLu[]): GroupeAFacturer[] {
  const parId = new Map(dossiers.map((d) => [d.id, d]));
  const groupes = new Map<string, GroupeAFacturer & { noms: string[] }>();
  for (const f of factures) {
    const plateforme = plateformeAFacturer(f);
    if (!plateforme || !f.dossier_id) continue;
    const dossier = parId.get(f.dossier_id);
    if (!dossier) continue;
    const portail = objet(objet(f.details).portail);
    const ligne: LigneAFacturer = {
      factureId: f.id, dossierId: f.dossier_id,
      client: clientDuTitre(dossier.titre || texte(f.client_nom)) || texte(f.client_nom),
      naissance: naissanceDuDossier(dossier.champs),
      accord: texte(portail.accord),
      delivrance: texte(portail.date_delivrance) || texte(f.date_emission),
      numero: f.numero,
      montant: nombre(portail.montant) ?? nombre(f.part_mutuelle),
    };
    const cle = plateforme.toLocaleLowerCase("fr");
    const g = groupes.get(cle) ?? [...groupes.values()].find((x) => x.noms.some((n) => memePlateforme(n, plateforme)))
      ?? { plateforme, lignes: [], noms: [] };
    if (!g.noms.includes(plateforme)) g.noms.push(plateforme);
    if (plateforme.length > g.plateforme.length) g.plateforme = plateforme;
    g.lignes.push(ligne);
    groupes.set(cle, g);
  }
  return [...new Set(groupes.values())]
    .map(({ noms: _noms, ...g }) => ({ ...g, lignes: g.lignes.sort((a, b) => a.delivrance.localeCompare(b.delivrance) || a.client.localeCompare(b.client, "fr")) }))
    .sort((a, b) => a.plateforme.localeCompare(b.plateforme, "fr"));
}

/** Nombre de dossiers (pas de factures) en attente : pour la pastille de la barre latérale. */
export const nombreDossiersAFacturer = (groupes: readonly GroupeAFacturer[]) =>
  new Set(groupes.flatMap((g) => g.lignes.map((l) => l.dossierId))).size;

/** Un accès du magasin, sans identifiant ni mot de passe. */
export type AccesSite = { nom?: string | null; url?: string | null; type?: string | null };

/**
 * L'adresse du site de la plateforme, prise dans les accès du magasin (jamais d'identifiant). Par ordre de préférence :
 * l'accès qui porte son nom (« OCIANE MATMUT » pour « Ociane Matmut » ou « Ociane »), puis celui dont le nom ou
 * l'adresse contient tous ses mots (le portail d'Ociane plutôt que celui de la mutuelle Matmut), enfin le premier dont
 * le nom ou l'adresse la nomme. Ainsi une page interne du portail (changement de mot de passe) enregistrée sous le nom
 * de son adresse ne passe pas avant l'accueil enregistré sous le nom du portail. Seulement une adresse http(s) ;
 * sinon null (pas de bouton).
 */
export function adressePlateforme(plateforme: string, acces: readonly AccesSite[]): string | null {
  const regle = { par: "opticien" as const, plateforme, noms: [plateforme] };
  const cles = motsCles(plateforme);
  const lieu = (a: AccesSite, url: string) => {
    let hote = "";
    try { hote = new URL(url).hostname.toLowerCase(); } catch { /* adresse déjà vérifiée */ }
    return `${texte(a.nom)} ${hote}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
  };
  const candidats: { a: AccesSite; url: string }[] = [];
  for (const a of acces) {
    const url = texte(a.url);
    if (!/^https?:\/\//i.test(url)) continue;
    try { new URL(url); } catch { continue; }
    if (surSiteDeLaPlateforme({ nom: a.nom, url, type: a.type }, null, regle)) candidats.push({ a, url });
  }
  return (candidats.find((c) => memePlateforme(c.a.nom, plateforme))
    ?? candidats.find((c) => cles.length > 0 && cles.every((k) => lieu(c.a, c.url).includes(k)))
    ?? candidats[0])?.url ?? null;
}

/** JJ/MM/AAAA, ou "" */
export const dateFr = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};
/** « 1 234,50 € », sans espace insécable étroit (illisible pour les polices du PDF). */
export const montantFr = (n: number | null) => {
  if (n == null) return "";
  const [ent, dec] = n.toFixed(2).split(".");
  return `${ent.replace(/\B(?=(\d{3})+(?!\d))/g, " ")},${dec} €`;
};

// ---------------------------------------------------------------------------
// PDF A4 (pdf-lib, polices standard)
// ---------------------------------------------------------------------------
const LARGEUR = 595.28, HAUTEUR = 841.89, MARGE = 36;
const NOIR = rgb(0.1, 0.1, 0.09), GRIS = rgb(0.42, 0.4, 0.37), TRAIT = rgb(0.78, 0.76, 0.72), FOND = rgb(0.95, 0.94, 0.91);

/** Les colonnes du tableau, en points (somme = largeur utile). */
export const COLONNES_PDF = [
  { titre: "Client", largeur: 140 }, { titre: "Naissance", largeur: 62 }, { titre: "N° d'accord", largeur: 88 },
  { titre: "Délivrance", largeur: 62 }, { titre: "N° facture", largeur: 70 }, { titre: "Montant", largeur: 64 }, { titre: "Fait", largeur: 37.28 },
] as const;

// Les polices standard ne couvrent que WinAnsi (ASCII, Latin-1, et € Œ œ Š š Ÿ Ž ž) : une autre lettre accentuée perd
// son accent (« Ł » devient « L »), jamais la lettre ; un signe inconnu est retiré.
const WINANSI = /^[\x20-\x7E\xA0-\xFF€ŒœŠšŸŽž]$/;
const LETTRES: Record<string, string> = { Ł: "L", ł: "l", Đ: "D", đ: "d", Ħ: "H", ħ: "h", ı: "i", Ŀ: "L", ŀ: "l", ŉ: "n", Ŧ: "T", ŧ: "t", ẞ: "SS" };
export function propre(s: string): string {
  const t = s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[\u202f\u00a0]/g, " ").replace(/…/g, "...");
  return [...t].map((c) => {
    if (WINANSI.test(c)) return c;
    if (LETTRES[c]) return LETTRES[c];
    const base = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return [...base].every((x) => WINANSI.test(x)) ? base : "";
  }).join("");
}

/**
 * Le texte d'une cellule, sans jamais rien couper : à la taille donnée s'il tient, sinon en plus petit (jusqu'à 7 pt),
 * sinon sur plusieurs lignes (aux espaces si possible). Un n° d'accord ou de facture reste entier, à recopier sur le portail.
 */
export function lignesCellule(t: string, police: PDFFont, taille: number, largeur: number): { taille: number; lignes: string[] } {
  const s = propre(t);
  for (let z = taille; z >= 7; z -= 0.5) if (police.widthOfTextAtSize(s, z) <= largeur) return { taille: z, lignes: [s] };
  const lignes: string[] = [];
  let ligne = "";
  for (const mot of s.split(/(?<= )/)) {
    for (const c of police.widthOfTextAtSize(mot, 7) <= largeur ? [mot] : [...mot]) {
      if (ligne && police.widthOfTextAtSize(ligne + c, 7) > largeur) { lignes.push(ligne.trimEnd()); ligne = c.trimStart(); } else ligne += c;
    }
  }
  if (ligne.trim()) lignes.push(ligne.trimEnd());
  return { taille: 7, lignes };
}

/**
 * Le PDF de la liste : nom du magasin, date, un bloc par plateforme avec les colonnes de l'écran et une case
 * « Fait » vide, plusieurs pages si besoin (l'en-tête du tableau est répété), « Page x / n » en bas.
 */
export async function pdfAFacturer(o: { magasin: string; date: string; groupes: readonly GroupeAFacturer[] }): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`À facturer sur les plateformes - ${dateFr(o.date)}`);
  doc.setCreator("Miya");
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([LARGEUR, HAUTEUR]);
  let y = HAUTEUR - MARGE;
  const ecrire = (t: string, x: number, taille: number, police = normal, couleur = NOIR) =>
    page.drawText(propre(t), { x, y, size: taille, font: police, color: couleur });
  const nouvellePage = () => { page = doc.addPage([LARGEUR, HAUTEUR]); y = HAUTEUR - MARGE; };

  // En-tête du document
  ecrire(o.magasin || "Mon magasin", MARGE, 14, gras);
  y -= 22;
  ecrire("À facturer sur les plateformes", MARGE, 18, gras);
  y -= 16;
  const total = o.groupes.reduce((s, g) => s + g.lignes.length, 0);
  ecrire(`Liste du ${dateFr(o.date)} · ${total} facture${total > 1 ? "s" : ""} à facturer par vous sur le site de la plateforme. Cochez « Fait » au fur et à mesure.`, MARGE, 9, normal, GRIS);
  y -= 22;

  const HAUT_LIGNE = 20, INTERLIGNE = 8.5;
  const entete = () => {
    page.drawRectangle({ x: MARGE, y: y - 6, width: LARGEUR - 2 * MARGE, height: HAUT_LIGNE, color: FOND });
    let x = MARGE;
    for (const c of COLONNES_PDF) { ecrire(c.titre, x + 4, 8.5, gras); x += c.largeur; }
    y -= HAUT_LIGNE;
  };

  if (!o.groupes.length) ecrire("Aucune facture à facturer sur une plateforme.", MARGE, 11);
  for (const g of o.groupes) {
    // Titre du bloc + en-tête + au moins une ligne sur la même page
    if (y < MARGE + 30 + 2 * HAUT_LIGNE + 20) nouvellePage();
    y -= 6;
    ecrire(`${g.plateforme} · ${g.lignes.length} facture${g.lignes.length > 1 ? "s" : ""}`, MARGE, 12, gras);
    y -= 18;
    entete();
    for (const l of g.lignes) {
      const valeurs = [l.client, dateFr(l.naissance), l.accord, dateFr(l.delivrance), l.numero, montantFr(l.montant)];
      const cellules = valeurs.map((v, i) => lignesCellule(v || "-", i === 0 ? gras : normal, 9, COLONNES_PDF[i].largeur - 8));
      const enPlus = (Math.max(...cellules.map((c) => c.lignes.length)) - 1) * INTERLIGNE;
      if (y - enPlus < MARGE + 30) { nouvellePage(); ecrire(`${g.plateforme} (suite)`, MARGE, 10, gras); y -= 16; entete(); }
      let x = MARGE;
      cellules.forEach((c, i) => {
        c.lignes.forEach((t, k) => page.drawText(t, { x: x + 4, y: y - k * INTERLIGNE, size: c.taille, font: i === 0 ? gras : normal, color: valeurs[i] ? NOIR : GRIS }));
        x += COLONNES_PDF[i].largeur;
      });
      // Case « Fait » à cocher sur papier
      page.drawRectangle({ x: x + 12, y: y - 2, width: 11, height: 11, borderColor: NOIR, borderWidth: 0.8 });
      page.drawLine({ start: { x: MARGE, y: y - 7 - enPlus }, end: { x: LARGEUR - MARGE, y: y - 7 - enPlus }, thickness: 0.5, color: TRAIT });
      y -= HAUT_LIGNE + enPlus;
    }
    y -= 12;
  }

  const pages = doc.getPages();
  pages.forEach((p, i) => p.drawText(propre(`${o.magasin} · À facturer sur les plateformes · ${dateFr(o.date)} · Page ${i + 1} / ${pages.length}`),
    { x: MARGE, y: MARGE / 2, size: 8, font: normal, color: GRIS }));
  return doc.save();
}
