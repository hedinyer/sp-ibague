import "server-only";

import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAnonKey, getSupabaseUrl } from "@/lib/supabase/env";

// ponytail: un solo cliente por proceso (igual que anon.ts)
let adminClient: SupabaseClient | null = null;

/** Cliente admin: prefiere SUPABASE_SERVICE_ROLE_KEY; si no existe, usa anon. */
export function createAdminClient(): SupabaseClient {
  if (adminClient) return adminClient;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || getSupabaseAnonKey();
  adminClient = createClient(getSupabaseUrl(), key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
  return adminClient;
}
