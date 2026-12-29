-- New external flight requests raise an alert that stays on screen until the user clicks OK.
-- One row per user and request: who clicked OK, and when.
CREATE TABLE IF NOT EXISTS public.flight_request_alert_ack (
  fk_request_id INTEGER      NOT NULL REFERENCES public.flight_requests(request_id) ON DELETE CASCADE,
  fk_user_id    INTEGER      NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  fk_owner_id   INTEGER      NOT NULL REFERENCES public.owner(owner_id) ON DELETE CASCADE,
  user_email    VARCHAR(255),
  acked_at      TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (fk_request_id, fk_user_id)
);

ALTER TABLE public.flight_request_alert_ack ENABLE ROW LEVEL SECURITY;
