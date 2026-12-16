ALTER TABLE public.groups
  ADD COLUMN IF NOT EXISTS pinned_message_id uuid REFERENCES public.group_messages(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS has_join_passphrase boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS slow_mode_seconds integer NOT NULL DEFAULT 0;

ALTER TABLE public.group_members
  ADD COLUMN IF NOT EXISTS room_role text NOT NULL DEFAULT 'member';

ALTER TABLE public.group_messages
  ADD COLUMN IF NOT EXISTS poll_options jsonb,
  ADD COLUMN IF NOT EXISTS poll_anonymous boolean NOT NULL DEFAULT false;

ALTER TABLE public.groups
  ADD CONSTRAINT groups_slow_mode_seconds_check CHECK (slow_mode_seconds IN (0, 10, 30, 60));
ALTER TABLE public.group_members
  ADD CONSTRAINT group_members_room_role_check CHECK (room_role IN ('member', 'subleader'));

CREATE TABLE public.group_join_secrets (
  group_id uuid PRIMARY KEY REFERENCES public.groups(id) ON DELETE CASCADE,
  passphrase_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.group_join_secrets TO service_role;
ALTER TABLE public.group_join_secrets ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.group_message_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.group_messages(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  emoji text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id),
  CONSTRAINT group_message_reactions_emoji_check CHECK (emoji IN ('', '👍', '❤️', '😆', '🥺', '🔥'))
);
CREATE INDEX group_message_reactions_message_idx ON public.group_message_reactions (message_id);
CREATE INDEX group_message_reactions_group_idx ON public.group_message_reactions (group_id);
CREATE INDEX group_message_reactions_user_idx ON public.group_message_reactions (user_id);
GRANT SELECT, INSERT, UPDATE ON public.group_message_reactions TO authenticated;
GRANT ALL ON public.group_message_reactions TO service_role;
ALTER TABLE public.group_message_reactions ENABLE ROW LEVEL SECURITY;

CREATE POLICY group_message_reactions_select_member ON public.group_message_reactions
  FOR SELECT TO authenticated
  USING (group_id IN (SELECT gm.group_id FROM public.group_members gm WHERE gm.user_id = (select auth.uid())));
CREATE POLICY group_message_reactions_insert_own ON public.group_message_reactions
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (select auth.uid())
    AND group_id IN (SELECT gm.group_id FROM public.group_members gm WHERE gm.user_id = (select auth.uid()))
    AND EXISTS (SELECT 1 FROM public.group_messages m WHERE m.id = message_id AND m.group_id = group_id)
  );
CREATE POLICY group_message_reactions_update_own ON public.group_message_reactions
  FOR UPDATE TO authenticated
  USING (
    user_id = (select auth.uid())
    AND group_id IN (SELECT gm.group_id FROM public.group_members gm WHERE gm.user_id = (select auth.uid()))
  )
  WITH CHECK (
    user_id = (select auth.uid())
    AND group_id IN (SELECT gm.group_id FROM public.group_members gm WHERE gm.user_id = (select auth.uid()))
    AND EXISTS (SELECT 1 FROM public.group_messages m WHERE m.id = message_id AND m.group_id = group_id)
  );

CREATE TABLE public.group_poll_votes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.group_messages(id) ON DELETE CASCADE,
  group_id uuid NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  option_index integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (message_id, user_id),
  CONSTRAINT group_poll_votes_option_index_check CHECK (option_index >= 0)
);
CREATE INDEX group_poll_votes_message_idx ON public.group_poll_votes (message_id, option_index);
CREATE INDEX group_poll_votes_group_idx ON public.group_poll_votes (group_id);
CREATE INDEX group_poll_votes_user_idx ON public.group_poll_votes (user_id);
GRANT ALL ON public.group_poll_votes TO service_role;
ALTER TABLE public.group_poll_votes ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_group_manager(_group_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.groups g WHERE g.id = _group_id AND g.owner_id = _user_id)
    OR EXISTS (
      SELECT 1 FROM public.group_members gm
      WHERE gm.group_id = _group_id AND gm.user_id = _user_id AND gm.room_role = 'subleader'
    );
