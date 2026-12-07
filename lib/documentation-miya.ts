import { z } from "zod";
import { FAMILLES_METIER, urlDocumentation } from "./catalogue-miya";

export const BUCKET_DOCUMENTATION = "bibliotheque-miya";
export const TAILLE_MAX_PDF = 3 * 1024 * 1024;
export const NATURES_DOCUMENTATION = {
  officiel: "Lien officiel",
  manuel: "Manuel",
  guide: "Guide professionnel",
  tutoriel: "Tutoriel",
  catalogue: "Catalogue verrier",
  reglementation: "Référence réglementaire",
  formation: "Support de formation",
} as const;

export const documentationSchema = z.object({
  titre: z.string().trim().min(1).max(150),
  source: z.string().trim().min(1).max(150),
  edition: z.string().trim().max(80),
  verifie_le: z.iso.date().nullable(),
  nature: z.enum(Object.keys(NATURES_DOCUMENTATION) as [keyof typeof NATURES_DOCUMENTATION, ...(keyof typeof NATURES_DOCUMENTATION)[]]),
  famille_metier: z.string().refine((valeur) => Object.hasOwn(FAMILLES_METIER, valeur)).nullable(),
  plateforme: z.string().trim().min(1).max(120).nullable(),
  acces_id: z.string().uuid().nullable(),
  savoir_faire_id: z.string().uuid().nullable(),
  portee: z.enum(["magasin", "generale"]),
  url: z.string().max(2_000).nullable(),
});

export type DocumentationMiya = z.infer<typeof documentationSchema> & { id: string; owner_id: string; fichier: string | null };

export async function estPdfDocumentation(fichier: Blob) {
  return fichier.type === "application/pdf" && fichier.size > 5 && fichier.size <= TAILLE_MAX_PDF
    && await fichier.slice(0, 5).text() === "%PDF-";
}

export function lireDocumentation(form: FormData) {
  const champ = (id: string) => String(form.get(id) ?? "").trim();
  const url = champ("url");
  const piece = form.get("fichier");
  const fichier = typeof piece === "object" && piece instanceof Blob && piece.size ? piece : null;
  const donnees = documentationSchema.safeParse({
    titre: champ("titre"), source: champ("source"), edition: champ("edition"), verifie_le: champ("verifie_le") || null,
    nature: champ("nature"), famille_metier: champ("famille_metier") || null,
    plateforme: champ("plateforme") || null, acces_id: champ("acces_id") || null,
    savoir_faire_id: champ("savoir_faire_id") || null, portee: champ("portee") || "magasin",
    url: url ? urlDocumentation(url) : null,
  });
  if (!donnees.success || (!!url === !!fichier) || (url && !donnees.data.url)) return null;
  return { donnees: donnees.data, fichier };
}

const cleRecherche = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("fr");

export function rechercherDocumentation<T extends Pick<DocumentationMiya, "titre" | "source" | "edition" | "plateforme" | "nature" | "famille_metier" | "portee">>(
  documents: readonly T[], filtres: { q?: string; nature?: string; famille?: string; portee?: string; plateforme?: string },
): T[] {
  const texte = cleRecherche(filtres.q?.trim() ?? "");
  return documents.filter((d) =>
    (!filtres.nature || filtres.nature === d.nature)
    && (!filtres.famille || filtres.famille === d.famille_metier)
    && (!filtres.portee || filtres.portee === d.portee)
    && (!filtres.plateforme || filtres.plateforme === d.plateforme)
    && (!texte || [d.titre, d.source, d.edition, d.plateforme || ""].some((valeur) => cleRecherche(valeur).includes(texte))));
}
