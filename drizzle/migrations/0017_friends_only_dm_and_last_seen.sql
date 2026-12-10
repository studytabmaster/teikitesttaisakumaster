DROP POLICY IF EXISTS messages_insert_own ON public.messages;
CREATE POLICY messages_insert_own ON public.messages FOR INSERT TO authenticated
WITH CHECK (auth.uid() = sender_id AND EXISTS (SELECT 1 FROM public.friendships f WHERE f.user_id = auth.uid() AND f.friend_id = receiver_id) AND NOT public.is_blocked_pair(sender_id, receiver_id));
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;
CREATE OR REPLACE FUNCTION public.touch_last_seen() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE public.profiles SET last_seen_at = now() WHERE id = auth.uid() AND (last_seen_at IS NULL OR last_seen_at < now() - interval '2 minutes');
$$;
GRANT EXECUTE ON FUNCTION public.touch_last_seen() TO authenticated;