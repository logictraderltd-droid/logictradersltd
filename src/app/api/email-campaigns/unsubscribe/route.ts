import { createAdminClient } from "@/lib/supabase";
import { isValidEmail } from "@/lib/email";
import { createHmac, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";

function decodeToken(token: string) {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  const secret = process.env.EMAIL_UNSUBSCRIBE_SECRET?.trim();
  if (!secret) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest("base64url");
  const sigBuffer = Buffer.from(signature);
  const expBuffer = Buffer.from(expected);
  if (sigBuffer.length !== expBuffer.length || !timingSafeEqual(sigBuffer, expBuffer)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.email || !isValidEmail(payload.email)) return null;
    if (typeof payload.exp !== "number" || payload.exp < Date.now()) return null;
    return payload.email.toLowerCase();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const token = typeof body.token === "string" ? body.token : "";
    const email = decodeToken(token);
    if (!email) return NextResponse.json({ error: "Invalid or expired unsubscribe link." }, { status: 400 });
    const admin = createAdminClient();
    await admin.from("email_suppressions").upsert({
      email,
      reason: "unsubscribe",
      source: "unsubscribe-link",
      updated_at: new Date().toISOString(),
    }, { onConflict: "email" });

    const { data: user } = await admin
      .from("users")
      .select("id")
      .eq("email", email)
      .maybeSingle();
    if (user) {
      await admin.from("marketing_consent").upsert({
        user_id: user.id,
        consented: false,
        consent_source: "unsubscribe",
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Unable to process unsubscribe:", error);
    return NextResponse.json({ error: "Unable to process unsubscribe." }, { status: 500 });
  }
}

