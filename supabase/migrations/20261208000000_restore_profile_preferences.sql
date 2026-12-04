-- Restore profile preferences expected by businessRepository.
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS language text,
  ADD COLUMN IF NOT EXISTS notification_preference boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS display_preferences jsonb NOT NULL DEFAULT '{}'::jsonb;
NOTIFY pgrst, 'reload schema';
