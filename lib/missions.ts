import "server-only";
import { modeEnvoiPourPec } from "@/lib/mutuelles-serveur";
import { demanderSiNouveau } from "@/lib/connaissances-serveur";
import { sujetsDe } from "@/lib/connaissances";
import type { SupabaseClient } from "@supabase/supabase-js";
import { creerTache } from "@/lib/taches-ecriture";
import { genererPdf } from "@/lib/pdf";
import type { Fichier } from "@/lib/agents/run";
import { choisirAcces, marquerNonUtilises, reponsesDesFiches, siteNomme, type AccesChoisi, type AccesConnu } from "@/lib/versions-action";
import { preparerFacture } from "@/lib/facture-emission";
import { regleeEnregistree } from "@/lib/fiche-dossier";
import { rangerDocumentNomme, type DocumentRange } from "@/lib/documents-rangement";
import { anneeDe, genreAffirmeParLeNom, genreDuFichierLu, sujetDuTypePiece, type SujetNom } from "@/lib/nom-document";
import { utilisation as entreeUtilisation, type Utilisation } from "@/lib/utilisations-document";
import { blocAutorisations, gardeMission, messageDejaEnCours, messagePecDejaEnvoyee, missionMemeOperation, operationDuType, pecDejaEnvoyee, STATUTS_EN_COURS } from "@/lib/garde-mission";
import { messageAttenteLunettes } from "@/lib/pec-mixte";
import { lireAttenteLunettes } from "@/lib/pec-mixte-lecture";

type TypeAcces = "logiciel" | "portail_mutuelle" | "verrier";

/**
 * Ce qui nomme un document rangé : son genre (TYPE du nom), l'équipement s'il est dit, l'année du document si elle est
 * lue (date de l'ordonnance), ce que Miya en a fait ; corriger : dépôt de l'opticienne avec un type choisi (un fichier
 * identique déjà dans le dossier prend ce type).
 */
export type NommageDocument = {
  sujet?: SujetNom; equipement?: "LUNETTES" | "LENTILLES" | null; annee?: number | null; utilisation?: Utilisation | null; corriger?: boolean;
};

/**
 * Range un fichier (généré ou scanné) dans le stockage privé et le dossier client, sous son nom clair
 * (« MARTIN SOPHIE DEVIS LUNETTES 2026.pdf », lib/nom-document.ts). Un fichier identique déjà dans le dossier n'est
 * pas recréé : son identifiant est rendu (`existant`). Sans genre donné, le genre que le nom d'origine affirme
 * (« Facture 1234.pdf »), sinon DOCUMENT : jamais un type sans indice.
 */
export async function rangerDocumentDetail(
  db: SupabaseClient, ownerId: string, dossierId: string | null,
  f: { nom: string; type: string; contenu: Buffer }, source: string, temporaire = false, nommage: NommageDocument = {},
): Promise<DocumentRange | null> {
  return rangerDocumentNomme(db, {
    ownerId, dossierId, contenu: f.contenu, mime: f.type, nomOrigine: f.nom, source, temporaire,
    sujet: nommage.sujet ?? { genre: genreAffirmeParLeNom(f.nom) ?? "autre" }, equipement: nommage.equipement ?? null,
    annee: nommage.annee ?? null, utilisation: nommage.utilisation ?? null, corriger: nommage.corriger ?? false,
  });
}

/** Range un fichier (généré ou scanné) dans le stockage privé et le dossier client ; rend son identifiant. */
export async function rangerDocument(
  db: SupabaseClient, ownerId: string, dossierId: string | null,
  f: { nom: string; type: string; contenu: Buffer }, source: string, temporaire = false, nommage: NommageDocument = {},
): Promise<string | null> {
  return (await rangerDocumentDetail(db, ownerId, dossierId, f, source, temporaire, nommage))?.id ?? null;
}

type Parametres = Record<string, unknown> | null | undefined;

/**
 * La recherche d'accès, la même pour tous les lancements : seulement les accès de ce magasin, par type quand la
 * mission le fixe, par nom de site sinon ; un parcours sans site prend le logiciel du magasin. Ni identifiant
 * ni mot de passe ne sont lus ici. « parametres » : les réglages du magasin, s'ils sont déjà chargés.
 */
export async function chercherAcces(
  db: SupabaseClient, ownerId: string, demande: { type?: TypeAcces | null; site?: string | null }, parametres?: Parametres,
): Promise<AccesChoisi<AccesConnu>> {
  let p = parametres;
  if (p === undefined) {
    const { data: mag } = await db.from("magasins").select("parametres").eq("owner_id", ownerId).maybeSingle();
    p = (mag?.parametres as Record<string, unknown> | null) ?? null;
  }
  const { data } = await db.from("acces").select("id, nom, type, url").eq("owner_id", ownerId).order("created_at");
  const liste = marquerNonUtilises((data ?? []) as AccesConnu[], reponsesDesFiches(p?.connaissances));
  return choisirAcces(liste, { type: demande.type ?? null, site: demande.site ?? null, logiciel: typeof p?.logiciel === "string" ? p.logiciel : "" });
}

