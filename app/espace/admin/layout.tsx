import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";

/** Espace Admin : réservé au créateur de Miya (app_metadata.role = 'admin'). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return (
    <div className="stack-lg">
      <nav className="onglets-admin" aria-label="Espace admin">
        <Link href="/espace/admin/taches">🧩 Tâches de Miya</Link>
        <Link href="/espace/admin">📚 Leçons et propositions</Link>
        <Link href="/espace/apprendre">🎓 Savoir-faire du robot</Link>
      </nav>
      {children}
    </div>
  );
}
