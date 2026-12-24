import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { lireChaine } from "@/lib/facturer-chaine-serveur";
import { propre } from "@/lib/liste-facturer-plateformes";
import { majuscules } from "@/lib/nom-document";

const A4 = [595.28, 841.89] as const, MARGE = 28;
const texte = (message: string, status: number) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

/** L'en-tête qui dit les pièces restées hors du PDF (libellés encodés, séparés par « | ») : l'écran l'affiche. */
const ENTETE_PIECES_A_PART = "X-Pieces-A-Part"; // lu par ListeChaine.tsx (Chaine, PDF unique)

/**
 * « Toutes les pièces dans un seul PDF » (fiche du portail, « Présentation des pièces ») : les pièces de la ligne,
 * dans l'ordre de la fiche, réunies en un PDF à déposer (pages des PDF recopiées, photos JPEG ou PNG posées sur une
 * page A4). Ce fichier est déposé tel quel chez la mutuelle : il ne contient que les pièces, jamais de page de Miya.
 * Une pièce absente, à trouver par vous, encore lue par Miya ou dans un autre format est dite dans l'en-tête ENTETE_PIECES_A_PART (la
 * fenêtre l'écrit à l'écran). Aucune pièce n'entre dans le PDF : pas de fichier, un message. Généré à la demande,
 * jamais rangé. Documents du magasin connecté seulement (les mêmes que ceux de la liste).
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
    // Une pièce que Miya lit encore (document douteux) n'entre pas dans le fichier à déposer
    if (!p.document || p.douteux) { absentes.push(`${p.libelle} : ${p.inconnue ? "à trouver par vous, Miya ne sait pas quel document c’est" : p.douteux ? "Miya lit encore le document" : p.note ?? "pas dans Miya"}`); continue; }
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
      } else absentes.push(`${p.libelle} : « ${p.document.nom} » n’est ni un PDF ni une photo JPEG ou PNG`);
    } catch { absentes.push(`${p.libelle} : « ${p.document.nom} » n’a pas pu être ajouté`); }
  }
  if (!sortie.getPageCount()) {
    return texte(`Aucune pièce n’a pu entrer dans le PDF. ${absentes.join(" ; ")}. Téléchargez les pièces une par une.`, 409);
  }
  const nom = `${majuscules(ligne.client) || "CLIENT"} PIECES FACTURE ${majuscules(ligne.numero)}.pdf`;
  return new Response(Buffer.from(await sortie.save()), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `attachment; filename="${nom.replace(/"/g, "")}"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    ...(absentes.length ? { [ENTETE_PIECES_A_PART]: absentes.map((a) => encodeURIComponent(a)).join("|") } : {}),
  } });
}