/** L'accès du magasin pour un type de site et un nom, ou null. */
export async function trouverAcces(db: SupabaseClient, ownerId: string, type: TypeAcces | null, indice?: string | null, parametres?: Parametres) {
  return (await chercherAcces(db, ownerId, { type, site: indice }, parametres)).acces;
}

/**
 * La mission déjà en cours sur ce dossier pour la même opération (même parcours ou action, même type d'ancienne
 * mission, ou même opération principale), ou null. Toujours limitée au magasin.
 */
export async function missionEnCoursDuDossier(
  db: SupabaseClient, ownerId: string, dossierId: string, cible: { type: string; savoirFaireId?: string | null; donnees?: unknown },
): Promise<string | null> {
  const { data } = await db.from("missions").select("id, type, statut, donnees, updated_at")
    .eq("owner_id", ownerId).eq("dossier_id", dossierId).in("statut", [...STATUTS_EN_COURS]);
  // Une mission que l'opticien a dite réglée (« C'est réglé », facture faite : donnees.reglee encore valable, quel que
  // soit son statut) ne bloque plus une nouvelle opération : elle ne repart plus toute seule (lib/attente.ts). Les
  // réglages par l'étape du dossier ne sont pas écartés ici (aucune marque dans la mission).
  return missionMemeOperation((data ?? []).filter((m) => !regleeEnregistree(((m.donnees ?? {}) as Record<string, unknown>).reglee, m.updated_at as string | null)), cible);
}

/**
 * Met une mission dans la file du robot navigateur. Sans accès enregistré, crée une
 * tâche pour l'opticien. En mode « validation », la mission attend son feu vert.
 */
