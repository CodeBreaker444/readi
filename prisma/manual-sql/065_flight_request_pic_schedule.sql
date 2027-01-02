ALTER TABLE public.flight_requests
  ADD COLUMN IF NOT EXISTS pic_schedule VARCHAR(120);
