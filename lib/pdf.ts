// Génère un PDF propre à partir d'un résultat d'agent (devis, demande de PEC, facture, commande…).
// Ces PDF sont rangés dans le dossier client puis déposés dans le logiciel de l'opticien.
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";

const MARGE = 50;
const LARGEUR = 595.28; // A4
const HAUTEUR = 841.89;

// Les polices standard PDF ne couvrent que WinAnsi : on retire le reste (émojis…)
const propre = (s: string) =>
  s.replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/[^\x20-\x7E\xA0-\xFF€\n]/g, "");

const joli = (k: string) => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
const IGNORES = new Set(["supervision", "client_dossier", "observation"]);

export async function genererPdf(opts: {
  titre: string;
  magasin: Record<string, unknown> | null;
  donnees: Record<string, unknown>;
}): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const normal = await doc.embedFont(StandardFonts.Helvetica);
  const gras = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage = doc.addPage([LARGEUR, HAUTEUR]);
  let y = HAUTEUR - MARGE;

  const ligne = (texte: string, police: PDFFont = normal, taille = 10, retrait = 0) => {
    const max = LARGEUR - 2 * MARGE - retrait;
    for (const para of propre(texte).split("\n")) {
      let courant = "";
      for (const mot of para.split(" ")) {
        const essai = courant ? `${courant} ${mot}` : mot;
        if (police.widthOfTextAtSize(essai, taille) > max && courant) {
          ecrire(courant); courant = mot;
        } else courant = essai;
      }
      ecrire(courant);
    }
    function ecrire(t: string) {
      if (y < MARGE + taille) { page = doc.addPage([LARGEUR, HAUTEUR]); y = HAUTEUR - MARGE; }
      page.drawText(t, { x: MARGE + retrait, y, size: taille, font: police, color: rgb(0.1, 0.12, 0.18) });
      y -= taille + 4;
    }
  };

  // En-tête magasin
  const m = opts.magasin ?? {};
  ligne(String(m.nom ?? ""), gras, 14);
  ligne([m.adresse, m.telephone, m.email].filter(Boolean).join(" - "), normal, 9);
  ligne([m.siret && `SIRET ${m.siret}`, m.numero_adeli && `ADELI/RPPS ${m.numero_adeli}`, m.finess && `FINESS ${m.finess}`]
    .filter(Boolean).join(" - "), normal, 9);
  y -= 10;
  ligne(opts.titre, gras, 16);
  ligne(`Établi le ${new Date().toLocaleDateString("fr-FR")}`, normal, 9);
  y -= 8;

  const valeur = (v: unknown, retrait: number) => {
    if (v === null || v === undefined || v === "") return ligne("-", normal, 10, retrait);
    if (typeof v === "boolean") return ligne(v ? "Oui" : "Non", normal, 10, retrait);
    if (typeof v !== "object") return ligne(String(v), normal, 10, retrait);
    if (Array.isArray(v)) {
      v.forEach((x, i) => {
        if (x && typeof x === "object") {
          ligne(`${i + 1}. ${Object.entries(x).map(([k, val]) => `${joli(k)} : ${val ?? "-"}`).join(" | ")}`, normal, 9, retrait);
        } else ligne(`- ${String(x)}`, normal, 10, retrait);
      });
      return;
    }
    for (const [k, val] of Object.entries(v)) {
      if (val && typeof val === "object") { ligne(joli(k), gras, 10, retrait); valeur(val, retrait + 12); }
      else ligne(`${joli(k)} : ${val ?? "-"}`, normal, 10, retrait);
    }
  };

  for (const [k, v] of Object.entries(opts.donnees)) {
    if (IGNORES.has(k)) continue;
    y -= 4;
    ligne(joli(k), gras, 11);
    valeur(v, 10);
  }

  if (m.mentions_facture) { y -= 10; ligne(String(m.mentions_facture), normal, 8); }
  return Buffer.from(await doc.save());
}