export async function creerMission(db: SupabaseClient, ownerId: string, m: {
  type: "envoyer_pec" | "annuler_pec" | "commander_verres" | "archiver_document" | "facturer_logiciel" | "adaptation_ordonnance" | "dossier_pec_complet"
    /** Recherche des pièces d'un dépôt dans le logiciel, en lecture seule (lib/pieces-preparation-serveur.ts) */
    | "recuperer_pieces";
  titre: string; instructions: string; donnees?: Record<string, unknown>;
  dossierId: string | null; pecId?: string | null; documentIds?: string[];
  acces: TypeAcces; indiceAcces?: string | null; autonomie: string;
  /**
   * L'indice du site principal n'est qu'une supposition (plateforme « à confirmer » remplacée par le nom de la
   * mutuelle) : il sert à retrouver un accès existant, jamais à en créer un.
   */
  indiceIncertain?: boolean;
  /** Autres sites utilisés dans la même mission (ex. le logiciel puis la plateforme de tiers payant) */
  autresAcces?: { acces: TypeAcces; indice?: string | null; incertain?: boolean }[];
}) {
  // Jamais deux fois la même opération sur un dossier : la mission déjà en cours est rendue (l'archivage d'une
  // pièce n'est pas concerné : chaque pièce a sa mission)
  if (m.dossierId && m.type !== "archiver_document" && m.donnees?.demo !== true) {
    const deja = await missionEnCoursDuDossier(db, ownerId, m.dossierId, { type: m.type, donnees: m.donnees });
    if (deja) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: m.dossierId, auteur: "ia", agent_id: "robot", texte: messageDejaEnCours(m.titre) });
      return deja;
    }
  }
  // Dossier lentilles qui attend la facturation des lunettes (lib/pec-mixte.ts) : aucune demande de prise en charge
  if (m.dossierId && m.donnees?.demo !== true && operationDuType(m.type) === "auto.pec") {
    const attente = await lireAttenteLunettes(db, ownerId, m.dossierId);
    if (attente) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: m.dossierId, auteur: "ia", agent_id: "robot", texte: messageAttenteLunettes(attente) });
      return null;
    }
  }
  const sites = [{ acces: m.acces, indice: m.indiceAcces ?? null, incertain: m.indiceIncertain === true }, ...(m.autresAcces ?? [])];
  // Première fois sur ce sujet / cette plateforme / ce verrier : fenêtre de questions pour l'opticien
  await demanderSiNouveau(db, ownerId, sujetsDe({
    typeMission: m.type,
    plateforme: sites.filter((x) => x.acces === "portail_mutuelle").map((x) => x.indice).join(" ") || null,
    verrier: sites.filter((x) => x.acces === "verrier").map((x) => x.indice).join(" ") || null,
  }));
  const { data: mag } = await db.from("magasins").select("robot, parametres").eq("owner_id", ownerId).maybeSingle();
  const parametres = (mag?.parametres as Record<string, unknown> | null) ?? null;
  // Ce que le magasin a autorisé pour l'opération que cette mission envoie ou valide (jamais pour une démonstration)
  const operation = m.donnees?.demo === true ? null : operationDuType(m.type);
  const garde = operation ? gardeMission({ principale: operation, autres: [] }, parametres, m.autonomie, "manuel", m.titre) : null;
  if (garde && !garde.creer) {
    await creerTache(db, ownerId, {
      type: "autre", source: "agent", dossier_id: m.dossierId,
      titre: `${m.titre} : à faire par vous`, detail: garde.message ?? "",
    });
    if (m.dossierId) {
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: m.dossierId, auteur: "ia", agent_id: "robot", texte: garde.message ?? "" });
    }
    return null;
  }
  const choix = await Promise.all(sites.map((s) => chercherAcces(db, ownerId, { type: s.acces, site: s.indice }, parametres)));
  const trouves: ({ id: string; nom: string } | null)[] = choix.map((c) => c.acces);
  // Robot du magasin (Chrome avec le compte Google du magasin) : un site manquant est trouvé par Miya
  // elle-même (recherche, puis Chrome remplit le mot de passe) ; elle retient ensuite son adresse.
  if (mag?.robot === "local") {
    const logiciel = String(parametres?.logiciel ?? "").trim();
    for (const [i, s] of sites.entries()) {
      // Sans nom précis, le logiciel est celui déclaré dans le questionnaire d'accueil
      const indice = s.indice?.trim() || (s.acces === "logiciel" ? logiciel : "");
      // Un site que le magasin dit ne pas utiliser n'est jamais recréé ; un portail supposé n'est jamais inventé
      if (trouves[i] || choix[i].motif === "indisponible" || !indice || indice === "Je ne sais pas" || s.incertain || !siteNomme(indice)) continue;
      const nom = indice;
      const { data: cree } = await db.from("acces").insert({
        owner_id: ownerId, nom, type: s.acces,
        url: `https://www.google.com/search?q=${encodeURIComponent(`${nom} connexion espace professionnel opticien`)}`,
        consignes: "Adresse à trouver par Miya au premier passage (Chrome connaît le mot de passe).",
      }).select("id, nom").single();
      trouves[i] = cree ?? null;
    }
  }
  const manquant = sites.findIndex((_, i) => !trouves[i]);
  if (manquant >= 0) {
    const s = sites[manquant];
    // Plateforme pas encore connue (« tiers payant », « Je ne sais pas ») : l'opticien la lit sur la carte du client
    const plateforme = siteNomme(s.indice) && !s.incertain ? `la plateforme ${s.indice}` : "la plateforme de tiers payant du client (lisez-la sur sa carte mutuelle et notez-la dans le dossier)";
    const quoi = { logiciel: "votre logiciel", portail_mutuelle: plateforme, verrier: `le site du verrier ${s.indice ?? ""}` }[s.acces];
    if (choix[manquant].motif === "indisponible") {
      const texte = `Je n'ai pas pu partir sur « ${m.titre} » : vous avez indiqué ne pas utiliser ${quoi}, ou cet accès est suspendu. Vérifiez-le dans « Sites et accès » (ou votre réponse dans « Mes outils »), puis relancez la mission.`;
      await creerTache(db, ownerId, { type: "acces", source: "agent", dossier_id: m.dossierId, titre: `${m.titre} : vérifiez l'accès à ${quoi}`, detail: texte });
      if (m.dossierId) await db.from("observations").insert({ owner_id: ownerId, dossier_id: m.dossierId, auteur: "ia", agent_id: "robot", texte });
      return null;
    }
    await creerTache(db, ownerId, {
      type: "acces", source: "agent", dossier_id: m.dossierId,
      titre: `${m.titre} : ajoutez l'accès à ${quoi}`,
      detail: `Je ne peux pas le faire seul : aucun site enregistré pour ${quoi}. Ajoutez-le dans Réglages > Accès, puis relancez la mission.\n\n${m.instructions}`,
    });
    // Dit aussi dans la conversation du dossier : c'est là que l'opticien regarde
    if (m.dossierId) {
      await db.from("observations").insert({
        owner_id: ownerId, dossier_id: m.dossierId, auteur: "ia", agent_id: "robot",
        texte: `Je n'ai pas pu partir sur « ${m.titre} » : il me manque l'adresse de ${quoi}. Ajoutez-la dans Sites et accès (avec le robot du magasin, Chrome connaît déjà le mot de passe : l'adresse suffit), puis écrivez-moi « reprends ».`,
      });
    }
    return null;
  }
  const [principal, ...autres] = trouves as { id: string }[];
  const { data } = await db.from("missions").insert({
    owner_id: ownerId, dossier_id: m.dossierId, pec_id: m.pecId ?? null, acces_id: principal.id,
    autres_acces_ids: autres.map((a) => a.id),
    // Les décisions du magasin pour cette opération suivent les instructions (rien d'ajouté s'il n'y a rien à dire)
    type: m.type, titre: m.titre, instructions: m.instructions + blocAutorisations(garde?.consignes ?? []), donnees: m.donnees ?? {},
    document_ids: m.documentIds ?? [],
    // La réponse du magasin pour cette opération passe avant son réglage général ; sans opération connue, réglage général
    statut: garde?.principale ? (garde.principale.decision === "valider" ? "a_valider" : "en_attente")
      : m.autonomie === "validation" ? "a_valider" : "en_attente",
  }).select("id").single();
  return data?.id ?? null;
}

