import "server-only";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import nodemailer from "nodemailer";
import { createAdminClient } from "@/lib/supabase/admin";
import { dechiffrer } from "@/lib/crypto";
import { conserverFichiers, executerAgent, type Fichier } from "@/lib/agents/run";
import { creerTache } from "@/lib/taches-ecriture";
import { emailNonLu, tacheEmailNonLu } from "@/lib/email-non-lu";

const MAX_PAR_RELEVE = 20;
const TYPES_PJ = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif"];
const TAILLE_MAX_PJ = 8 * 1024 * 1024;

async function boite(ownerId: string) {
  const admin = createAdminClient();
  const { data } = await admin.from("boites_mail").select("*").eq("owner_id", ownerId).maybeSingle();
  if (!data) return null;
  return { admin, b: data, motDePasse: dechiffrer(data.mot_de_passe_chiffre) };
}

/** Teste les identifiants IMAP avant de les enregistrer. */
export async function testerImap(cfg: { host: string; port: number; user: string; pass: string }) {
  const client = new ImapFlow({ host: cfg.host, port: cfg.port, secure: true, auth: { user: cfg.user, pass: cfg.pass }, logger: false });
  await client.connect();
  await client.logout();
}

/**
 * Relève les nouveaux emails, les fait trier par l'agent « courrier »,
 * crée les tâches et prépare les réponses. Retourne le nombre d'emails traités.
 */
