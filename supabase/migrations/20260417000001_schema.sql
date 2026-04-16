-- Findia スキーマ定義
-- 仕様書 §2.1 準拠

-- 拡張機能
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- ========================================
-- users
-- ========================================
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT,
  account_level SMALLINT DEFAULT 2 CHECK (account_level IN (2, 3)),
  stripe_account_id TEXT,
  notification_enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_username ON public.users(username);

-- ========================================
-- folders
-- ========================================
CREATE TABLE IF NOT EXISTS public.folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cover_image_url TEXT,
  description TEXT,
  gps_visibility TEXT DEFAULT 'hidden' CHECK (gps_visibility IN ('exact', 'hidden')),
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_folders_user_id ON public.folders(user_id);

-- ========================================
-- entries
-- ========================================
CREATE TABLE IF NOT EXISTS public.entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id UUID NOT NULL REFERENCES public.folders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  ai_comment TEXT,
  user_comment TEXT,
  genre TEXT CHECK (genre IN ('plant', 'bird', 'insect', 'food', 'place', 'spot', 'other')),
  location GEOGRAPHY(POINT, 4326),
  location_accuracy TEXT CHECK (location_accuracy IN ('gps', 'manual', 'current')),
  image_local_path TEXT,
  thumbnail_url TEXT,
  captured_at TIMESTAMPTZ,
  is_public BOOLEAN DEFAULT FALSE,
  like_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_entries_folder_id ON public.entries(folder_id);
CREATE INDEX IF NOT EXISTS idx_entries_user_id ON public.entries(user_id);
CREATE INDEX IF NOT EXISTS idx_entries_location ON public.entries USING GIST(location);
CREATE INDEX IF NOT EXISTS idx_entries_public ON public.entries(is_public) WHERE is_public = TRUE;
CREATE INDEX IF NOT EXISTS idx_entries_created_at ON public.entries(created_at DESC);

-- ========================================
-- tags
-- ========================================
CREATE TABLE IF NOT EXISTS public.tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  usage_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tags_name ON public.tags(name);

-- ========================================
-- entry_tags
-- ========================================
CREATE TABLE IF NOT EXISTS public.entry_tags (
  entry_id UUID REFERENCES public.entries(id) ON DELETE CASCADE,
  tag_id UUID REFERENCES public.tags(id) ON DELETE CASCADE,
  is_ai_generated BOOLEAN DEFAULT FALSE,
  PRIMARY KEY (entry_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_entry_tags_tag_id ON public.entry_tags(tag_id);

-- ========================================
-- magazines
-- ========================================
CREATE TABLE IF NOT EXISTS public.magazines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  cover_image_url TEXT NOT NULL,
  price INT NOT NULL CHECK (price >= 0),
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'suspended')),
  purchase_count INT DEFAULT 0,
  total_revenue INT DEFAULT 0,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_magazines_user_id ON public.magazines(user_id);
CREATE INDEX IF NOT EXISTS idx_magazines_status ON public.magazines(status) WHERE status = 'published';

-- ========================================
-- magazine_entries
-- ========================================
CREATE TABLE IF NOT EXISTS public.magazine_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  magazine_id UUID NOT NULL REFERENCES public.magazines(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES public.entries(id) ON DELETE CASCADE,
  sort_order INT NOT NULL,
  magazine_image_url TEXT,
  UNIQUE (magazine_id, entry_id)
);

CREATE INDEX IF NOT EXISTS idx_magazine_entries_magazine_id
  ON public.magazine_entries(magazine_id, sort_order);

-- ========================================
-- purchases
-- ========================================
CREATE TABLE IF NOT EXISTS public.purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id),
  magazine_id UUID NOT NULL REFERENCES public.magazines(id),
  amount INT NOT NULL,
  platform_fee INT NOT NULL,
  stripe_fee INT NOT NULL,
  creator_revenue INT NOT NULL,
  stripe_payment_intent_id TEXT UNIQUE,
  status TEXT DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'refunded')),
  purchased_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, magazine_id)
);

CREATE INDEX IF NOT EXISTS idx_purchases_user_id ON public.purchases(user_id);
CREATE INDEX IF NOT EXISTS idx_purchases_magazine_id ON public.purchases(magazine_id);

-- ========================================
-- follows
-- ========================================
CREATE TABLE IF NOT EXISTS public.follows (
  follower_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  following_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id != following_id)
);

CREATE INDEX IF NOT EXISTS idx_follows_following_id ON public.follows(following_id);

-- ========================================
-- likes
-- ========================================
CREATE TABLE IF NOT EXISTS public.likes (
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  entry_id UUID REFERENCES public.entries(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, entry_id)
);

CREATE INDEX IF NOT EXISTS idx_likes_entry_id ON public.likes(entry_id);

-- ========================================
-- ai_cache
-- ========================================
CREATE TABLE IF NOT EXISTS public.ai_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  species_key TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  ai_comment TEXT NOT NULL,
  genre TEXT,
  auto_tags TEXT[],
  usage_count INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_cache_species_key ON public.ai_cache(species_key);

-- ========================================
-- notifications
-- ========================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'new_magazine', 'purchase')),
  actor_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  target_entry_id UUID REFERENCES public.entries(id) ON DELETE CASCADE,
  target_magazine_id UUID REFERENCES public.magazines(id) ON DELETE CASCADE,
  data JSONB,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_id
  ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread
  ON public.notifications(user_id) WHERE read_at IS NULL;

-- ========================================
-- rate_limits (Claude Vision 呼び出し制御: 仕様§6.2)
-- ========================================
CREATE TABLE IF NOT EXISTS public.rate_limits (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL,
  window_start TIMESTAMPTZ NOT NULL,
  count INT NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, endpoint, window_start)
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_window
  ON public.rate_limits(window_start);