$$;
REVOKE ALL ON FUNCTION public.is_group_manager(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_group_manager(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_group_subleader(_group_id uuid, _target_user_id uuid, _make_subleader boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  new_role text;
BEGIN
  IF me IS NULL OR NOT public.is_group_owner(_group_id, me) THEN
    RAISE EXCEPTION '作成者のみ副管理者を設定できます';
  END IF;
  IF _target_user_id = me OR EXISTS (SELECT 1 FROM public.groups g WHERE g.id = _group_id AND g.owner_id = _target_user_id) THEN
    RAISE EXCEPTION '作成者の役割は変更できません';
  END IF;
  IF NOT public.is_group_member(_group_id, _target_user_id) THEN
    RAISE EXCEPTION 'メンバーが見つかりません';
  END IF;
  new_role := CASE WHEN _make_subleader THEN 'subleader' ELSE 'member' END;
  UPDATE public.group_members SET room_role = new_role
  WHERE group_id = _group_id AND user_id = _target_user_id;
  RETURN new_role;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_subleader(uuid, uuid, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_group_subleader(uuid, uuid, boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.remove_group_member(_group_id uuid, _target_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  owner_id uuid;
  target_role text;
  actor_name text;
  target_name text;
BEGIN
  IF me IS NULL OR NOT public.is_group_manager(_group_id, me) THEN
    RAISE EXCEPTION 'メンバーを退会させる権限がありません';
  END IF;
  SELECT g.owner_id INTO owner_id FROM public.groups g WHERE g.id = _group_id;
  IF _target_user_id = owner_id THEN RAISE EXCEPTION '作成者は退会させられません'; END IF;
  SELECT gm.room_role INTO target_role FROM public.group_members gm
  WHERE gm.group_id = _group_id AND gm.user_id = _target_user_id;
  IF target_role IS NULL THEN RAISE EXCEPTION 'メンバーが見つかりません'; END IF;
  IF me <> owner_id AND target_role <> 'member' THEN
    RAISE EXCEPTION '副管理者を退会させられるのは作成者だけです';
  END IF;
  SELECT p.display_name INTO actor_name FROM public.profiles p WHERE p.id = me;
  SELECT p.display_name INTO target_name FROM public.profiles p WHERE p.id = _target_user_id;
  DELETE FROM public.group_members WHERE group_id = _group_id AND user_id = _target_user_id;
  INSERT INTO public.group_messages (group_id, sender_id, content, media_type)
  VALUES (_group_id, me, coalesce(target_name, 'メンバー') || ' さんが ' || coalesce(actor_name, '管理者') || ' によって退会しました', 'system');
END;
$$;
REVOKE ALL ON FUNCTION public.remove_group_member(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_group_member(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_group_slow_mode(_group_id uuid, _seconds integer)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL OR NOT public.is_group_manager(_group_id, me) THEN
    RAISE EXCEPTION 'スローモードを変更する権限がありません';
  END IF;
  IF _seconds NOT IN (0, 10, 30, 60) THEN RAISE EXCEPTION '無効な間隔です'; END IF;
  UPDATE public.groups SET slow_mode_seconds = _seconds WHERE id = _group_id;
  RETURN _seconds;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_slow_mode(uuid, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_group_slow_mode(uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_group_announcement(_group_id uuid, _message_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL OR NOT public.is_group_manager(_group_id, me) THEN
    RAISE EXCEPTION 'アナウンスを設定する権限がありません';
  END IF;
  IF _message_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.group_messages m WHERE m.id = _message_id AND m.group_id = _group_id
  ) THEN RAISE EXCEPTION 'このルームのメッセージではありません'; END IF;
  UPDATE public.groups SET pinned_message_id = _message_id WHERE id = _group_id;
  RETURN _message_id;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_announcement(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_group_announcement(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.set_group_join_passphrase(_group_id uuid, _passphrase text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  me uuid := auth.uid();
  phrase text := trim(coalesce(_passphrase, ''));
BEGIN
  IF me IS NULL OR NOT public.is_group_owner(_group_id, me) THEN
    RAISE EXCEPTION '作成者のみ合言葉を設定できます';
  END IF;
  IF phrase = '' THEN
    DELETE FROM public.group_join_secrets WHERE group_id = _group_id;
    UPDATE public.groups SET has_join_passphrase = false WHERE id = _group_id;
    RETURN false;
  END IF;
  IF char_length(phrase) < 4 OR char_length(phrase) > 64 THEN
    RAISE EXCEPTION '合言葉は4〜64文字で入力してください';
  END IF;
  INSERT INTO public.group_join_secrets (group_id, passphrase_hash, updated_at)
  VALUES (_group_id, extensions.crypt(phrase, extensions.gen_salt('bf')), now())
  ON CONFLICT (group_id) DO UPDATE SET passphrase_hash = EXCLUDED.passphrase_hash, updated_at = now();
  UPDATE public.groups SET has_join_passphrase = true WHERE id = _group_id;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.set_group_join_passphrase(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_group_join_passphrase(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.join_open_group(_group_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  g public.groups;
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'ログインが必要です'; END IF;
  SELECT * INTO g FROM public.groups WHERE id = _group_id;
  IF g.id IS NULL OR NOT g.is_open THEN RAISE EXCEPTION 'このルームには参加できません'; END IF;
  IF g.has_join_passphrase THEN RAISE EXCEPTION 'このルームは合言葉が必要です'; END IF;
  IF g.requires_approval THEN RAISE EXCEPTION 'このルームは参加申請が必要です'; END IF;
  INSERT INTO public.group_members (group_id, user_id) VALUES (_group_id, me) ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.join_open_group(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_open_group(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.join_open_group(_group_id uuid, _passphrase text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  g public.groups;
  secret text;
  me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'ログインが必要です'; END IF;
  SELECT * INTO g FROM public.groups WHERE id = _group_id;
  IF g.id IS NULL OR NOT g.is_open THEN RAISE EXCEPTION 'このルームには参加できません'; END IF;
  IF public.is_group_member(_group_id, me) THEN RETURN; END IF;
  SELECT s.passphrase_hash INTO secret FROM public.group_join_secrets s WHERE s.group_id = _group_id;
  IF secret IS NOT NULL THEN
    IF trim(coalesce(_passphrase, '')) = '' OR extensions.crypt(trim(_passphrase), secret) <> secret THEN
      RAISE EXCEPTION '合言葉が正しくありません';
    END IF;
  ELSIF g.requires_approval THEN
    RAISE EXCEPTION 'このルームは参加申請が必要です';
  END IF;
  INSERT INTO public.group_members (group_id, user_id) VALUES (_group_id, me) ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.join_open_group(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_open_group(uuid, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_group_poll(_group_id uuid, _question text, _options text[], _anonymous boolean)
RETURNS public.group_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  question text := trim(coalesce(_question, ''));
  option_text text;
  options_json jsonb;
  result public.group_messages;
BEGIN
  IF me IS NULL OR NOT public.is_group_member(_group_id, me) THEN
    RAISE EXCEPTION 'このルームに投票を作成する権限がありません';
  END IF;
  IF char_length(question) < 1 OR char_length(question) > 200 THEN
    RAISE EXCEPTION '質問は1〜200文字で入力してください';
  END IF;
  IF _options IS NULL OR cardinality(_options) NOT BETWEEN 2 AND 4 THEN
    RAISE EXCEPTION '選択肢は2〜4個で入力してください';
  END IF;
  FOREACH option_text IN ARRAY _options LOOP
    IF char_length(trim(option_text)) < 1 OR char_length(trim(option_text)) > 80 THEN
      RAISE EXCEPTION '各選択肢は1〜80文字で入力してください';
    END IF;
    IF trim(option_text) ~* '(<script|javascript:|onload=|onerror=)' THEN
      RAISE EXCEPTION '選択肢に使用できない文字列があります';
    END IF;
  END LOOP;
  IF (SELECT count(DISTINCT lower(trim(value))) FROM unnest(_options) AS opt(value)) <> cardinality(_options) THEN
    RAISE EXCEPTION '同じ選択肢は使えません';
  END IF;
  SELECT jsonb_agg(trim(value)) INTO options_json FROM unnest(_options) AS opt(value);
  INSERT INTO public.group_messages (group_id, sender_id, content, media_type, poll_options, poll_anonymous)
  VALUES (_group_id, me, question, 'poll', options_json, coalesce(_anonymous, true))
  RETURNING * INTO result;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION public.create_group_poll(uuid, text, text[], boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_group_poll(uuid, text, text[], boolean) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.vote_group_poll(_message_id uuid, _option_index integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  me uuid := auth.uid();
  poll record;
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'ログインが必要です'; END IF;
  SELECT m.id, m.group_id, m.poll_options INTO poll FROM public.group_messages m
  WHERE m.id = _message_id AND m.media_type = 'poll';
  IF poll.id IS NULL THEN RAISE EXCEPTION '投票が見つかりません'; END IF;
  IF NOT public.is_group_member(poll.group_id, me) THEN RAISE EXCEPTION 'メンバーのみ投票できます'; END IF;
  IF _option_index < 0 OR _option_index >= jsonb_array_length(poll.poll_options) THEN
    RAISE EXCEPTION '選択肢が正しくありません';
  END IF;
  INSERT INTO public.group_poll_votes (message_id, group_id, user_id, option_index)
  VALUES (_message_id, poll.group_id, me, _option_index)
  ON CONFLICT (message_id, user_id) DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.vote_group_poll(uuid, integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.vote_group_poll(uuid, integer) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_group_poll_results(_message_ids uuid[])
RETURNS TABLE(message_id uuid, option_index integer, vote_count integer, my_option integer, voter_names text[])
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE me uuid := auth.uid();
BEGIN
  IF me IS NULL THEN RAISE EXCEPTION 'ログインが必要です'; END IF;
  RETURN QUERY
  WITH allowed_messages AS (
    SELECT m.id, m.poll_options, m.poll_anonymous
    FROM public.group_messages m
    WHERE m.id = ANY(_message_ids) AND m.media_type = 'poll'
      AND public.is_group_member(m.group_id, me)
  ), expanded AS (
    SELECT am.id, (opt.ordinality - 1)::integer AS option_index, am.poll_anonymous
    FROM allowed_messages am
    CROSS JOIN LATERAL jsonb_array_elements(am.poll_options) WITH ORDINALITY AS opt(value, ordinality)
  )
  SELECT
    e.id,
    e.option_index,
    count(v.user_id)::integer,
    coalesce(max(v.option_index) FILTER (WHERE v.user_id = me), -1)::integer,
    CASE WHEN e.poll_anonymous THEN ARRAY[]::text[]
      ELSE coalesce(array_agg(p.display_name) FILTER (WHERE v.user_id IS NOT NULL), ARRAY[]::text[]) END
  FROM expanded e
  LEFT JOIN public.group_poll_votes v ON v.message_id = e.id AND v.option_index = e.option_index
  LEFT JOIN public.profiles p ON p.id = v.user_id
  GROUP BY e.id, e.option_index, e.poll_anonymous
  ORDER BY e.id, e.option_index;
END;
$$;
REVOKE ALL ON FUNCTION public.get_group_poll_results(uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_group_poll_results(uuid[]) TO authenticated, service_role;

DROP POLICY IF EXISTS group_messages_insert ON public.group_messages;
CREATE POLICY group_messages_insert ON public.group_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = (select auth.uid())
    AND public.is_group_member(group_id, (select auth.uid()))
    AND media_type <> 'poll'
    AND poll_options IS NULL
  );

DROP POLICY IF EXISTS group_messages_delete_manager ON public.group_messages;
CREATE POLICY group_messages_delete_manager ON public.group_messages
  FOR DELETE TO authenticated
  USING (public.is_group_manager(group_id, (select auth.uid())));

CREATE OR REPLACE FUNCTION public.check_message_spam()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  recent_count int;
  duplicate_exists boolean;
  mute_until timestamptz;
  txt text := lower(coalesce(NEW.content,''));
  is_admin_or_staff boolean := false;
  slow_seconds integer := 0;
  last_group_message timestamptz;
BEGIN
  IF coalesce(NEW.media_type, 'text') = 'system' THEN RETURN NEW; END IF;

  SELECT (public.has_role(NEW.sender_id, 'admin') OR public.has_role(NEW.sender_id, 'moderator')) INTO is_admin_or_staff;
  IF is_admin_or_staff IS TRUE THEN RETURN NEW; END IF;

  SELECT until INTO mute_until FROM public.user_mutes WHERE user_id = NEW.sender_id;
  IF mute_until IS NOT NULL AND mute_until > now() THEN
    RAISE EXCEPTION '不適切な投稿が検出されたため一時ミュート中です（% まで）',
      to_char(mute_until AT TIME ZONE 'Asia/Tokyo', 'MM/DD HH24:MI');
  END IF;

  IF char_length(NEW.content) > 1000 THEN RAISE EXCEPTION 'メッセージは1000文字以内で送信してください'; END IF;

  IF txt ~ '(死ね|しね|ころす|殺す|殺害|消えろ|きえろ|ガイジ|がいじ|池沼|ちんこ|まんこ|セックスしよ|援交|パパ活)'
     OR txt ~ '0[789]0[- ]?[0-9]{4}[- ]?[0-9]{4}' THEN
    PERFORM public.apply_strike(NEW.sender_id, left(NEW.content, 100));
    RETURN NULL;
  END IF;

  IF TG_TABLE_NAME = 'group_messages' THEN
    SELECT g.slow_mode_seconds INTO slow_seconds FROM public.groups g WHERE g.id = NEW.group_id;
    IF coalesce(slow_seconds, 0) > 0 AND NOT public.is_group_manager(NEW.group_id, NEW.sender_id) THEN
      SELECT max(m.created_at) INTO last_group_message FROM public.group_messages m
      WHERE m.group_id = NEW.group_id AND m.sender_id = NEW.sender_id;
      IF last_group_message IS NOT NULL AND last_group_message > now() - make_interval(secs => slow_seconds) THEN
        RAISE EXCEPTION 'このルームはスローモード中です。%秒ごとに投稿できます', slow_seconds;
      END IF;
    END IF;
    SELECT count(*) INTO recent_count FROM public.group_messages
    WHERE sender_id = NEW.sender_id AND created_at > (now() - interval '5 seconds');
  ELSE
    SELECT count(*) INTO recent_count FROM public.messages
    WHERE sender_id = NEW.sender_id AND created_at > (now() - interval '5 seconds');
  END IF;

  IF recent_count >= 8 THEN
    PERFORM public.apply_strike(NEW.sender_id, '連投スパム');
    RETURN NULL;
  ELSIF recent_count >= 5 THEN
    RAISE EXCEPTION 'メッセージ送信の間隔が早すぎます。少し時間を置いてください';
  END IF;

  IF coalesce(NEW.media_type, 'text') = 'text' AND length(trim(coalesce(NEW.content, ''))) >= 5 THEN
    IF TG_TABLE_NAME = 'group_messages' THEN
      SELECT EXISTS (SELECT 1 FROM public.group_messages WHERE sender_id = NEW.sender_id
        AND group_id = NEW.group_id AND content = NEW.content
        AND created_at > (now() - interval '10 seconds')) INTO duplicate_exists;
    ELSE
      SELECT EXISTS (SELECT 1 FROM public.messages WHERE sender_id = NEW.sender_id
        AND receiver_id = NEW.receiver_id AND content = NEW.content
        AND created_at > (now() - interval '10 seconds')) INTO duplicate_exists;
    END IF;
    IF duplicate_exists THEN RAISE EXCEPTION '同じメッセージが短時間に連続して送信されています'; END IF;
  END IF;
  RETURN NEW;
END;
$function$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'group_message_reactions'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.group_message_reactions;
  END IF;
END $$;

DROP POLICY IF EXISTS rine_group_room_realtime ON realtime.messages;
CREATE POLICY rine_group_room_realtime ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    split_part(realtime.topic(), ':', 1) = 'group-room'
    AND split_part(realtime.topic(), ':', 2) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    AND public.is_group_member(split_part(realtime.topic(), ':', 2)::uuid, (select auth.uid()))
  );
