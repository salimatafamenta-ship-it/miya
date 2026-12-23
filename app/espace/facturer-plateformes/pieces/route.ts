import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { lireChaine } from "@/lib/facturer-chaine-serveur";
import { propre } from "@/lib/liste-facturer-plateformes";
import { majuscules } from "@/lib/nom-document";

const A4 = [595.28, 841.89] as const, MARGE = 28;
const texte = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/**
 * « Toutes les pièces dans un seul PDF » (fiche du portail, « Présentation des pièces ») : les pièces de la ligne,
 * dans l'ordre de la fiche, réunies en un PDF à déposer (pages des PDF recopiées, photos JPEG ou PNG posées sur une
 * page A4). Une pièce absente ou dans un autre format est nommée sur une dernière page. Généré à la demande, jamais
 * rangé. Documents du magasin connecté seulement (les mêmes que ceux de la liste).
 */
export async function GET(req: Request) {
  const factureId = new URL(req.url).searchParams.get("facture") ?? "";
  if (!z.uuid().safeParse(factureId).success) return texte("Facture invalide.", 400);
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return new Response(null, { status: 401 });
  const chaine = await lireChaine(supabase, auth.user.id);
  if (!chaine) return texte("La liste n’a pas pu être lue. Réessayez dans un instant.", 503);
  const ligne = chaine.blocs.flatMap((b) => b.lignes).find((l) => l.factureId === factureId);
  if (!ligne) return texte("Cette facture n’est plus à facturer sur une plateforme.", 404);

  const sortie = await PDFDocument.create();
  sortie.setTitle(propre(`Pièces ${ligne.client} facture ${ligne.numero}`));
  sortie.setCreator("Miya");
  const absentes: string[] = [];
  for (const p of ligne.pieces) {
    if (!p.document) { absentes.push(`${p.libelle} : pas dans Miya`); continue; }
    try {
      const { data, error } = await supabase.storage.from("documents").download(p.document.chemin);
      if (error || !data) { absentes.push(`${p.libelle} : fichier indisponible`); continue; }
      const octets = new Uint8Array(await data.arrayBuffer());
      const debut = String.fromCharCode(...octets.slice(0, 4));
      if (debut === "%PDF") {
        const source = await PDFDocument.load(octets, { ignoreEncryption: true });
        for (const page of await sortie.copyPages(source, source.getPageIndices())) sortie.addPage(page);
      } else if ((octets[0] === 0xff && octets[1] === 0xd8) || debut === "\x89PNG") {
        const image = octets[0] === 0xff ? await sortie.embedJpg(octets) : await sortie.embedPng(octets);
        const page = sortie.addPage([...A4]);
        const echelle = Math.min((A4[0] - 2 * MARGE) / image.width, (A4[1] - 2 * MARGE) / image.height, 1);
        const l = image.width * echelle, h = image.height * echelle;
        page.drawImage(image, { x: (A4[0] - l) / 2, y: (A4[1] - h) / 2, width: l, height: h });
      } else absentes.push(`${p.libelle} : « ${p.document.nom} » n’est ni un PDF ni une photo JPEG ou PNG, à déposer à part`);
    } catch { absentes.push(`${p.libelle} : « ${p.document.nom} » n’a pas pu être ajouté, à déposer à part`); }
  }
  if (absentes.length || !sortie.getPageCount()) {
    const page = sortie.addPage([...A4]);
    const police = await sortie.embedFont(StandardFonts.Helvetica);
    const gras = await sortie.embedFont(StandardFonts.HelveticaBold);
    let y = A4[1] - 60;
    page.drawText(propre(`${ligne.client} · facture n°${ligne.numero}`), { x: 48, y, size: 13, font: gras, color: rgb(0.1, 0.1, 0.09) });
    y -= 24;
    page.drawText(propre("Pièces absentes de ce PDF :"), { x: 48, y, size: 11, font: police, color: rgb(0.1, 0.1, 0.09) });
    for (const a of absentes) { y -= 18; page.drawText(propre(`- ${a}`).slice(0, 110), { x: 56, y, size: 10, font: police, color: rgb(0.1, 0.1, 0.09) }); }
  }
  const nom = `${majuscules(ligne.client) || "CLIENT"} PIECES FACTURE ${majuscules(ligne.numero)}.pdf`;
  return new Response(Buffer.from(await sortie.save()), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${nom.replace(/"/g, "")}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
