// Annulation d'une prise en charge lue sans numéro (app/espace/actions.ts, enregistrerPec) : Miya ne choisit une prise
// en charge que si une seule a le même nom, le même prénom et le même montant demandé. Aucune ou plusieurs : elle n'en
// modifie aucune, l'opticien choisit. Jamais « la plus récente ». Fonctions pures, testées dans tests/lot3-protections.test.ts.

export type PecCandidate = { id: string; client_nom: string | null; montant_demande: number | string | null; statut?: string | null };

/** Mots d'un nom, sans majuscules ni accents ni ponctuation. */
const mots = (v: unknown): string[] => String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/** Prises en charge déjà annulées : elles ne sont plus à choisir. */
const DEJA_ANNULEES = ["annulee", "annulation_demandee"];

/** L'identifiant de la seule prise en charge au même nom, prénom et montant ; null s'il y en a zéro ou plusieurs. */
export function pecAAnnulerSansNumero(
  candidates: readonly PecCandidate[] | null | undefined,
  annulation: { nom: string | null | undefined; prenom: string | null | undefined; montant: number | null | undefined },
): string | null {
  const nom = mots(annulation.nom), prenom = mots(annulation.prenom);
  const montant = Number(annulation.montant);
  if (!nom.length || !prenom.length || !Number.isFinite(montant) || montant <= 0) return null;
  const memes = (candidates ?? []).filter((c) => {
    if (DEJA_ANNULEES.includes(String(c.statut ?? ""))) return false;
    if (c.montant_demande === null || c.montant_demande === "" || Math.abs(Number(c.montant_demande) - montant) >= 0.005) return false;
    const client = new Set(mots(c.client_nom));
    return [...nom, ...prenom].every((m) => client.has(m));
  });
  return memes.length === 1 ? memes[0].id : null;
}
