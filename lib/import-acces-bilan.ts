// Bilan d'un import de sites depuis Chrome : seuls les enregistrements réussis sont comptés, les échecs sont annoncés.
// Fonction pure, testée dans tests/lot3-protections.test.ts.
export function bilanImportAcces(b: { crees: number; mis: number; echecs: number }): { ok: boolean; message: string } {
  const rate = b.echecs ? ` ${b.echecs} site(s) n'ont pas pu être enregistrés : relancez l'import pour ceux-là.` : "";
  return {
    ok: b.crees + b.mis > 0 || !b.echecs,
    message: `${b.crees} site(s) ajouté(s), ${b.mis} mis à jour.${rate} Pensez à supprimer le fichier CSV de l'ordinateur.`,
  };
}
