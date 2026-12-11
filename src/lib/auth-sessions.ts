import { createAdminClient } from "@/lib/supabase";

export async function revokeOtherSessions(accessToken: string) {
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.signOut(accessToken, "others");
  if (error) throw error;
}