export async function releverEmails(ownerId: string): Promise<number> {
  const ctx = await boite(ownerId);
  if (!ctx) return 0;
  const { admin, b, motDePasse } = ctx;

  const client = new ImapFlow({
    host: b.imap_host, port: b.imap_port, secure: true,
    auth: { user: b.utilisateur, pass: motDePasse }, logger: false,
  });
  await client.connect();

  const messages: { uid: number; source: Buffer }[] = [];
  let dernierUid = Number(b.dernier_uid);
  const lock = await client.getMailboxLock("INBOX");
  try {
    const mailbox = client.mailbox;
    const uidNext = mailbox ? Number(mailbox.uidNext) : 1;
    // Première connexion : on ne reprend que les derniers emails
    const depart = dernierUid > 0 ? dernierUid + 1 : Math.max(1, uidNext - MAX_PAR_RELEVE);
    if (depart < uidNext) {
      for await (const msg of client.fetch(`${depart}:*`, { uid: true, source: true }, { uid: true })) {
        if (msg.uid >= depart && msg.source) messages.push({ uid: msg.uid, source: msg.source });
      }
    }
  } finally {
    lock.release();
    await client.logout();
  }

  let traites = 0;
  for (const m of messages.sort((a, b) => a.uid - b.uid).slice(0, MAX_PAR_RELEVE)) {
    dernierUid = Math.max(dernierUid, m.uid);
    const mail = await simpleParser(m.source);
    const messageId = mail.messageId ?? `uid-${m.uid}`;
    const expediteur = mail.from?.text ?? "";
    const contenu = (mail.text ?? "").slice(0, 12000);

    // Toutes les pièces jointes (photos comprises) sont conservées ; Claude lit les images et PDF
    const pieces: Fichier[] = mail.attachments
      .filter((a) => a.size <= 15 * 1024 * 1024)
      .map((a) => ({ nom: a.filename ?? "piece-jointe", type: a.contentType, base64: a.content.toString("base64") }));
    const fichiers = pieces
      .filter((f) => TYPES_PJ.includes(f.type) && Buffer.byteLength(f.base64, "base64") <= TAILLE_MAX_PJ)
      .slice(0, 3);

    // Une analyse qui plante compte comme un échec : l'email est rangé « non lu », la relève continue
    const res = await executerAgent(admin, ownerId, "courrier", {
      texte: `De : ${expediteur}\nObjet : ${mail.subject ?? ""}\nDate : ${mail.date?.toISOString() ?? ""}\n` +
        `Pièces jointes : ${pieces.map((p) => p.nom).join(", ") || "aucune"}\n\n${contenu}`,
    }, fichiers, { conserver: false }).catch(() => ({ ok: false as const }));
    if (!res.ok) {
      // Analyse impossible : l'email est quand même rangé « à traiter » avec une tâche, jamais perdu. Un email déjà
      // rangé (même message_id) n'est pas touché.
      const { data: garde } = await admin.from("emails").upsert(emailNonLu({
        ownerId, messageId, expediteur, sujet: mail.subject ?? "", recuLe: mail.date?.toISOString() ?? null, contenu,
      }), { onConflict: "owner_id,message_id", ignoreDuplicates: true }).select("id").maybeSingle();
      if (garde) await creerTache(admin, ownerId, tacheEmailNonLu({ expediteur, sujet: mail.subject ?? "", emailId: garde.id as string }));
      continue;
    }
    // Pièces jointes conservées, sauf si l'email contient une ordonnance (jamais hébergée)
    const ordonnance = (res.output as { contient_ordonnance?: boolean }).contient_ordonnance === true;
    if (pieces.length && !ordonnance) await conserverFichiers(admin, ownerId, res.dossierId, pieces, "email");
    const o = res.output as {
      categorie: string; resume: string; action: string; action_requise: boolean; urgence: string;
      reponse_objet: string | null; reponse: string | null; contient_bon_de_livraison: boolean;
    };

    const { data: email } = await admin.from("emails").upsert({
      owner_id: ownerId, message_id: messageId, expediteur, sujet: mail.subject ?? "",
      recu_le: mail.date?.toISOString() ?? null, categorie: o.categorie, resume: o.resume,
      action: o.action, urgence: o.urgence, contenu,
      reponse_objet: o.reponse_objet ?? `Re: ${mail.subject ?? ""}`, reponse: o.reponse ?? "",
      statut: o.action_requise || o.reponse ? "a_traiter" : "classe", run_id: res.runId,
    }, { onConflict: "owner_id,message_id" }).select("id").single();

    if (o.action_requise && email) {
      await creerTache(admin, ownerId, {
        type: "email", source: "email",
        titre: `${o.urgence === "haute" ? "" : ""}Email ${o.categorie} : ${mail.subject ?? ""}`.slice(0, 200),
        detail: `${o.resume}\n→ ${o.action}`, lien: { email_id: email.id }, dossier_id: res.dossierId,
      });
    }

    // Bon de livraison fournisseur en pièce jointe : on prépare l'entrée en stock
    if (o.contient_bon_de_livraison && fichiers.length) {
      const stock = await executerAgent(admin, ownerId, "stock", {}, fichiers, { conserver: false });
      if (stock.ok) {
        const nb = (stock.output.montures as unknown[]).length;
        await creerTache(admin, ownerId, {
          type: "stock", source: "email",
          titre: `${nb} monture(s) reçue(s) à ajouter au stock`,
          detail: `Bon de livraison reçu de ${expediteur}`, lien: { run_id: stock.runId, stock: stock.output },
        });
      }
    }
    traites++;
  }

  await admin.from("boites_mail").update({ dernier_uid: dernierUid }).eq("owner_id", ownerId);
  return traites;
}

/** Envoie un email depuis la boîte de l'opticien (après validation de sa part). */
export async function envoyerEmail(
  ownerId: string,
  msg: { to: string; subject: string; text: string; inReplyTo?: string; pieces?: { filename: string; content: Buffer; contentType?: string }[] },
) {
  const ctx = await boite(ownerId);
  if (!ctx) throw new Error("Aucune boîte mail connectée.");
  const { b, motDePasse } = ctx;
  const transport = nodemailer.createTransport({
    host: b.smtp_host, port: b.smtp_port, secure: b.smtp_port === 465,
    auth: { user: b.utilisateur, pass: motDePasse },
  });
  await transport.sendMail({
    from: b.email, to: msg.to, subject: msg.subject, text: msg.text,
    ...(msg.pieces?.length ? { attachments: msg.pieces } : {}),
    ...(msg.inReplyTo ? { inReplyTo: msg.inReplyTo, references: msg.inReplyTo } : {}),
  });
}
