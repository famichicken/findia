-- Findia Supabase Storage 設定
-- 仕様書 §4 準拠

-- ========================================
-- バケット作成
-- ========================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('avatars', 'avatars', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('thumbnails', 'thumbnails', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('magazine-images', 'magazine-images', false, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp']),
  ('magazine-covers', 'magazine-covers', true, 10485760, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ========================================
-- avatars
-- ========================================
DROP POLICY IF EXISTS "avatars_upload" ON storage.objects;
CREATE POLICY "avatars_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_update" ON storage.objects;
CREATE POLICY "avatars_update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_delete" ON storage.objects;
CREATE POLICY "avatars_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "avatars_select" ON storage.objects;
CREATE POLICY "avatars_select" ON storage.objects FOR SELECT
  USING (bucket_id = 'avatars');

-- ========================================
-- thumbnails
-- ========================================
DROP POLICY IF EXISTS "thumbnails_upload" ON storage.objects;
CREATE POLICY "thumbnails_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'thumbnails'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "thumbnails_update" ON storage.objects;
CREATE POLICY "thumbnails_update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'thumbnails'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "thumbnails_delete" ON storage.objects;
CREATE POLICY "thumbnails_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'thumbnails'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "thumbnails_select" ON storage.objects;
CREATE POLICY "thumbnails_select" ON storage.objects FOR SELECT
  USING (bucket_id = 'thumbnails');

-- ========================================
-- magazine-images (非公開、購入者のみ閲覧可)
-- ========================================
DROP POLICY IF EXISTS "magazine_images_upload" ON storage.objects;
CREATE POLICY "magazine_images_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'magazine-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_images_update" ON storage.objects;
CREATE POLICY "magazine_images_update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'magazine-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_images_delete" ON storage.objects;
CREATE POLICY "magazine_images_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'magazine-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_images_select" ON storage.objects;
CREATE POLICY "magazine_images_select" ON storage.objects FOR SELECT USING (
  bucket_id = 'magazine-images' AND (
    -- 所有者
    (storage.foldername(name))[1] = auth.uid()::text
    OR
    -- 購入済み (magazine-images/{user_id}/{magazine_id}/...)
    EXISTS (
      SELECT 1 FROM public.purchases p
      WHERE p.user_id = auth.uid()
      AND p.status = 'completed'
      AND p.magazine_id::text = (storage.foldername(name))[2]
    )
  )
);

-- ========================================
-- magazine-covers (公開表紙)
-- ========================================
DROP POLICY IF EXISTS "magazine_covers_upload" ON storage.objects;
CREATE POLICY "magazine_covers_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'magazine-covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_covers_update" ON storage.objects;
CREATE POLICY "magazine_covers_update" ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'magazine-covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_covers_delete" ON storage.objects;
CREATE POLICY "magazine_covers_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'magazine-covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "magazine_covers_select" ON storage.objects;
CREATE POLICY "magazine_covers_select" ON storage.objects FOR SELECT
  USING (bucket_id = 'magazine-covers');
