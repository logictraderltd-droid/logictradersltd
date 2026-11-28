import { createAdminClient } from "@/lib/supabase";
import { requireEmailAdmin } from "@/lib/email-admin";
import { listRegisteredRecipients } from "@/lib/email-recipients";
import { NextResponse } from "next/server";

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

export async function GET() {
  try {
    const auth = await requireEmailAdmin();
    if ("response" in auth) return auth.response;
    const recipients = await listRegisteredRecipients();
    const admin = createAdminClient();
    const ids = recipients.map((recipient) => recipient.id);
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
    for (const recipient of recipients) {
      const profile = profiles.get(recipient.id);
      lines.push([
        recipient.id,
        recipient.email,
        profile?.full_name || recipient.name || "",
        profile?.role || "",
        profile?.created_at || "",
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
