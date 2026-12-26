-- Per-user notification preferences (Profile → Notification settings).
CREATE TABLE IF NOT EXISTS public.user_notification_preference (
  fk_user_id       INTEGER      NOT NULL REFERENCES public.users(user_id) ON DELETE CASCADE,
  event_key        VARCHAR(100) NOT NULL,
  platform_enabled BOOLEAN      NOT NULL DEFAULT TRUE,
  email_enabled    BOOLEAN      NOT NULL DEFAULT TRUE,
  updated_at       TIMESTAMP(6) NOT NULL DEFAULT now(),
  PRIMARY KEY (fk_user_id, event_key)
);
CREATE INDEX IF NOT EXISTS idx_unp_event_key ON public.user_notification_preference (event_key);

ALTER TABLE public.user_notification_preference ENABLE ROW LEVEL SECURITY;
