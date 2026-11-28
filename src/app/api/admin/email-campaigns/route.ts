import { createAdminClient } from "@/lib/supabase";
import { requireEmailAdmin } from "@/lib/email-admin";
import { getRecipientEligibility } from "@/lib/email-recipients";
import { getResendClient, getResendSender, isValidEmail, sanitizeEmailHtml } from "@/lib/email";
import { NextResponse } from "next/server";

function cleanText(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export async function GET() {
  try {
    const auth = await requireEmailAdmin();
    if ("response" in auth) return auth.response;
    const admin = createAdminClient();
    const { data: campaigns, error } = await admin
      .from("email_campaigns")
      .select("id,campaign_type,subject,status,total_recipients,queued_count,accepted_count,delivered_count,bounced_count,failed_count,suppressed_count,created_at,started_at,completed_at")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw error;

    return NextResponse.json({ campaigns: campaigns || [] });
  } catch (error) {
    console.error("Unable to load email campaigns:", error);
    return NextResponse.json({ error: "Unable to load email campaigns." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireEmailAdmin();
    if ("response" in auth) return auth.response;
    const body = await request.json();
    const action = body.action;
    const campaignType = body.campaignType;
    if (campaignType !== "announcement" && campaignType !== "marketing") {
      return NextResponse.json({ error: "Choose announcement or marketing." }, { status: 400 });
    }

    if (action === "preview") {
      const recipients = await getRecipientEligibility(campaignType);
      const allRecipients = await import("@/lib/email-recipients").then((module) =>
        module.listRegisteredRecipients()
      );
      return NextResponse.json({
        recipientCount: recipients.length,
        excludedCount: Math.max(0, allRecipients.length - recipients.length),
      });
    }

    const subject = cleanText(body.subject, 200);
    const previewText = cleanText(body.previewText, 250);
    const htmlBody = cleanText(body.htmlBody, 250000);
    const textBody = cleanText(body.textBody, 50000);
    if (!subject || !htmlBody) {
      return NextResponse.json({ error: "Subject and email body are required." }, { status: 400 });
    }

    if (action === "test") {
      const testEmail = cleanText(body.testEmail || auth.user.email, 254).toLowerCase();
      if (!isValidEmail(testEmail)) return NextResponse.json({ error: "Enter a valid test email address." }, { status: 400 });
      const resend = getResendClient();
      const result = await resend.emails.send({
        from: getResendSender(),
        to: [testEmail],
        subject: `[TEST] ${subject}`,
        html: sanitizeEmailHtml(htmlBody),
        text: textBody || htmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
      });
      if (result.error) throw new Error(result.error.message);
      return NextResponse.json({ success: true, providerMessageId: result.data?.id });
    }

    if (action !== "send") {
      return NextResponse.json({ error: "Unsupported campaign action." }, { status: 400 });
    }
    if (body.confirm !== true) {
      return NextResponse.json({ error: "Explicit send confirmation is required." }, { status: 400 });
    }

    const recipients = await getRecipientEligibility(campaignType);
    if (!recipients.length) {
      return NextResponse.json({ error: "No eligible recipients remain for this campaign." }, { status: 409 });
    }

    const admin = createAdminClient();
    const { data: campaign, error: campaignError } = await admin
      .from("email_campaigns")
      .insert({
        created_by: auth.user.id,
        campaign_type: campaignType,
        subject,
        preview_text: previewText,
        html_body: sanitizeEmailHtml(htmlBody),
        text_body: textBody || htmlBody.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
        status: "queued",
        total_recipients: recipients.length,
        queued_count: recipients.length,
      })
      .select("id")
      .single();
    if (campaignError) throw campaignError;

    const recipientRows = recipients.map((recipient) => ({
      campaign_id: campaign.id,
      user_id: recipient.id,
      email: recipient.email,
      status: "queued",
      next_attempt_at: new Date().toISOString(),
    }));
    for (let offset = 0; offset < recipientRows.length; offset += 500) {
      const { error } = await admin
        .from("email_campaign_recipients")
        .upsert(recipientRows.slice(offset, offset + 500), {
          onConflict: "campaign_id,email",
          ignoreDuplicates: false,
        });
      if (error) throw error;
    }

    return NextResponse.json({ success: true, campaignId: campaign.id, recipientCount: recipients.length });
  } catch (error) {
    console.error("Unable to process email campaign:", error);
    return NextResponse.json({ error: "Unable to process the email campaign." }, { status: 500 });
  }
}
