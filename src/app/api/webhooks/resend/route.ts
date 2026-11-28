import { createAdminClient } from "@/lib/supabase";
import { NextResponse } from "next/server";
import { Webhook } from "svix";

function getString(value: unknown) {
  return typeof value === "string" ? value : "";
}

export async function POST(request: Request) {
  try {
    const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
    if (!secret) return NextResponse.json({ error: "Webhook secret is not configured." }, { status: 500 });
    const rawBody = await request.text();
    const webhook = new Webhook(secret);
    let event: any;
    try {
      event = webhook.verify(rawBody, {
        "svix-id": request.headers.get("svix-id") || "",
        "svix-timestamp": request.headers.get("svix-timestamp") || "",
        "svix-signature": request.headers.get("svix-signature") || "",
      });
    } catch {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
    }

    const eventType = getString(event.type);
    const eventId = getString(request.headers.get("svix-id")) || getString(event.id);
    if (!eventId) return NextResponse.json({ error: "Missing webhook event ID." }, { status: 400 });

    const admin = createAdminClient();
    const { error: insertError } = await admin
      .from("email_webhook_events")
      .upsert({
        provider_event_id: eventId,
        event_type: eventType,
        payload: event,
        processed_at: new Date().toISOString(),
      }, { onConflict: "provider_event_id", ignoreDuplicates: true });
    if (insertError) throw insertError;

    const data = event.data || {};
    const providerId = getString(data.email_id) || getString(data.id);
    const recipients = Array.isArray(data.to)
      ? data.to.map((item: unknown) => getString(item).toLowerCase()).filter(Boolean)
      : [];

    let recipientQuery = admin
      .from("email_campaign_recipients")
      .select("id,email");
    if (providerId) recipientQuery = recipientQuery.eq("provider_message_id", providerId);
    else if (recipients.length) recipientQuery = recipientQuery.in("email", recipients);
    else return NextResponse.json({ received: true });
    const { data: rows, error: recipientError } = await recipientQuery.limit(100);
    if (recipientError) throw recipientError;

    if (eventType === "email.delivered") {
      for (const row of rows || []) {
        await admin.from("email_campaign_recipients").update({
          status: "delivered",
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
      }
    } else if (eventType === "email.bounced" || eventType === "email.complained") {
      for (const row of rows || []) {
        await admin.from("email_campaign_recipients").update({
          status: "bounced",
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
        await admin.from("email_suppressions").upsert({
          email: row.email,
          reason: eventType === "email.complained" ? "complaint" : "bounce",
          source: "resend-webhook",
          updated_at: new Date().toISOString(),
        }, { onConflict: "email" });
      }
    } else if (eventType === "email.failed") {
      for (const row of rows || []) {
        await admin.from("email_campaign_recipients").update({
          status: "failed",
          last_error: "Resend reported delivery failure",
          updated_at: new Date().toISOString(),
        }).eq("id", row.id);
      }
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Unable to process Resend webhook:", error);
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
