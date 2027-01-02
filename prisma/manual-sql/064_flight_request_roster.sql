-- Scheduled PIC assignment of external flight requests.
-- A roster is a saved, named set of time slots (one PIC per slot), e.g. "FR-1".
-- A schedule applies a roster to a client for some weekdays over a number of weeks.
CREATE TABLE IF NOT EXISTS public.flight_request_roster (
  roster_id          SERIAL PRIMARY KEY,
  fk_owner_id        INTEGER      NOT NULL REFERENCES public.owner(owner_id) ON DELETE CASCADE,
  roster_name        VARCHAR(100) NOT NULL,
  -- [{"start":"08:00","end":"09:00","pic_id":11}]
  slots              JSONB        NOT NULL,
  created_by_user_id INTEGER      REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at         TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  UNIQUE (fk_owner_id, roster_name)
);

CREATE TABLE IF NOT EXISTS public.flight_request_roster_schedule (
  schedule_id  SERIAL PRIMARY KEY,
  fk_owner_id  INTEGER     NOT NULL REFERENCES public.owner(owner_id) ON DELETE CASCADE,
  fk_roster_id INTEGER     NOT NULL REFERENCES public.flight_request_roster(roster_id) ON DELETE CASCADE,
  fk_client_id INTEGER     NOT NULL REFERENCES public.client(client_id) ON DELETE CASCADE,
  start_date   DATE        NOT NULL,
  end_date     DATE        NOT NULL,
  -- 0 = Sunday ... 6 = Saturday
  weekdays     SMALLINT[]  NOT NULL,
  -- IANA zone the slot times and dates refer to
  timezone     VARCHAR(64) NOT NULL,
  created_at   TIMESTAMPTZ(6) NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_fr_roster_schedule_client
  ON public.flight_request_roster_schedule (fk_owner_id, fk_client_id, end_date);

ALTER TABLE public.flight_request_roster ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.flight_request_roster_schedule ENABLE ROW LEVEL SECURITY;
