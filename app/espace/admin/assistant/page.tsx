import { adminDb } from "@/lib/pilotage";
import { requireUser } from "@/lib/supabase/server";
import type { Bulle } from "@/lib/assistant-admin/affichage";
import { Chat } from "./Chat";

/** L'entrée d'une action à confirmer reste côté serveur : le navigateur n'envoie que l'identifiant de l'action. */
const sansEntrees = (bulles: Bulle[]) => bulles.map((b) => ({
  ...b, actions: b.actions.map((a) => (a.confirmation ? { ...a, confirmation: { texte: a.confirmation.texte, etat: a.confirmation.etat } } : a)),
}));

/** Assistant Admin : on lui demande en français, il crée ou modifie ce qu'il faut avec les outils de pilotage. */
export default async function Assistant({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const db = await adminDb();
  const { user } = await requireUser();
  const { data: courante } = c
    ? await db.from("admin_conversations").select("id, titre, affichage").eq("id", c).eq("owner_id", user.id).maybeSingle()
    : { data: null };

  return (
    <div className="assistant-espace">
      <Chat key={courante?.id ?? "nouvelle"} conversationId={courante?.id ?? null} titre={courante?.titre} ownerId={user.id} initial={sansEntrees((courante?.affichage ?? []) as Bulle[])} />
    </div>
  );
}
