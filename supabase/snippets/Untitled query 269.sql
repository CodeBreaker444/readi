ALTER TABLE public.flytbase_organizations
  ADD COLUMN IF NOT EXISTS fk_client_id INTEGER NULL
    REFERENCES public.client(client_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_flytbase_organizations_fk_client_id
  ON public.flytbase_organizations (fk_client_id);
