ALTER TABLE public.integration_status_config
  ADD COLUMN IF NOT EXISTS monitoring_enabled BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS paused_services TEXT[] NOT NULL DEFAULT '{}';