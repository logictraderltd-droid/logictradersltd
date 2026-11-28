import { createAdminClient } from "@/lib/supabase";
import { getResendClient, getResendSender, isValidEmail, createUnsubscribeToken } from "@/lib/email";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
    }
  }

  try {
    const admin = createAdminClient();
    const now = new Date().toISOString();
    const { data: campaigns, error: campaignError } = await admin
      .from("email_campaigns")
      .select("id,campaign_type,subject,preview_text,html_body,text_body,status")
      .in("status", ["queued", "sending"])
      .order("created_at", { ascending: true })
      .limit(5);
    if (campaignError) throw campaignError;

    let processed = 0;
    let accepted = 0;
    let failed = 0;
    for (const campaign of campaigns || []) {
      if (campaign.status === "queued") {
        await admin
          .from("email_campaigns")
          .update({ status: "sending", started_at: now, updated_at: now })
          .eq("id", campaign.id);
      }

      const { data: recipients, error: recipientError } = await admin
        .from("email_campaign_recipients")
        .select("id,user_id,email,attempts,status")
        .eq("campaign_id", campaign.id)
        .in("status", ["queued", "sending"])
        .or(`next_attempt_at.is.null,next_attempt_at.lte.${now}`)
        .limit(25);
      if (recipientError) throw recipientError;

      for (const recipient of recipients || []) {
        processed += 1;
        if (!isValidEmail(recipient.email)) {
          await admin
            .from("email_campaign_recipients")
            .update({ status: "failed", last_error: "Invalid recipient email", updated_at: now })
            .eq("id", recipient.id);
          failed += 1;
          continue;
        }

        const { data: suppression } = await admin
          .from("email_suppressions")
          .select("email")
          .eq("email", recipient.email)
          .maybeSingle();
        if (suppression) {
          await admin
            .from("email_campaign_recipients")
            .update({ status: "suppressed", updated_at: now })
            .eq("id", recipient.id);
          continue;
        }

        if (campaign.campaign_type === "marketing") {
          if (!recipient.user_id) {
            await admin
              .from("email_campaign_recipients")
              .update({ status: "suppressed", updated_at: now })
              .eq("id", recipient.id);
            continue;
          }
          const { data: consent } = await admin
            .from("marketing_consent")
            .select("consented")
            .eq("user_id", recipient.user_id)
            .maybeSingle();
          if (consent?.consented !== true) {
            await admin
              .from("email_campaign_recipients")
              .update({ status: "suppressed", updated_at: now })
              .eq("id", recipient.id);
            continue;
          }
        }

        await admin
          .from("email_campaign_recipients")
          .update({ status: "sending", attempts: recipient.attempts + 1, updated_at: now })
          .eq("id", recipient.id);

        try {
          const resend = getResendClient();
          const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
          const unsubscribeUrl = appUrl
            ? `${appUrl.replace(/\/$/, "")}/unsubscribe?token=${encodeURIComponent(createUnsubscribeToken(recipient.email))}`
            : "";
          const footerHtml = campaign.campaign_type === "marketing" && unsubscribeUrl
            ? `<div style="margin-top:24px;font-size:12px;color:#777"><a href="${unsubscribeUrl}">Unsubscribe</a></div>`
            : "";
          const footerText = campaign.campaign_type === "marketing" && unsubscribeUrl
            ? `\n\nUnsubscribe: ${unsubscribeUrl}`
            : "";
          const escapedPreview = campaign.preview_text
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
          const previewPrefix = escapedPreview
            ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapedPreview}</div>`
            : "";
          const result = await resend.emails.send({
            from: getResendSender(),
            to: [recipient.email],
            subject: campaign.subject,
            html: `${previewPrefix}${campaign.html_body}${footerHtml}`,
            text: `${campaign.text_body}${footerText}`,
            headers: {
              "X-Entity-Ref-ID": `campaign-${campaign.id}-${recipient.id}`,
              "Idempotency-Key": `campaign-${campaign.id}-${recipient.id}`,
            },
          });
          if (result.error) throw new Error(result.error.message);
          await admin
            .from("email_campaign_recipients")
            .update({
              status: "accepted",
              provider_message_id: result.data?.id || null,
              last_error: null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", recipient.id);
          accepted += 1;
        } catch (sendError) {
          const attempts = recipient.attempts + 1;
          const message = sendError instanceof Error ? sendError.message : "Email delivery failed";
          if (attempts >= 3) {
            await admin
              .from("email_campaign_recipients")
              .update({ status: "failed", attempts, last_error: message, updated_at: new Date().toISOString() })
              .eq("id", recipient.id);
          } else {
            const backoffSeconds = 30 * (2 ** (attempts - 1));
            await admin
              .from("email_campaign_recipients")
              .update({
                status: "queued",
                attempts,
                last_error: message,
                next_attempt_at: new Date(Date.now() + backoffSeconds * 1000).toISOString(),
                updated_at: new Date().toISOString(),
              })
              .eq("id", recipient.id);
          }
          failed += 1;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }

      const { data: remaining } = await admin
        .from("email_campaign_recipients")
        .select("id")
        .eq("campaign_id", campaign.id)
        .in("status", ["queued", "sending"]);
      if (!remaining?.length) {
        const { data: statusRows } = await admin
          .from("email_campaign_recipients")
          .select("status")
          .eq("campaign_id", campaign.id);
        const counts = (statusRows || []).reduce((acc, row) => {
          acc[row.status] = (acc[row.status] || 0) + 1;
          return acc;
        }, {} as Record<string, number>);
        await admin
          .from("email_campaigns")
          .update({
            status: "completed",
            queued_count: counts.queued || 0,
            accepted_count: counts.accepted || 0,
            delivered_count: counts.delivered || 0,
            bounced_count: counts.bounced || 0,
            failed_count: counts.failed || 0,
            suppressed_count: counts.suppressed || 0,
            completed_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq("id", campaign.id);
      }
    }

    return NextResponse.json({ success: true, processed, accepted, failed });
  } catch (error) {
    console.error("Email campaign worker failed:", error);
    return NextResponse.json({ error: "Email campaign worker failed." }, { status: 500 });
  }
}
