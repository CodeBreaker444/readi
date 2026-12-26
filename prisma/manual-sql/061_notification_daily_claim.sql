-- Once-a-day markers for cron alerts (component expired, maintenance alert/due, insurance expiring).
-- The crons used to detect "already sent today" from today's in-app notification rows; when every
-- recipient turned the in-app notification off there were no rows, so the email repeated every run.
CREATE TABLE IF NOT EXISTS public.notification_daily_claim (
  fk_owner_id INTEGER      NOT NULL REFERENCES public.owner(owner_id) ON DELETE CASCADE,
  claim_key   VARCHAR(150) NOT NULL,
  claim_day   DATE         NOT NULL,
  created_at  TIMESTAMP(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (fk_owner_id, claim_key, claim_day)
);
CREATE INDEX IF NOT EXISTS idx_ndc_claim_day ON public.notification_daily_claim (claim_day);

ALTER TABLE public.notification_daily_claim ENABLE ROW LEVEL SECURITY;
