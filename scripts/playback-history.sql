-- Self-hosted deployment: run with psql before deploying the admin frontend.
BEGIN;
CREATE TABLE IF NOT EXISTS public.user_channel_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.user_sessions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  channel_id uuid,
  channel_name text NOT NULL,
  tuned_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  client_ipv4 text,
  client_ipv6 text
);
CREATE INDEX IF NOT EXISTS user_channel_history_user_time_idx
  ON public.user_channel_history (user_id, tuned_at, id);
CREATE INDEX IF NOT EXISTS user_channel_history_session_idx
  ON public.user_channel_history (session_id);
GRANT SELECT ON public.user_channel_history TO authenticated;
GRANT ALL ON public.user_channel_history TO service_role;
ALTER TABLE public.user_channel_history ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Authorized admins read tune history" ON public.user_channel_history;
CREATE POLICY "Authorized admins read tune history"
  ON public.user_channel_history FOR SELECT TO authenticated
  USING (public.has_admin_permission(auth.uid(), 'users.view')
    OR public.has_admin_permission(auth.uid(), 'monitoring.view'));

CREATE OR REPLACE FUNCTION public.record_channel_tune()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  should_record boolean := false;
BEGIN
  IF NEW.ended_at IS NOT NULL OR NOT NEW.is_watching
     OR NULLIF(btrim(NEW.current_channel_name), '') IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    should_record := true;
  ELSE
    should_record := OLD.current_channel_id IS DISTINCT FROM NEW.current_channel_id
      OR OLD.current_channel_name IS DISTINCT FROM NEW.current_channel_name
      OR NOT OLD.is_watching;
    -- An already-running session gets its first observed tune after deployment.
    IF NOT should_record THEN
      should_record := NOT EXISTS (
        SELECT 1 FROM public.user_channel_history WHERE session_id = NEW.id
      );
    END IF;
  END IF;
  IF should_record THEN
    INSERT INTO public.user_channel_history (
      session_id, user_id, channel_id, channel_name, tuned_at,
      ip_address, client_ipv4, client_ipv6
    ) VALUES (
      NEW.id, NEW.user_id, NEW.current_channel_id, NEW.current_channel_name,
      CASE WHEN TG_OP = 'INSERT' THEN NEW.started_at ELSE clock_timestamp() END,
      NEW.ip_address, NEW.client_ipv4, NEW.client_ipv6
    );
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.record_channel_tune() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS record_channel_tune ON public.user_sessions;
CREATE TRIGGER record_channel_tune
  AFTER INSERT OR UPDATE OF current_channel_id, current_channel_name, is_watching
  ON public.user_sessions FOR EACH ROW EXECUTE FUNCTION public.record_channel_tune();
NOTIFY pgrst, 'reload schema';
COMMIT;