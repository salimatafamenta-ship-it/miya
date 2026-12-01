export const ETAPES = ["nouveau", "devis", "commande", "montage", "livre", "facture", "paye", "clos"] as const;

export const ETAPE_LIBELLE: Record<string, string> = {
  nouveau: "Nouveau", devis: "Devis", commande: "Verres commandés", montage: "Montage",
  livre: "Livré", facture: "Facturé", paye: "Payé", clos: "Clos",
};
