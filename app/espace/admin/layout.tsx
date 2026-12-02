import { redirect } from "next/navigation";
import { requireUser } from "@/lib/supabase/server";
import { OngletsAdmin } from "./OngletsAdmin";

/** Espace Admin : réservé au créateur de Miya (app_metadata.role = 'admin'). */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requireUser();
  if (user.app_metadata?.role !== "admin") redirect("/espace");
  return (
    <div className="stack-lg">
      <OngletsAdmin />
      {children}
    </div>
  );
}