/**
 * Dossier PEC complet, dans l'ordre : visite dans le logiciel → simulation du remboursement →
 * calcul (monture dans la fourchette, verres au-dessus du prix de base, remise selon le remboursement)
 * → devis dans le logiciel → prise en charge finale avec le bon reste à charge.
 */
/** Ce magasin n'envoie pas cette PEC sur la plateforme : Miya prépare la fiche et le devis, sans demande en ligne. */
function consigneHorsPlateforme(nom: string, mode: string) {
  return `\n\nIMPORTANT — RÈGLE DE CE MAGASIN POUR ${nom} : la prise en charge est faite ${mode === "email" ? "PAR E-MAIL" : "À LA MAIN PAR L'OPTICIEN"}, pas sur la plateforme.
N'ouvre PAS la plateforme : ignore les étapes 2 et 5. Fais l'étape 1, calcule le devis selon les règles du magasin (sans simulation :
utilise les garanties lisibles sur la carte ou dans le logiciel), crée le devis (étape 4) et TÉLÉCHARGE le devis en PDF.
Dans terminer_mission, résume le devis (monture, verres, remise, reste à charge) ; laisse statut_pec et numero vides.`;
}

/** Tâche pour l'opticien : e-mail prêt à envoyer (il valide) ou demande à faire à la main. */
async function tachePecHorsPlateforme(db: SupabaseClient, ownerId: string, t: {
  dossierId: string | null; pecId: string | null; client: string; details: Record<string, unknown>;
  envoi: { mode: string; email: string; pieces: string; note: string; nom: string };
}) {
  const { envoi } = t;
  const resume = [
    `Bénéficiaire : ${t.client}`,
    t.details.numero_adherent ? `N° d'adhérent : ${t.details.numero_adherent}` : "",
    t.details.organisme ? `Organisme : ${t.details.organisme}` : "",
    t.details.montant_demande_mutuelle != null ? `Montant demandé à la mutuelle : ${t.details.montant_demande_mutuelle} €` : "",
  ].filter(Boolean).join("\n");
  const pieces = envoi.pieces || "ordonnance, devis, carte mutuelle";
  if (envoi.mode === "email") {
    await creerTache(db, ownerId, {
      dossier_id: t.dossierId, type: "pec", source: "agent",
      titre: `Prise en charge ${envoi.nom} à envoyer par e-mail — ${t.client}`,
      detail: `Chez vous, ${envoi.nom} se fait par e-mail. Miya prépare le devis dans le logiciel ; vérifiez puis envoyez.\n` +
        `Pièces à joindre : ${pieces}. Les documents du dossier sont joints si vous laissez la case cochée.${envoi.note ? `\n${envoi.note}` : ""}`,
      lien: { pec_id: t.pecId, brouillon: {
        to: envoi.email, subject: `Demande de prise en charge optique — ${t.client}`,
        text: `Bonjour,\n\nVeuillez trouver ci-joint notre demande de prise en charge optique.\n\n${resume}\n\nPièces jointes : ${pieces}.\n\nCordialement`,
      } },
    });
  } else {
    await creerTache(db, ownerId, {
      dossier_id: t.dossierId, type: "pec", source: "agent",
      titre: `Prise en charge ${envoi.nom} à faire à la main — ${t.client}`,
      detail: `Chez vous, ${envoi.nom} se fait à la main. Miya prépare la fiche client et le devis dans le logiciel.\n${resume}\nPièces : ${pieces}.${envoi.note ? `\n${envoi.note}` : ""}`,
      lien: { pec_id: t.pecId },
    });
  }
}

