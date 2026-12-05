import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Le budget IA se lit et s'écrit toujours avec la clé serveur (tables fermées aux comptes connectés)
let client: ReturnType<typeof createAdminClient> | null = null;
export const dbBudget = () => (client ??= createAdminClient());
