/**
 * « Former Miya » : le dossier client vu comme un puzzle.
 *
 * Pour une situation (type de vente, tiers payant, logiciel, organisme, fournisseur),
 * on assemble les pièces nécessaires étape par étape et on les relie à ce qui existe déjà
 * dans Miya : tâches (par leur titre), accès, plateformes, mutuelles et règles.
 * Rien n'est stocké ici : l'état de chaque pièce est recalculé à partir des vraies données.
 */

export type TacheFormer = { id: string; titre: string; site: string | null; publie: boolean; nbEtapes: number };
export type AccesFormer = { id: string; nom: string; type: string | null; plateforme: string | null; mutuelle: string | null };
export type DonneesFormer = {
  taches: TacheFormer[];
  acces: AccesFormer[];
  plateformes: string[];
  mutuelles: string[];
  nbRegles: number;
};

export type TypeVente = "lunettes" | "lentilles" | "ra";
export type Reponses = {
  vente?: TypeVente;
  tiersPayant?: boolean;
  logiciel?: string;
  canal?: "plateforme" | "mutuelle";
  organisme?: string;
  fournisseur?: string;
};

export type EtatPiece = "posee" | "a_valider" | "a_trouver";
export type SourcePiece = "regle" | "logiciel" | "organisme" | "cas" | "fournisseur";
export type Liaison = { type: string; libelle: string; ok: boolean; statut: string; href?: string };
export type ActionPiece = { libelle: string; href: string };
export type Piece = { cle: string; nom: string; source: SourcePiece; etat: EtatPiece; liaisons: Liaison[]; action: ActionPiece };
export type EtapeDossier = { nom: string; but: string; pieces: Piece[] };

export const LOGICIELS = ["MyEasy", "Cosium", "Optimum", "Winoptic"] as const;
export const FOURNISSEURS: { nom: string; motifs: string[] }[] = [
  { nom: "Mega Optic", motifs: ["mega-optic", "mega optic", "megaconnect"] },
  { nom: "EssilorLuxottica", motifs: ["essilor"] },
  { nom: "Ophtalmic", motifs: ["ophtalmic"] },
  { nom: "Rhein Vision", motifs: ["rhein"] },
];

