-- Super-admin integration status panel.
CREATE TABLE IF NOT EXISTS public.integration_status_config (
  id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  flytbase_org_id       VARCHAR(255) NULL,
  flytbase_api_token    TEXT NULL,
  dflight_base_url      VARCHAR(255) NULL,
  dflight_username      VARCHAR(255) NULL,
  dflight_password      TEXT NULL,
  dflight_client_id     VARCHAR(255) NULL,
  dflight_pfx_content   TEXT NULL,
  dflight_pfx_password  TEXT NULL,
  notify_emails         TEXT[] NOT NULL DEFAULT '{}',
  last_run_at           TIMESTAMPTZ NULL,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.integration_status_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Current state of each individual check (one row per check_key, e.g. 'flytbase.auth').
CREATE TABLE IF NOT EXISTS public.integration_status (
  check_key        VARCHAR(64) PRIMARY KEY,
  service          VARCHAR(32) NOT NULL,
  status           VARCHAR(16) NOT NULL,            -- UP | DOWN | NOT_CONFIGURED
  latency_ms       INTEGER NULL,
  message          TEXT NULL,
  last_checked_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  status_since     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Every check result; pruned to 30 days by the monitor.
CREATE TABLE IF NOT EXISTS public.integration_status_history (
  id          BIGSERIAL PRIMARY KEY,
  check_key   VARCHAR(64) NOT NULL,
  status      VARCHAR(16) NOT NULL,
  latency_ms  INTEGER NULL,
  message     TEXT NULL,
  checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_integration_status_history_key_time
  ON public.integration_status_history (check_key, checked_at DESC);

ALTER TABLE public.integration_status_config  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_status         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.integration_status_history ENABLE ROW LEVEL SECURITY;
