-- External flight requests: a client can have a default PIC (set by an OPM); every request of that
-- client is then mapped to that pilot, who is notified together with the client's OPMs.
ALTER TABLE public.client
  ADD COLUMN IF NOT EXISTS fk_default_pic_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;
ALTER TABLE public.flight_requests
  ADD COLUMN IF NOT EXISTS fk_assigned_pic_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;
