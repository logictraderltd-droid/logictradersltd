import type { User as SupabaseAuthUser } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase";
import { requireEmailAdmin } from "@/lib/email-admin";
import { NextResponse } from "next/server";

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function GET() {
  try {
    const auth = await requireEmailAdmin();
    if ("response" in auth) return auth.response;

    const admin = createAdminClient();
    const users: SupabaseAuthUser[] = [];
    const perPage = 1000;
    for (let page = 1; ; page += 1) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
      if (error) throw error;
      if (!Array.isArray(data.users)) {
        throw new Error(`Supabase Auth returned no user list for page ${page}.`);
      }
      users.push(...data.users);
      if (data.users.length < perPage) break;
    }

    const ids = users.map((user) => user.id);
    const profiles = new Map<string, { full_name: string | null; role: string | null; created_at: string | null }>();
    for (let offset = 0; offset < ids.length; offset += 500) {
      const chunk = ids.slice(offset, offset + 500);
      const { data, error } = await admin
        .from("users")
        .select("id,full_name,role,created_at")
        .in("id", chunk);
      if (error) throw error;
      for (const row of data || []) profiles.set(row.id, row);
    }

    const header = ["id", "email", "full_name", "role", "created_at"];
    const lines = [header.map(csvCell).join(",")];
    for (const user of users) {
      const profile = profiles.get(user.id);
      lines.push([
        user.id,
        user.email || "",
        profile?.full_name || (typeof user.user_metadata?.full_name === "string" ? user.user_metadata.full_name : ""),
        profile?.role || "",
        profile?.created_at || user.created_at || "",
      ].map(csvCell).join(","));
    }

    return new NextResponse(`\uFEFF${lines.join("\r\n")}`, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="logictradersltd-users-${new Date().toISOString().slice(0, 10)}.csv"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Unable to export registered users:", error);
    return NextResponse.json({ error: "Unable to export registered users." }, { status: 500 });
  }
}
