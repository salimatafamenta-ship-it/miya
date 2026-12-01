import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Client serveur avec la clé secrète : contourne la RLS.
 * Utilisé UNIQUEMENT par les tâches planifiées (cron) et la boîte mail.
 * Chaque requête doit filtrer explicitement sur owner_id.
 */
export function createAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
