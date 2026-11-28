import { createAdminClient } from "@/lib/supabase";
import { isValidEmail } from "@/lib/email";

export type CampaignRecipient = {
  id: string;
  email: string;
  name: string | null;
};

export async function listRegisteredRecipients() {
  const admin = createAdminClient();
  const recipients = new Map<string, CampaignRecipient>();
  let page = 1;
  const perPage = 1000;

  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    for (const authUser of data.users || []) {
      const email = authUser.email?.trim().toLowerCase();
      if (email && isValidEmail(email) && !recipients.has(email)) {
        recipients.set(email, {
          id: authUser.id,
          email,
          name: typeof authUser.user_metadata?.full_name === "string"
            ? authUser.user_metadata.full_name
            : null,
        });
      }
    }
    if (!data.users || data.users.length < perPage) break;
    page += 1;
  }

  return Array.from(recipients.values());
}

export async function getRecipientEligibility(campaignType: "announcement" | "marketing") {
  const recipients = await listRegisteredRecipients();
  const admin = createAdminClient();
  const emailList = recipients.map((recipient) => recipient.email);
  const suppressions = new Map<string, string>();

  if (emailList.length) {
    for (let offset = 0; offset < emailList.length; offset += 500) {
      const chunk = emailList.slice(offset, offset + 500);
      const { data, error } = await admin
        .from("email_suppressions")
        .select("email")
        .in("email", chunk);
      if (error) throw error;
      for (const row of data || []) suppressions.set(row.email, "suppressed");
    }
  }

  let consented = new Set<string>();
  if (campaignType === "marketing") {
    const userIds = recipients.map((recipient) => recipient.id);
    if (userIds.length) {
      for (let offset = 0; offset < userIds.length; offset += 500) {
        const chunk = userIds.slice(offset, offset + 500);
        const { data, error } = await admin
          .from("marketing_consent")
          .select("user_id")
          .eq("consented", true)
          .in("user_id", chunk);
        if (error) throw error;
        for (const row of data || []) {
          const recipient = recipients.find((item) => item.id === row.user_id);
          if (recipient) consented.add(recipient.email);
        }
      }
    }
  }

  return recipients.filter((recipient) =>
    !suppressions.has(recipient.email) &&
    (campaignType === "announcement" || consented.has(recipient.email))
  );
}
