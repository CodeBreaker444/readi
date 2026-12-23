ALTER TABLE public.client
  ADD COLUMN IF NOT EXISTS fk_default_pic_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;
ALTER TABLE public.flight_requests
  ADD COLUMN IF NOT EXISTS fk_assigned_pic_id INTEGER REFERENCES public.users(user_id) ON DELETE SET NULL;
