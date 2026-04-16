-- Findia RLS（Row Level Security）ポリシー
-- 仕様書 §3 準拠

-- ========================================
-- users
-- ========================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "users_select_all" ON public.users;
CREATE POLICY "users_select_all" ON public.users FOR SELECT USING (true);

DROP POLICY IF EXISTS "users_update_own" ON public.users;
CREATE POLICY "users_update_own" ON public.users FOR UPDATE USING (auth.uid() = id);

-- INSERT は handle_new_auth_user トリガー（SECURITY DEFINER）のみ
DROP POLICY IF EXISTS "users_insert_self" ON public.users;
CREATE POLICY "users_insert_self" ON public.users FOR INSERT
  WITH CHECK (auth.uid() = id);

-- ========================================
-- folders
-- ========================================
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "folders_own_all" ON public.folders;
CREATE POLICY "folders_own_all" ON public.folders FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========================================
-- entries
-- ========================================
ALTER TABLE public.entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "entries_own_all" ON public.entries;
CREATE POLICY "entries_own_all" ON public.entries FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "entries_public_select" ON public.entries;
CREATE POLICY "entries_public_select" ON public.entries FOR SELECT
  USING (is_public = TRUE);

-- ========================================
-- tags, entry_tags
-- ========================================
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "tags_select_all" ON public.tags;
CREATE POLICY "tags_select_all" ON public.tags FOR SELECT USING (true);

DROP POLICY IF EXISTS "tags_insert_auth" ON public.tags;
CREATE POLICY "tags_insert_auth" ON public.tags FOR INSERT TO authenticated
  WITH CHECK (true);

ALTER TABLE public.entry_tags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "entry_tags_select" ON public.entry_tags;
CREATE POLICY "entry_tags_select" ON public.entry_tags FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.id = entry_id
    AND (e.user_id = auth.uid() OR e.is_public = TRUE)
  )
);

DROP POLICY IF EXISTS "entry_tags_own_mutate" ON public.entry_tags;
CREATE POLICY "entry_tags_own_mutate" ON public.entry_tags FOR ALL USING (
  EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.id = entry_id AND e.user_id = auth.uid()
  )
) WITH CHECK (
  EXISTS (
    SELECT 1 FROM public.entries e
    WHERE e.id = entry_id AND e.user_id = auth.uid()
  )
);

-- ========================================
-- magazines
-- ========================================
ALTER TABLE public.magazines ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "magazines_own_all" ON public.magazines;
CREATE POLICY "magazines_own_all" ON public.magazines FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "magazines_published_select" ON public.magazines;
CREATE POLICY "magazines_published_select" ON public.magazines FOR SELECT
  USING (status = 'published');

-- ========================================
-- magazine_entries
-- ========================================
ALTER TABLE public.magazine_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "magazine_entries_owner_or_buyer" ON public.magazine_entries;
CREATE POLICY "magazine_entries_owner_or_buyer" ON public.magazine_entries FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.magazines m
    WHERE m.id = magazine_id AND m.user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1 FROM public.purchases p
    WHERE p.magazine_id = magazine_entries.magazine_id
    AND p.user_id = auth.uid()
    AND p.status = 'completed'
  )
);

-- プレビュー：先頭3件は公開マガジンで誰でも閲覧可
DROP POLICY IF EXISTS "magazine_entries_preview" ON public.magazine_entries;
CREATE POLICY "magazine_entries_preview" ON public.magazine_entries FOR SELECT USING (
  sort_order <= 3 AND EXISTS (
    SELECT 1 FROM public.magazines m
    WHERE m.id = magazine_id AND m.status = 'published'
  )
);

-- 編集は所有者のみ
DROP POLICY IF EXISTS "magazine_entries_owner_mutate" ON public.magazine_entries;
CREATE POLICY "magazine_entries_owner_mutate" ON public.magazine_entries
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.magazines m
      WHERE m.id = magazine_id AND m.user_id = auth.uid()
    )
  ) WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.magazines m
      WHERE m.id = magazine_id AND m.user_id = auth.uid()
    )
  );

-- ========================================
-- purchases
-- ========================================
ALTER TABLE public.purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "purchases_select" ON public.purchases;
CREATE POLICY "purchases_select" ON public.purchases FOR SELECT USING (
  auth.uid() = user_id
  OR EXISTS (
    SELECT 1 FROM public.magazines m
    WHERE m.id = magazine_id AND m.user_id = auth.uid()
  )
);

-- INSERT / UPDATE は service_role（Stripe Webhook）のみ
-- デフォルト拒否、service_role は RLS をバイパスする

-- ========================================
-- likes
-- ========================================
ALTER TABLE public.likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "likes_select_all" ON public.likes;
CREATE POLICY "likes_select_all" ON public.likes FOR SELECT USING (true);

DROP POLICY IF EXISTS "likes_own_mutate" ON public.likes;
CREATE POLICY "likes_own_mutate" ON public.likes FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========================================
-- follows
-- ========================================
ALTER TABLE public.follows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "follows_select_all" ON public.follows;
CREATE POLICY "follows_select_all" ON public.follows FOR SELECT USING (true);

DROP POLICY IF EXISTS "follows_own_mutate" ON public.follows;
CREATE POLICY "follows_own_mutate" ON public.follows FOR ALL
  USING (auth.uid() = follower_id) WITH CHECK (auth.uid() = follower_id);

-- ========================================
-- notifications
-- ========================================
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "notifications_own" ON public.notifications;
CREATE POLICY "notifications_own" ON public.notifications FOR ALL
  USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- ========================================
-- ai_cache (サーバー書き込みのみ、読み取りはsecurity definer関数経由)
-- ========================================
ALTER TABLE public.ai_cache ENABLE ROW LEVEL SECURITY;
-- ポリシー無し = クライアントからの直接アクセスはすべて拒否
-- Edge Function は service_role キーで書き込み

-- ========================================
-- rate_limits (サーバー管理のみ)
-- ========================================
ALTER TABLE public.rate_limits ENABLE ROW LEVEL SECURITY;
-- ポリシー無し = クライアントからはアクセス不可