function instructionsDossierPec(o: Record<string, unknown>, client: string, plateforme: string, p: Record<string, unknown>) {
  const v = (k: string, d: string) => String(p[k] ?? d) || d;
  return `Dossier de prise en charge complet pour « ${client} ». Données lues sur l'ordonnance et la carte mutuelle : ${JSON.stringify(o)}.

ÉTAPE 1 — LOGICIEL DU MAGASIN (site « logiciel ») :
- Recherche le client ; s'il n'existe pas, crée sa fiche (nom, prénom, date de naissance, n° de sécurité sociale, mutuelle et n° adhérent).
- Crée une NOUVELLE VISITE / un nouveau dossier pour ce client et saisis l'ordonnance (prescripteur, date, OD / OG).

Si le logiciel est MyEasy, que le magasin a des crédits PEC (règle « ${v("pec_logiciel", "Je ne sais pas")} ») et que la
mutuelle y accepte la PEC électronique (colonne « PEC » = opt ou opt/len), fais la demande directement dans MyEasy
(Détail tiers payant > onglet PEC) et n'ouvre pas la plateforme. Sans crédit PEC, ou si MyEasy refuse faute de crédit
ou d'option, passe par la plateforme puis reporte le n° et la date de PEC dans MyEasy. Sinon :
ÉTAPE 2 — PLATEFORME ${plateforme} (ouvre-la avec ouvrir_site) :
- Fais une simulation / estimation de prise en charge pour un équipement optique à ce nom, afin de connaître les montants remboursés (Sécurité sociale et mutuelle) pour la monture et pour chaque verre.

ÉTAPE 3 — CALCUL DU DEVIS (règles du magasin, à respecter strictement) :
- Offre : par défaut, fais TOUJOURS une offre B (tarif libre). Si la simulation montre que la mutuelle ne rembourse qu'à hauteur du ticket modérateur, passe en offre A (100% Santé) et fais le devis et la prise en charge en classe A.
- Monture : choisis une monture du stock au prix de vente compris entre ${v("monture_min", "100")} € et ${v("monture_max", "135")} €.
- Verres : choisis la gamme et l'indice adaptés à la correction ET au remboursement. Prix de base des verres, à ne JAMAIS dépasser à la baisse : ${v("grille_verres", "voir la grille tarifaire du logiciel")}.
- Remise : ${v("regle_remise", "remise sur les verres pour atteindre le reste à charge cible")}, sans dépasser ${v("remise_max", "10")} % de remise.
- Reste à charge visé : ${v("reste_a_charge", "selon les règles du magasin")}${p.rac_montant ? ` (montant minimum : ${p.rac_montant} €)` : ""}.
- Si, même avec la remise maximale, le reste à charge dépasse la règle, ou si un prix devait passer sous le prix de base : n'envoie rien, appelle demander_prise_en_main en expliquant les montants.
- Écris ton calcul dans ta réponse (prix monture, prix verres, remise, part Sécu, part mutuelle, reste à charge) avant de continuer.

ÉTAPE 4 — LOGICIEL : crée le DEVIS de cette visite avec exactement ces lignes et ces montants, puis enregistre-le.

ÉTAPE 5 — PLATEFORME ${plateforme} : fais la demande de PRISE EN CHARGE FINALE avec les montants du devis. Vérifie champ par champ, envoie, puis relève l'accord (n°, montant accordé, date de validité) et TÉLÉCHARGE l'accord ou l'accusé.

Dans terminer_mission : n° de prise en charge, montant accordé, et un résumé du devis (monture, verres, remise, reste à charge).`;
}

