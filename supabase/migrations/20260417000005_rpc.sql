-- Findia RPC関数
-- 仕様書 §5.6 search-entries-near + その他のサーバー補助関数

-- ========================================
-- GPS 近傍検索 (PostGIS)
-- ========================================
CREATE OR REPLACE FUNCTION public.search_entries_near(
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION,
  p_radius_km DOUBLE PRECISION DEFAULT 5.0,
  p_genre TEXT DEFAULT NULL,
  p_limit INT DEFAULT 50
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  title TEXT,
  ai_comment TEXT,
  user_comment TEXT,
  genre TEXT,
  thumbnail_url TEXT,
  captured_at TIMESTAMPTZ,
  like_count INT,
  distance_m DOUBLE PRECISION,
  location_lat DOUBLE PRECISION,
  location_lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ
)
LANGUAGE sql STABLE AS $$
  SELECT
    e.id,
    e.user_id,
    e.title,
    e.ai_comment,
    e.user_comment,
    e.genre,
    e.thumbnail_url,
    e.captured_at,
    e.like_count,
    ST_Distance(
      e.location,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography
    ) AS distance_m,
    ST_Y(e.location::geometry) AS location_lat,
    ST_X(e.location::geometry) AS location_lng,
    e.created_at
  FROM public.entries e
  INNER JOIN public.folders f ON f.id = e.folder_id
  WHERE e.is_public = TRUE
    AND e.location IS NOT NULL
    AND f.gps_visibility = 'exact'
    AND (p_genre IS NULL OR e.genre = p_genre)
    AND ST_DWithin(
      e.location,
      ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography,
      p_radius_km * 1000
    )
  ORDER BY distance_m ASC
  LIMIT p_limit;
$$;

GRANT EXECUTE ON FUNCTION public.search_entries_near(DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, INT) TO authenticated, anon;

-- ========================================
-- AI キャッシュ検索 (server-side only)
-- ========================================
CREATE OR REPLACE FUNCTION public.get_ai_cache(p_species_key TEXT)
RETURNS TABLE (
  title TEXT,
  ai_comment TEXT,
  genre TEXT,
  auto_tags TEXT[]
)
LANGUAGE sql STABLE SECURITY DEFINER AS $$
  SELECT title, ai_comment, genre, auto_tags
  FROM public.ai_cache
  WHERE species_key = p_species_key
  LIMIT 1;
$$;

-- ========================================
-- Rate limit 確認 & 加算 (fixed window, 1分)
-- ========================================
CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_user_id UUID,
  p_endpoint TEXT,
  p_max INT,
  p_window_seconds INT DEFAULT 60
)
RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_window_start TIMESTAMPTZ;
  v_count INT;
BEGIN
  v_window_start := date_trunc('minute', NOW())
    + (floor(extract(second FROM NOW()) / p_window_seconds) * p_window_seconds) * interval '1 second';

  -- 古いウィンドウを掃除
  DELETE FROM public.rate_limits
  WHERE window_start < NOW() - interval '1 hour';

  INSERT INTO public.rate_limits (user_id, endpoint, window_start, count)
  VALUES (p_user_id, p_endpoint, v_window_start, 1)
  ON CONFLICT (user_id, endpoint, window_start)
  DO UPDATE SET count = public.rate_limits.count + 1
  RETURNING count INTO v_count;

  RETURN v_count <= p_max;
END;
$$;

-- ========================================
-- マガジン公開 (ドラフト→公開)
-- ========================================
CREATE OR REPLACE FUNCTION public.publish_magazine(p_magazine_id UUID)
RETURNS public.magazines
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_row public.magazines;
  v_entry_count INT;
BEGIN
  -- 所有者確認
  SELECT * INTO v_row FROM public.magazines
  WHERE id = p_magazine_id AND user_id = auth.uid();

  IF v_row IS NULL THEN
    RAISE EXCEPTION 'Magazine not found or unauthorized';
  END IF;

  IF v_row.status = 'published' THEN
    RETURN v_row;
  END IF;

  -- エントリ数確認
  SELECT COUNT(*) INTO v_entry_count
  FROM public.magazine_entries WHERE magazine_id = p_magazine_id;

  IF v_entry_count < 1 THEN
    RAISE EXCEPTION 'Magazine needs at least 1 entry to publish';
  END IF;

  UPDATE public.magazines
  SET status = 'published', published_at = NOW()
  WHERE id = p_magazine_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

GRANT EXECUTE ON FUNCTION public.publish_magazine(UUID) TO authenticated;

-- ========================================
-- 通知を既読に
-- ========================================
CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids UUID[] DEFAULT NULL)
RETURNS INT
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_count INT;
BEGIN
  IF p_ids IS NULL THEN
    UPDATE public.notifications
    SET read_at = NOW()
    WHERE user_id = auth.uid() AND read_at IS NULL;
  ELSE
    UPDATE public.notifications
    SET read_at = NOW()
    WHERE user_id = auth.uid() AND read_at IS NULL AND id = ANY(p_ids);
  END IF;

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

GRANT EXECUTE ON FUNCTION public.mark_notifications_read(UUID[]) TO authenticated;

-- ========================================
-- タグのupsert + entry_tagsへの紐付け
-- ========================================
CREATE OR REPLACE FUNCTION public.attach_tags_to_entry(
  p_entry_id UUID,
  p_tag_names TEXT[],
  p_is_ai_generated BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  v_tag_name TEXT;
  v_tag_id UUID;
  v_owner UUID;
BEGIN
  -- 呼び出し元がエントリの所有者か確認
  SELECT user_id INTO v_owner FROM public.entries WHERE id = p_entry_id;
  IF v_owner IS NULL OR v_owner != auth.uid() THEN
    RAISE EXCEPTION 'Entry not found or unauthorized';
  END IF;

  FOREACH v_tag_name IN ARRAY p_tag_names
  LOOP
    -- upsert tag
    INSERT INTO public.tags (name) VALUES (v_tag_name)
    ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
    RETURNING id INTO v_tag_id;

    IF v_tag_id IS NULL THEN
      SELECT id INTO v_tag_id FROM public.tags WHERE name = v_tag_name;
    END IF;

    -- entry_tags に挿入（重複は無視）
    INSERT INTO public.entry_tags (entry_id, tag_id, is_ai_generated)
    VALUES (p_entry_id, v_tag_id, p_is_ai_generated)
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.attach_tags_to_entry(UUID, TEXT[], BOOLEAN) TO authenticated;