/** Titres comparés sans accents, casse ni différence d'apostrophe. */
export function normaliserTitre(t: string): string {
  return t.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’`]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}
const cleLogiciel = (s: string) => normaliserTitre(s).replace(/[^a-z0-9]/g, "");

/** Titre attendu d'une tâche pour un logiciel donné (les tâches existantes sont écrites pour MyEasy). */
export function titrePourLogiciel(titre: string, logiciel: string): string {
  if (logiciel === "MyEasy") return titre;
  return /myeasy/i.test(titre) ? titre.replace(/MyEasy/gi, logiciel) : `${titre} dans ${logiciel}`;
}

export function accesDuLogiciel(d: DonneesFormer, logiciel: string): AccesFormer[] {
  const cle = cleLogiciel(logiciel);
  return d.acces.filter((a) => a.type === "logiciel" && cleLogiciel(a.nom).includes(cle));
}
export function accesDeOrganisme(d: DonneesFormer, canal: "plateforme" | "mutuelle", nom: string): AccesFormer[] {
  return d.acces.filter((a) => (canal === "plateforme" ? a.plateforme : a.mutuelle) === nom);
}
export function accesDuFournisseur(d: DonneesFormer, nom: string): AccesFormer[] {
  const f = FOURNISSEURS.find((x) => x.nom === nom);
  if (!f) return [];
  return d.acces.filter((a) => f.motifs.some((m) => normaliserTitre(a.nom).includes(m)));
}
export function tachesDuLogiciel(d: DonneesFormer, logiciel: string): number {
  const cle = cleLogiciel(logiciel);
  return d.taches.filter((t) => cleLogiciel(t.titre).includes(cle) || cleLogiciel(t.site ?? "").includes(cle)).length;
}

type Besoin = { nom: string; source: SourcePiece; taches: string[]; acces?: AccesFormer[]; libelleAcces?: string; regles?: boolean; fiche?: Liaison };

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const lienMontrer = (titre: string, accesId?: string) =>
  `/espace/admin/taches?${new URLSearchParams({ action: accesId ? "montrer" : "creer", titre, ...(accesId ? { acces: accesId } : {}) })}`;

function evaluer(d: DonneesFormer, b: Besoin, cle: string): Piece {
  const index = new Map(d.taches.map((t) => [normaliserTitre(t.titre), t]));
  const liaisons: Liaison[] = [];
  let action: ActionPiece | null = null;
  let manque = false;
  let aValider: TacheFormer | null = null;
  let premiere: TacheFormer | null = null;

  if (b.fiche) liaisons.push(b.fiche);
  if (b.acces) {
    const n = b.acces.length;
    liaisons.push(n
      ? { type: "Accès", libelle: b.acces.slice(0, 2).map((a) => a.nom).join(", ") + (n > 2 ? ` +${n - 2}` : ""), ok: true, statut: n > 1 ? `${n} accès enregistrés` : "1 accès enregistré", href: "/espace/acces" }
      : { type: "Accès", libelle: b.libelleAcces ?? "Accès", ok: false, statut: "Aucun accès enregistré", href: "/espace/acces" });
    if (!n) { manque = true; action ??= { libelle: "Ajouter l’accès", href: "/espace/acces" }; }
  }
  for (const titre of b.taches) {
    const t = index.get(normaliserTitre(titre));
    if (!t) {
      liaisons.push({ type: "Tâche Miya", libelle: titre, ok: false, statut: "N’existe pas encore" });
      manque = true;
      action ??= { libelle: "La montrer à Miya", href: lienMontrer(titre, b.acces?.[0]?.id) };
      continue;
    }
    premiere ??= t;
    if (!t.publie) aValider ??= t;
    liaisons.push({ type: "Tâche Miya", libelle: t.titre, ok: true, href: `/espace/admin/taches/${t.id}`,
      statut: t.publie ? `Publiée · ${pluriel(t.nbEtapes, "étape")}` : `${pluriel(t.nbEtapes, "étape")} · pas encore testée` });
  }
  if (b.regles) {
    const ok = d.nbRegles > 0;
    liaisons.push({ type: "Règles mutuelle", libelle: "Garanties et délais", ok, statut: ok ? pluriel(d.nbRegles, "règle enregistrée") : "Aucune règle enregistrée", href: "/espace/admin/mutuelles" });
    if (!ok) { manque = true; action ??= { libelle: "Ajouter les garanties", href: "/espace/admin/mutuelles" }; }
  }

  const etat: EtatPiece = manque ? "a_trouver" : aValider ? "a_valider" : "posee";
  if (!action) action = aValider
    ? { libelle: "La tester", href: `/espace/admin/taches/${aValider.id}` }
    : { libelle: "Voir la tâche", href: premiere ? `/espace/admin/taches/${premiere.id}` : "/espace/admin/taches" };
  return { cle, nom: b.nom, source: b.source, etat, liaisons, action };
}

/** Assemble le puzzle d'un dossier pour la situation donnée. */
export function construirePuzzle(d: DonneesFormer, r: Reponses): EtapeDossier[] {
  const vente = r.vente ?? "lunettes";
  const tp = r.tiersPayant ?? true;
  const logiciel = r.logiciel ?? "MyEasy";
  const canal = r.canal ?? "plateforme";
  const organisme = r.organisme ?? "";
  const fournisseur = r.fournisseur ?? "";
  const lentilles = vente === "lentilles", ra = vente === "ra";
  const accL = accesDuLogiciel(d, logiciel);
  const accO = organisme ? accesDeOrganisme(d, canal, organisme) : [];
  const accF = fournisseur ? accesDuFournisseur(d, fournisseur) : [];
  const fiche: Liaison = { type: canal === "plateforme" ? "Fiche plateforme" : "Fiche mutuelle", libelle: organisme, ok: true, statut: "Déjà dans Miya", href: "/espace/admin/mutuelles" };
  const L = (titre: string) => titrePourLogiciel(titre, logiciel);
  const soft = (nom: string, ...taches: string[]): Besoin => ({ nom, source: "logiciel", taches: taches.map(L), acces: accL, libelleAcces: `Accès ${logiciel}` });

  const etapes: { nom: string; but: string; besoins: Besoin[] }[] = [];
  etapes.push({ nom: "Entrée du dossier", but: "Retrouver le client, ouvrir la visite, saisir l’ordonnance.", besoins: [
    { nom: "Lire la carte mutuelle", source: "regle", taches: ["Lire la carte mutuelle et trouver la plateforme"],
      fiche: { type: "Organismes connus", libelle: `${pluriel(d.plateformes.length, "plateforme")}, ${pluriel(d.mutuelles.length, "mutuelle")}`, ok: true, statut: "Déjà dans Miya", href: "/espace/admin/mutuelles" } },
    soft("Se connecter", "Connexion interface MyEasy"),
    soft("Rechercher le client", "Rechercher un client dans MyEasy"),
    soft("Créer le client", "Créer un client dans MyEasy"),
    soft("Créer la visite", "Créer une nouvelle visite dans MyEasy"),
    soft("Saisir l’ordonnance", "Saisir l'ordonnance dans MyEasy"),
    { nom: "Chercher un document manquant", source: "regle", taches: ["Chercher un document manquant"] },
  ] });

  etapes.push({ nom: "Devis", but: "Composer l’équipement et chiffrer ce qui reste à payer au client.", besoins: [
    soft("Composer l’équipement", "Composer l'équipement dans MyEasy"),
    soft("Estimer les remboursements", "Vente Devis (estimation des remboursements)"),
    tp && organisme
      ? { nom: `Garanties de ${organisme}`, source: "organisme", taches: [], regles: true, fiche }
      : { nom: "Calculer le reste à charge", source: "regle", taches: ["Calculer le reste à charge"], regles: true },
    ...(lentilles ? [{ nom: "Devis lentilles", source: "cas", taches: ["Devis lentilles"] } as Besoin] : []),
  ] });

  if (tp) etapes.push({ nom: "Prise en charge", but: `Obtenir l’accord de ${organisme || "la mutuelle"} avant la livraison.`, besoins: [
    soft("Lancer la vente PEC", "Vente PEC (lunettes ou lentilles)"),
    soft(`Tiers payant dans ${logiciel}`, "Tiers payant et prise en charge"),
    { nom: `Faire la demande sur ${organisme}`, source: "organisme", taches: [`Demande de prise en charge sur ${organisme}`], acces: accO, libelleAcces: `Accès ${organisme}`, fiche },
    ...(lentilles ? [{ nom: "Prise en charge lentilles", source: "cas", taches: ["Prise en charge lentilles"] } as Besoin] : []),
    ...(ra ? [{ nom: "Vente RA, deux mutuelles", source: "cas", taches: [L("Vente RA (renouvellement adaptation)"), "Prise en charge RA et deux mutuelles"] } as Besoin] : []),
    { nom: "Traiter un refus", source: "regle", taches: ["Traiter un refus de prise en charge"] },
    { nom: "Faire une dérogation", source: "regle", taches: ["Faire une dérogation", L("Faire une dérogation (bouton)")] },
    { nom: "Annuler ou répondre à un contrôle", source: "regle", taches: ["Annuler une prise en charge", L("Annuler une prise en charge (bouton)"), "Répondre à un contrôle de prise en charge"] },
    soft("Suivi quotidien des prises en charge", "Suivi quotidien des prises en charge"),
  ] });

  etapes.push({ nom: "Commande", but: `Commander chez ${fournisseur || "le fournisseur"} et réceptionner.`, besoins: [
    lentilles
      ? { nom: "Commander les lentilles", source: "fournisseur", taches: ["Commander les lentilles"], acces: accF, libelleAcces: `Accès ${fournisseur}` }
      : { nom: "Commander les verres", source: "fournisseur", taches: [L("Commander les verres"), L("Commander les verres (bouton)")], acces: accF, libelleAcces: `Accès ${fournisseur}` },
    { nom: "Réceptionner la commande", source: "regle", taches: ["Réception de la commande"] },
    soft("Suivi quotidien des commandes", "Suivi quotidien des commandes"),
  ] });

  etapes.push({ nom: "Facturation", but: "Facturer au bon montant et transmettre.", besoins: [
    soft("Passer la vente à facturer", "Vente À facturer"),
    soft("Facturer la visite", "Facturer la visite dans MyEasy"),
    soft("Télétransmettre", "Télétransmettre (FSE dégradée) dans MyEasy"),
    ...(tp ? [{ nom: `Envoyer la facture à ${organisme}`, source: "organisme", taches: ["Envoyer la facture à la mutuelle"], acces: accO, libelleAcces: `Accès ${organisme}` } as Besoin] : []),
  ] });

  etapes.push({ nom: "Paiement", but: "Vérifier que l’argent arrive, relancer sinon.", besoins: [
    soft("Suivre et lettrer les paiements", "Suivre les paiements et lettrer"),
    soft("Suivi hebdomadaire des paiements", "Suivi hebdomadaire des paiements"),
    tp
      ? { nom: `Relancer ${organisme}`, source: "organisme", taches: [`Relancer un impayé sur ${organisme}`], acces: accO, libelleAcces: `Accès ${organisme}` }
      : { nom: "Relancer un impayé", source: "regle", taches: ["Relancer un impayé"] },
  ] });

  return etapes.map((e) => ({ nom: e.nom, but: e.but, pieces: e.besoins.map((b) => evaluer(d, b, `${e.nom}|${b.nom}`)) }));
}

/** Points et niveau, calculés à partir de l'état réel des pièces (rien n'est inventé). */
export function scorePuzzle(etapes: EtapeDossier[]) {
  const pieces = etapes.flatMap((e) => e.pieces);
  const posees = pieces.filter((p) => p.etat === "posee").length;
  const aValider = pieces.filter((p) => p.etat === "a_valider").length;
  const etapesCompletes = etapes.filter((e) => e.pieces.every((p) => p.etat === "posee")).length;
  const points = posees * 30 + aValider * 10 + etapesCompletes * 50;
  return { total: pieces.length, posees, aValider, aTrouver: pieces.length - posees - aValider, etapesCompletes, points, niveau: Math.floor(points / 100) + 1 };
}