async function pdfEtArchive(
  db: SupabaseClient, ownerId: string, dossierId: string | null, magasin: Record<string, unknown> | null,
  autonomie: string, titre: string, nomFichier: string, donnees: Record<string, unknown>, client: string,
) {
  const pdf = await genererPdf({ titre, magasin, donnees });
  // Nommé d'après ce qu'il est (« Devis normalisé » : DEVIS) ; identique à un PDF déjà rangé : pas de second archivage
  const doc = await rangerDocumentDetail(db, ownerId, dossierId, { nom: nomFichier, type: "application/pdf", contenu: pdf }, "genere", false,
    { sujet: sujetDuTypePiece(titre) });
  if (doc && !doc.existant) {
    await creerMission(db, ownerId, {
      type: "archiver_document", titre: `Archiver « ${titre} » — ${client}`, acces: "logiciel", autonomie, dossierId,
      documentIds: [doc.id],
      instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et ajoute le document joint (${doc.nom}) dans ses documents / pièces jointes, avec le libellé « ${titre} ».`,
    });
  }
  return doc?.id ?? null;
}

/** Mode démo : crée directement la mission d'une tâche directe, sans appeler Claude (aucun crédit). */
export async function missionDemo(db: SupabaseClient, ownerId: string, agentId: string, titreAgent: string, input: Record<string, string>) {
  const cible: Record<string, { type: Parameters<typeof creerMission>[2]["type"]; acces: TypeAcces; indice?: string }> = {
    facturation: { type: "facturer_logiciel", acces: "logiciel" },
    adaptation: { type: "adaptation_ordonnance", acces: "logiciel" },
    prise_en_charge: { type: "envoyer_pec", acces: "portail_mutuelle", indice: input.plateforme },
    commande_verres: { type: "commander_verres", acces: "verrier", indice: input.verrier },
  };
  const c = cible[agentId];
  if (!c) return null;
  return creerMission(db, ownerId, {
    type: c.type, titre: `Démo — ${titreAgent}${input.client ? ` — ${input.client}` : ""}`, acces: c.acces,
    indiceAcces: c.indice ?? null, autonomie: "totale", dossierId: null, donnees: { demo: true, ...input },
    instructions: `MODE DÉMO : faites la tâche vous-même, l'assistant observe. Données saisies : ${JSON.stringify(input)}`,
  });
}

/**
 * Une demande de prise en charge à ne pas refaire sur ce dossier : déjà envoyée ou accordée, ou une mission de
 * demande déjà en cours. Rend le message à écrire dans le fil (et la mission en cours), ou null.
 */
async function demandeDejaFaite(db: SupabaseClient, ownerId: string, dossierId: string): Promise<{ message: string; missionId: string | null } | null> {
  const { data: pecs } = await db.from("prises_en_charge").select("statut, numero_pec, organisme")
    .eq("owner_id", ownerId).eq("dossier_id", dossierId).order("created_at", { ascending: false });
  const envoyee = pecDejaEnvoyee(pecs ?? []);
  if (envoyee) return { message: messagePecDejaEnvoyee(envoyee), missionId: null };
  const enCours = await missionEnCoursDuDossier(db, ownerId, dossierId, { type: "dossier_pec_complet" });
  return enCours ? { message: messageDejaEnCours("Demande de prise en charge"), missionId: enCours } : null;
}

/**
 * Après chaque agent : ce que Claude doit faire lui-même sur le web
 * (envoyer / annuler la PEC, commander les verres, archiver chaque document).
 */
export async function missionsApresAgent(db: SupabaseClient, ownerId: string, ctx: {
  agentId: string; output: Record<string, unknown>; runId: string | null; dossierId: string | null;
  fichiers: Fichier[]; magasin: Record<string, unknown> | null; contientOrdonnance: boolean;
}): Promise<string | null> {
  const { agentId, output: o, dossierId, magasin } = ctx;
  let principale: string | null = null; // mission à ouvrir en direct
  const autonomie = String(magasin?.autonomie ?? "totale");
  const client = String(o.client_dossier ?? "client");
  const date = new Date().toISOString().slice(0, 10);

  // Ordonnance : déposée dans le logiciel puis supprimée de la plateforme
  if (ctx.contientOrdonnance && ctx.fichiers.length) {
    const ids: string[] = [];
    // Année de l'ordonnance lue par l'assistant (sinon l'année du jour)
    const anneeOrdonnance = anneeDe(o.date_ordonnance);
    for (const f of ctx.fichiers) {
      // Lu par l'assistant et inscrit « Lu par Miya ». Nommé d'après ce que dit le nom du fichier ; sans indice, ORDOS
      // seulement s'il est seul (dépôt groupé « ordonnance, carte mutuelle… » : les autres restent DOCUMENT)
      const genre = genreDuFichierLu(f.nom, ctx.fichiers.length === 1);
      const id = await rangerDocument(db, ownerId, dossierId,
        { nom: f.nom, type: f.type, contenu: Buffer.from(f.base64, "base64") }, "scan", true,
        { sujet: { genre }, annee: genre === "ordonnance" ? anneeOrdonnance : null, utilisation: entreeUtilisation("lu") });
      if (id && !ids.includes(id)) ids.push(id);
    }
    if (ids.length) {
      await creerMission(db, ownerId, {
        type: "archiver_document", titre: `Archiver l'ordonnance — ${client}`, acces: "logiciel", autonomie, dossierId,
        documentIds: ids,
        instructions: `Dans le logiciel du magasin, ouvre (ou crée) la fiche du client « ${client} » et ajoute l'ordonnance jointe dans les scans de la fiche (partie « Identité »). Si tu n'y arrives pas, termine en échec en expliquant pourquoi : Miya garde l'ordonnance 5 jours et demande à l'opticien de la scanner. Si le logiciel a un écran de saisie d'ordonnance, saisis aussi la prescription : ${JSON.stringify({ od: o.od, og: o.og, date: o.date_ordonnance, prescripteur: o.prescripteur })}.`,
      });
    }
  }

  if (agentId === "devis") {
    await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie, "Devis normalisé", `devis-${date}.pdf`, o, client);
  }

  if (agentId === "derogation") {
    await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie, "Demande de dérogation", `derogation-${date}.pdf`, o, client);
  }

  // Les champs manquants ne bloquent plus : le robot les cherche sur place ou demande la main en direct
  const aVerifier = [...((o.points_a_verifier as string[] | undefined) ?? []), ...((o.champs_manquants as string[] | undefined) ?? [])];
  const consigneDoutes = aVerifier.length
    ? `\nPoints à vérifier sur place : ${aVerifier.join(" ; ")}. Si une information du dossier manque ou si tu as un doute sur une donnée du client, appelle demander_prise_en_main en posant une question claire à l'opticien.`
    : "";

  if (agentId === "prise_en_charge") {
    // Plateforme incertaine (« à confirmer… ») : le robot la lit sur la carte mutuelle dans le logiciel
    const brute = String(o.plateforme ?? "");
    const sure = !!brute && brute.length <= 30 && !/confirmer|vérifier|je ne sais|^autre|\(/i.test(brute);
    const plateforme = sure ? brute : String(o.organisme ?? "").trim() || "tiers payant";
    // Une demande déjà envoyée ou accordée, ou déjà en cours, sur ce dossier : pas de nouvelle demande
    const dejaEnvoyee = o.operation === "demande" && dossierId ? await demandeDejaFaite(db, ownerId, dossierId) : null;
    if (dejaEnvoyee) {
      principale = dejaEnvoyee.missionId;
      await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot", texte: dejaEnvoyee.message });
    } else if (o.operation === "demande") {
      const { data: pec } = await db.from("prises_en_charge").insert({
        owner_id: ownerId, dossier_id: dossierId, run_id: ctx.runId, client_nom: client,
        organisme: o.organisme, plateforme, montant_demande: o.montant_demande_mutuelle, details: o,
      }).select("id").single();
      // Une seule mission, dans l'ordre : visite dans le logiciel → simulation → devis → PEC finale.
      // Le devis est calculé sur place (remboursement réel), selon les règles du magasin.
      const regles = (magasin?.parametres ?? {}) as Record<string, unknown>;
      // Mode d'envoi : défaut fixé par la créatrice, particularité du magasin (ex. « Almerys : par e-mail chez nous »)
      const envoi = await modeEnvoiPourPec(db, ownerId, plateforme, String(o.organisme ?? ""));
      const horsPlateforme = envoi.mode !== "plateforme";
      principale = await creerMission(db, ownerId, {
        type: "dossier_pec_complet", titre: `Dossier PEC complet — ${client} (${plateforme})`,
        acces: "logiciel", autresAcces: horsPlateforme ? [] : [{ acces: "portail_mutuelle", indice: plateforme, incertain: !sure }],
        autonomie, dossierId, pecId: pec?.id, donnees: { ...o, ...(horsPlateforme ? { mode_envoi_pec: envoi.mode } : {}) },
        instructions: instructionsDossierPec(o, client, plateforme, regles) + (horsPlateforme ? consigneHorsPlateforme(envoi.nom, envoi.mode) : "") +
          `\nÉtapes connues sur la plateforme : ${((o.etapes_portail as string[]) ?? []).join(" ; ") || "aucune"}.` +
          (sure ? "" : `\nLa plateforme exacte n'est pas connue (${brute || "non indiquée"}) : lis-la sur la carte mutuelle du client dans le logiciel. Si le site « ${plateforme} » de la mission n'est pas la bonne plateforme, ouvre-le quand même (c'est une recherche) et cherche l'espace professionnel de la plateforme lue sur la carte.`) +
          consigneDoutes,
      });
      if (dossierId) await db.from("dossiers").update({ etape: "devis" }).eq("id", dossierId);
      if (horsPlateforme) await tachePecHorsPlateforme(db, ownerId, { dossierId, pecId: pec?.id ?? null, client, envoi, details: o });
    } else {
      const { data: pec } = await db.from("prises_en_charge").select("id")
        .eq("owner_id", ownerId).eq("numero_pec", String(o.numero_pec ?? "")).limit(1).maybeSingle();
      if (pec) await db.from("prises_en_charge").update({ statut: "annulation_demandee", motif: o.motif_annulation ?? "" }).eq("id", pec.id);
      principale = await creerMission(db, ownerId, {
        type: "annuler_pec", titre: `Annulation de la prise en charge n° ${o.numero_pec ?? "?"} — ${client}`,
        acces: "portail_mutuelle", indiceAcces: plateforme, indiceIncertain: !sure, autonomie, dossierId, pecId: pec?.id ?? null, donnees: o,
        instructions: `Sur la plateforme ${plateforme}, retrouve la prise en charge n° ${o.numero_pec ?? "(chercher par bénéficiaire)"} de « ${client} » et annule-la. Motif : ${o.motif_annulation ?? "non précisé"}. Si l'annulation en ligne est impossible, utilise la messagerie de la plateforme avec ce message : ${o.message_mutuelle ?? ""}. Télécharge la confirmation d'annulation si elle est proposée.${consigneDoutes}`,
      });
    }
  }

  // La même opération déjà en cours sur ce dossier : ni facture, ni bon de commande, ni mission en double
  const AUTRES: Record<string, string> = { facturation: "facturer_logiciel", commande_verres: "commander_verres", adaptation: "adaptation_ordonnance" };
  const dejaEnCours = AUTRES[agentId] && dossierId ? await missionEnCoursDuDossier(db, ownerId, dossierId, { type: AUTRES[agentId], donnees: o }) : null;
  if (dejaEnCours) {
    await db.from("observations").insert({ owner_id: ownerId, dossier_id: dossierId, auteur: "ia", agent_id: "robot",
      texte: messageDejaEnCours({ facturation: "Facturation", commande_verres: "Commande de verres", adaptation: "Renouvellement adapté" }[agentId] ?? agentId) });
    return dejaEnCours;
  }

  // Facture : préparée en brouillon, puis saisie et télétransmise dans le logiciel du magasin par le robot. Elle ne
  // devient « émise » (et le dossier « Facturé ») qu'avec le numéro du logiciel : lib/facture-emission.ts.
  if (agentId === "facturation") {
    principale = await preparerFacture(db, ownerId, { dossierId, client, donnees: o }, async (numero) => {
      const css = String(o.regime ?? "").startsWith("css");
      const docId = await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie,
        `Facture ${numero}`, `facture-${numero}.pdf`, { numero, ...o }, client);
      return creerMission(db, ownerId, {
        type: "facturer_logiciel", titre: `Facturer et télétransmettre ${numero} — ${client}${css ? " (CSS)" : ""}`,
        acces: "logiciel", autonomie, dossierId, documentIds: docId ? [docId] : [], donnees: { numero, ...o },
        instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et crée la facture correspondant exactement à ces données : ${JSON.stringify({ numero, ...o })}.
${css ? "Le client est bénéficiaire de la Complémentaire santé solidaire (CSS, ex-CMU) : sélectionne ce régime / la complémentaire CSS, en tiers payant intégral, reste à charge 0. " : ""}Vérifie que les montants Sécurité sociale / complémentaire / client affichés par le logiciel correspondent avant de valider.
${o.teletransmission ? `Puis lance la télétransmission (feuille de soins électronique) et valide-la directement. SEULEMENT si le logiciel bloque en demandant une validation de l'opticien (application e-CPS, code), appelle attendre_validation_humaine avec la raison affichée ; sinon ne sollicite pas l'opticien. Vérifie à l'écran que l'envoi est accepté.` : "Pas de télétransmission demandée pour cette facture."}
Télécharge ensuite la facture et l'accusé / le lot de télétransmission s'ils sont proposés. Dans terminer_mission, mets dans « numero » le numéro de facture attribué par le logiciel (pas ${numero}, qui est la référence de Miya) et indique dans le compte rendu le numéro de lot ou de FSE. Sans numéro du logiciel, Miya garde la facture en brouillon, à confirmer par l'opticien.${consigneDoutes}`,
      });
    });
  }

  // Renouvellement adapté : lire l'ordonnance dans le logiciel et y reporter les nouvelles corrections
  if (agentId === "adaptation") {
    const correction = { od: o.od, og: o.og, ecart_pupillaire: o.ecart_pupillaire, remarque: o.commentaire };
    principale = await creerMission(db, ownerId, {
      type: "adaptation_ordonnance", titre: `Renouvellement adapté — ${client}`, acces: "logiciel", autonomie, dossierId,
      donnees: correction,
      instructions: `Dans le logiciel du magasin, ouvre la fiche du client « ${client} » et ouvre son ordonnance en cours.
1. Lis l'ordonnance (ouvre-la puis appelle lire_document ; sinon zoome sur l'écran) : prescripteur, date, correction OD / OG, mentions.
2. Vérifie qu'une adaptation par l'opticien est possible : ordonnance encore valable pour un renouvellement à la date du jour, pas de mention du prescripteur s'opposant à l'adaptation, âge du client compatible. Au moindre doute, appelle demander_prise_en_main.
3. Reporte les nouvelles corrections sur l'ordonnance, en tant que renouvellement / adaptation par l'opticien, datée d'aujourd'hui (${date}). Si le logiciel distingue la prescription du médecin et l'adaptation, ne modifie pas la prescription d'origine.
Nouvelles corrections : ${JSON.stringify(correction)}
4. Vérifie champ par champ à l'écran, enregistre, et télécharge l'ordonnance adaptée si le logiciel la propose.
Dans terminer_mission, indique l'ancienne correction lue et la nouvelle correction saisie.${consigneDoutes}`,
    });
  }

  if (agentId === "commande_verres") {
    const verrier = String(o.verrier ?? "");
    const docId = await pdfEtArchive(db, ownerId, dossierId, magasin, autonomie,
      "Bon de commande verres", `commande-verres-${date}.pdf`, o, client);
    principale = await creerMission(db, ownerId, {
      type: "commander_verres", titre: `Commande de verres ${verrier} — ${client}`,
      acces: "verrier", indiceAcces: verrier, autonomie, dossierId, documentIds: docId ? [docId] : [], donnees: o,
      instructions: `Sur le site de commande ${verrier}, passe la commande de verres avec exactement ces données : ${JSON.stringify(o)}. Référence de commande : ${o.reference_commande}. Valide la commande et relève le numéro de commande et la date de livraison annoncée.${consigneDoutes}`,
    });
    // Une mission de commande ne vaut pas commande (cahier, « Retour après accord ») : le dossier reste à son étape.
    // Il passe à « Commandé » quand la référence est confirmée dans le suivi de la vente ; le passage sur une
    // commande terminée avec son numéro dépend du robot (worker/robot.ts, lot Robot) et de son redéploiement.
  }
  return principale;
}
