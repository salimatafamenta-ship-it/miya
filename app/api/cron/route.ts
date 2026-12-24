import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { distillerLecons, envoisParMiya, executerTachesPlanifiees, ordonnancesTemporaires } from "@/lib/jobs";
import { fermerTicketsInactifs } from "@/lib/tickets-serveur";
import { suivreDocumentsManquants } from "@/lib/attente";
import { executerPlanifications } from "@/lib/savoirs";
import { confirmerFacturesEmises } from "@/lib/facture-emission";
import { lancerMissionsPrevues } from "@/lib/tache-serveur";
import { preparerPiecesAFacturer } from "@/lib/pieces-preparation-serveur";
import { classerAFacturerApresAccord } from "@/lib/a-facturer-apres-accord-serveur";
import { lancerFacturationsApresClassement } from "@/lib/facturation-apres-classement-serveur";
import { texteBilanFacturation } from "@/lib/facturation-apres-classement";
import { suivreLentillesEnAttente } from "@/lib/pec-mixte-serveur";

export const maxDuration = 300;

/** Secret de Vercel (variable CRON_SECRET) ou secret de l'horloge Supabase (coffre chiffré). */
async function autorise(req: NextRequest, admin: ReturnType<typeof createAdminClient>) {
  const recu = req.headers.get("authorization") ?? "";
  const attendu = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ""}`);
  const b = Buffer.from(recu);
  if (process.env.CRON_SECRET && attendu.length === b.length && timingSafeEqual(attendu, b)) return true;
  const jeton = recu.startsWith("Bearer ") ? recu.slice(7) : "";
  if (jeton.length !== 64) return false;
  const { data } = await admin.rpc("verifier_secret_cron", { t: jeton });
  return data === true;
}

// Appelé toutes les heures par pg_cron (Supabase) ; Vercel (3 h UTC) et le robot serveur servent de secours.
// Un seul passage par heure, quelle que soit l'horloge.
export async function GET(req: NextRequest) {
  const admin = createAdminClient();
  if (!(await autorise(req, admin))) return NextResponse.json({ error: "non autorisé" }, { status: 401 });
  const { data: tour } = await admin.rpc("prendre_passage_cron");
  const { passage, distiller } = (tour ?? {}) as { passage?: boolean; distiller?: boolean };
  if (!passage) return NextResponse.json({ bilan: ["déjà passé cette heure-ci"] });
  const bilan = await executerTachesPlanifiees(admin);
  bilan.push(`savoir-faire planifies:${await executerPlanifications(admin)}`);
  // Missions prévues à une date (« Dossier existant », « Tâche du magasin ») : elles partent le jour venu
  bilan.push(`missions prevues:${await lancerMissionsPrevues(admin).catch(() => "erreur")}`);
  // Factures confirmées par le logiciel (mission de facturation terminée avec son numéro) : brouillon → émise.
  // À chaque passage (horaire) ; la fiche du dossier fait de même à chaque ouverture. AVANT les ordonnances : une
  // facture « à facturer sur X » enregistrée à la fin de la mission garde l'ordonnance que le portail demande.
  bilan.push(`factures emises:${await confirmerFacturesEmises(admin, null)}`);
  // Factures que Miya doit envoyer elle-même : tâches (accès, vérification) et relance UNE fois après une panne passagère
  bilan.push(await envoisParMiya(admin));
  // « Quelques jours après l'accord (du lundi au vendredi) » : le dossier passe « À facturer » le jour venu, une seule
  // fois, seulement pour les magasins (ou les ventes, ou les tâches « Ventes à facturer ») qui ont cette règle, jamais
  // tant qu'une mission du dossier n'est pas finie ou réglée. Aucune facture n'est émise.
  bilan.push(`a facturer apres accord:${await classerAFacturerApresAccord(admin).then((b) => `${b.classes} classe(s) sur ${b.dossiers} dossier(s), ${b.magasins} magasin(s) avec la regle`).catch(() => "erreur")}`);
  // Dans la foulée, la facturation des dossiers que Miya vient de classer (et seulement eux), selon l'autorisation
  // « Facturer le dossier » du magasin : une seule fois par dossier, jamais s'il a une facture ou une mission de
  // facturation, ni s'il a été déplacé à la main ; quelques lancements par passage, le reste au passage suivant.
  bilan.push(`facturation apres classement:${await lancerFacturationsApresClassement(admin).then(texteBilanFacturation).catch(() => "erreur")}`);
  // Lunettes et lentilles (lib/pec-mixte.ts) : lentilles mises en attente d'après les visites lues par Miya, puis
  // demandes lentilles débloquées dès que les lunettes sont facturées (factures du passage à jour)
  bilan.push(await suivreLentillesEnAttente(admin).catch(() => "lentilles en attente:erreur"));
  bilan.push(await ordonnancesTemporaires(admin));
  // « À facturer sur les plateformes » : Miya lit les accords et documents douteux, et cherche les pièces absentes dans
  // le logiciel du magasin (lecture seule), en rattrapage des lignes déjà là (chaque magasin à part)
  bilan.push(`pieces a deposer:${await preparerPiecesAFacturer(admin, null).then((b) => `${b.magasins} magasins, ${b.accords} accords lus, ${b.documents} documents lus, ${b.recherches} recherches, ${b.finies} finies`).catch(() => "erreur")}`);
  bilan.push(await fermerTicketsInactifs(admin));
  bilan.push(await suivreDocumentsManquants(admin));
  // Amélioration continue : une fois par jour, à partir de 3 h (UTC)
  if (distiller) bilan.push(`lecons:${await distillerLecons(admin)}`);
  return NextResponse.json({ bilan });
}
