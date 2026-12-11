import { NextResponse } from "next/server";
import { revokeOtherSessions } from "@/lib/auth-sessions";
import { createServerSupabaseClient } from "@/lib/supabase-server";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user }, error: userError } = await supabase.auth.getUser();
    if (userError || !user) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }

    const { data: { session }, error: sessionError } = await supabase.auth.getSession();
    if (sessionError) throw sessionError;
    if (!session?.access_token || session.user.id !== user.id) {
      return NextResponse.json({ error: "Your session could not be verified." }, { status: 401 });
    }

    await revokeOtherSessions(session.access_token);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unable to end other sign-in sessions:", error);
    return NextResponse.json({ error: "Unable to securely finish sign-in. Please try again." }, { status: 503 });
  }
}
