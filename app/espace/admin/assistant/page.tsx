import { Plus } from "lucide-react";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { adminDb } from "@/lib/pilotage";
import { requireUser } from "@/lib/supabase/server";
import type { Bulle } from "@/lib/assistant-admin/affichage";
import { Chat } from "./Chat";
import { SupprimerConversation } from "./SupprimerConversation";
import { HistoriqueConversations } from "./HistoriqueConversations";

async function supprimerConversation(id: string) {
  "use server";
  const db = await adminDb();
  const { user } = await requireUser();
  await db.from("admin_conversations").delete().eq("id", id).eq("owner_id", user.id);
  revalidatePath("/espace/admin/assistant");
  redirect("/espace/admin/assistant");
}

/** L'entrée d'une action à confirmer reste côté serveur : le navigateur n'envoie que l'identifiant de l'action. */
const sansEntrees = (bulles: Bulle[]) => bulles.map((b) => ({
  ...b, actions: b.actions.map((a) => (a.confirmation ? { ...a, confirmation: { texte: a.confirmation.texte, etat: a.confirmation.etat } } : a)),
}));

/** Assistant Admin : on lui demande en français, il crée ou modifie ce qu'il faut avec les outils de pilotage. */
export default async function Assistant({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  const db = await adminDb();
  const { user } = await requireUser();
  const [{ data: conversations }, { data: courante }] = await Promise.all([
    db.from("admin_conversations").select("id, titre, updated_at").eq("owner_id", user.id).order("updated_at", { ascending: false }).limit(50),
    c ? db.from("admin_conversations").select("id, affichage").eq("id", c).eq("owner_id", user.id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return (
    <div className="assistant-espace">
      <HistoriqueConversations>
        <Link href="/espace/admin/assistant" className="nouvelle-conv"><Plus size={18} strokeWidth={1.75} aria-hidden />Nouvelle conversation</Link>
        <ul>
          {(conversations ?? []).map((x) => (
            <li key={x.id} className={x.id === courante?.id ? "actif" : ""}>
              <Link href={`/espace/admin/assistant?c=${x.id}`} title={x.titre}>{x.titre}</Link>
              <SupprimerConversation action={supprimerConversation.bind(null, x.id)} titre={x.titre} />
            </li>
          ))}
        </ul>
      </HistoriqueConversations>
      <Chat key={courante?.id ?? "nouvelle"} conversationId={courante?.id ?? null} initial={sansEntrees((courante?.affichage ?? []) as Bulle[])} />
    </div>
  );
}
