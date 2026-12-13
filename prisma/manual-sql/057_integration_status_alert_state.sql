ALTER TABLE public.integration_status
  ADD COLUMN IF NOT EXISTS down_alerted_at TIMESTAMPTZ NULL;
