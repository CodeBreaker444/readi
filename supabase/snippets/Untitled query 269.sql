 
CREATE TABLE IF NOT EXISTS public.dcc_vpn_config (
  id                  SERIAL PRIMARY KEY,
  fk_owner_id         INTEGER NOT NULL REFERENCES public.owner(owner_id) ON DELETE CASCADE,
  enabled             BOOLEAN NOT NULL DEFAULT FALSE,
  proxy_key_encrypted TEXT NULL,
  proxy_key_last4     VARCHAR(4) NULL,
  created_at          TIMESTAMPTZ DEFAULT now(),
  updated_at          TIMESTAMPTZ DEFAULT now(),
  CONSTRAINT dcc_vpn_config_owner_key UNIQUE (fk_owner_id),
  CONSTRAINT dcc_vpn_config_key_when_enabled_chk CHECK (NOT enabled OR proxy_key_encrypted IS NOT NULL)
);

ALTER TABLE public.dcc_vpn_config ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.flight_requests
  ADD COLUMN IF NOT EXISTS proxy_source   VARCHAR(100) NULL,
  ADD COLUMN IF NOT EXISTS proxy_event_id VARCHAR(255) NULL;
