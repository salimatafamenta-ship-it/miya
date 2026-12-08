/**
 * Ticket ouvert automatiquement par Miya quand elle bloque pour une raison TECHNIQUE sur un site
 * (bouton introuvable, écran inconnu, site modifié). L'opticien n'a pas à former Miya : l'équipe Miya
 * (la créatrice) est prévenue et apprend le site. Un seul ticket ouvert par mission.
 * À appeler avec un client serveur (service) : le filtre sur le magasin est toujours appliqué ici.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = { from: (t: string) => any };

export async function ouvrirTicketBlocage(db: Db, t: {
  ownerId: string; missionId: string; dossierId: string | null; titreMission: string; site: string; raison: string;
}): Promise<number | null> {
  const raison = t.raison.trim().slice(0, 1500) || "Blocage technique sans précision.";
  const { data: deja } = await db.from("tickets").select("id, numero").eq("owner_id", t.ownerId).eq("mission_id", t.missionId)
    .neq("statut", "resolu").limit(1).maybeSingle();
  if (deja) {
    await db.from("ticket_messages").insert({ ticket_id: deja.id, owner_id: t.ownerId, auteur_role: "miya", auteur_nom: "Miya", texte: `Nouveau blocage : ${raison}`, pieces: [] });
    await db.from("tickets").update({ non_lu_admin: true, updated_at: new Date().toISOString() }).eq("id", deja.id);
    return deja.numero as number;
  }
  const { data: cree } = await db.from("tickets").insert({
    owner_id: t.ownerId, auteur_nom: "Miya", categorie: "erreur_miya", urgence: "normale",
    titre: `Miya bloquée sur ${t.site || "un site"} : ${t.titreMission}`.slice(0, 200),
    mission_id: t.missionId, dossier_id: t.dossierId, non_lu_admin: true,
    contexte: { source: "robot", type: "blocage_technique", site: t.site },
  }).select("id, numero").single();
  if (!cree) return null;
  await db.from("ticket_messages").insert({
    ticket_id: cree.id, owner_id: t.ownerId, auteur_role: "miya", auteur_nom: "Miya",
    texte: `Blocage technique pendant la mission « ${t.titreMission} » sur « ${t.site} » : ${raison}\n` +
      "Le magasin n'a rien à faire : Miya doit apprendre ce passage (procédure de la plateforme).",
    pieces: [],
  });
  return cree.numero as number;
}
