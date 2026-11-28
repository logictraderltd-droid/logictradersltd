import { createAdminClient } from "@/lib/supabase";
import { requireEmailAdmin } from "@/lib/email-admin";
import { NextResponse } from "next/server";

export async function GET(_request: Request, { params }: { params: { campaignId: string } }) {
  try {
    const auth = await requireEmailAdmin();
    if ("response" in auth) return auth.response;
    const admin = createAdminClient();
    const { data: campaign, error } = await admin
      .from("email_campaigns")
      .select("*")
      .eq("id", params.campaignId)
      .maybeSingle();
    if (error) throw error;
    if (!campaign) return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    const { data: recipients, error: recipientError } = await admin
      .from("email_campaign_recipients")
      .select("email,status,provider_message_id,attempts,last_error,updated_at")
      .eq("campaign_id", campaign.id)
      .order("updated_at", { ascending: false })
      .limit(1000);
    if (recipientError) throw recipientError;
    return NextResponse.json({ campaign, recipients: recipients || [] });
  } catch (error) {
    console.error("Unable to load email campaign:", error);
    return NextResponse.json({ error: "Unable to load campaign details." }, { status: 500 });
  }
}
