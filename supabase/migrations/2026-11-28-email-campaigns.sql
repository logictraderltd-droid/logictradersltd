BEGIN;

CREATE TABLE IF NOT EXISTS public.email_campaigns (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by UUID REFERENCES auth.users(id),
  campaign_type TEXT NOT NULL CHECK (campaign_type IN ('announcement', 'marketing')),
  subject TEXT NOT NULL,
  preview_text TEXT NOT NULL DEFAULT '',
  html_body TEXT NOT NULL,
  text_body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'queued', 'sending', 'completed', 'failed', 'cancelled')),
  total_recipients INTEGER NOT NULL DEFAULT 0 CHECK (total_recipients >= 0),
  queued_count INTEGER NOT NULL DEFAULT 0,
  accepted_count INTEGER NOT NULL DEFAULT 0,
  delivered_count INTEGER NOT NULL DEFAULT 0,
  bounced_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  suppressed_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.email_campaign_recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign_id UUID NOT NULL REFERENCES public.email_campaigns(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  email TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'sending', 'accepted', 'delivered', 'bounced', 'failed', 'suppressed')),
  provider_message_id TEXT,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, email)
);

CREATE TABLE IF NOT EXISTS public.email_suppressions (
  email TEXT PRIMARY KEY,
  reason TEXT NOT NULL CHECK (reason IN ('unsubscribe', 'complaint', 'bounce', 'manual')),
  source TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.marketing_consent (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  consented BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  consent_source TEXT
);

CREATE TABLE IF NOT EXISTS public.email_webhook_events (
  provider_event_id TEXT PRIMARY KEY,
  event_type TEXT,
  payload JSONB,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_campaign_recipients_work
  ON public.email_campaign_recipients (campaign_id, status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_status_created
  ON public.email_campaigns (status, created_at DESC);

ALTER TABLE public.email_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_campaign_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_suppressions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.marketing_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can manage email campaigns"
  ON public.email_campaigns;
CREATE POLICY "Admins can manage email campaigns"
  ON public.email_campaigns FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can manage campaign recipients"
  ON public.email_campaign_recipients;
CREATE POLICY "Admins can manage campaign recipients"
  ON public.email_campaign_recipients FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can manage suppressions"
  ON public.email_suppressions;
CREATE POLICY "Admins can manage suppressions"
  ON public.email_suppressions FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Users can read own marketing consent"
  ON public.marketing_consent;
CREATE POLICY "Users can read own marketing consent"
  ON public.marketing_consent FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Admins can manage marketing consent"
  ON public.marketing_consent;
CREATE POLICY "Admins can manage marketing consent"
  ON public.marketing_consent FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "Admins can read email webhook events"
  ON public.email_webhook_events;
CREATE POLICY "Admins can read email webhook events"
  ON public.email_webhook_events FOR SELECT TO authenticated
  USING (public.is_admin());

GRANT SELECT ON public.email_campaigns TO authenticated;
GRANT SELECT ON public.email_campaign_recipients TO authenticated;
GRANT SELECT ON public.marketing_consent TO authenticated;
GRANT SELECT ON public.email_webhook_events TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
