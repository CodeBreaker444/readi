-- Second D-Flight monitor in the integration status panel: password-only auth
-- (no client certificate). 
ALTER TABLE public.integration_status_config
  ADD COLUMN IF NOT EXISTS dflight_pw_base_url  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS dflight_pw_username  VARCHAR(255),
  ADD COLUMN IF NOT EXISTS dflight_pw_password  TEXT,
  ADD COLUMN IF NOT EXISTS dflight_pw_client_id VARCHAR(255);
