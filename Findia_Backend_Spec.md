# Findia バックエンド仕様書（Claude Code用）

**バージョン**: 1.0
**対象**: Claude Codeでのバックエンド実装
**フロントエンド**: React Native (Expo) - Rork Maxで別途生成
**作成日**: 2026年4月17日

---

## 1. 技術スタック

| レイヤー | 技術 | 備考 |
|---|---|---|
| データベース | Supabase (PostgreSQL 15 + PostGIS) | 地理空間検索対応 |
| 認証 | Supabase Auth | Sign in with Apple / Google / Email |
| ストレージ | Supabase Storage | 3段階ストレージ構造 |
| リアルタイム | Supabase Realtime | 通知・いいね等の即時反映 |
| AI認識 | Claude Vision API (claude-opus-4-7) | 画像認識 + 3行コメント生成 |
| 場所情報 | Google Places API | 店舗名・ジャンル自動取得 |
| 決済 | Stripe Connect | マガジン販売・出品者振込 |
| 広告 | Google AdMob | バナー広告（Phase 1収益源） |
| Web購入サイト | Next.js 15 (Vercel) | web.findia.app（Apple税回避） |
| モバイル | React Native (Expo SDK 52+) | Rork Maxで外観生成、Claude Codeで統合 |

---

## 2. データベース設計

### 2.1 スキーマ一覧

```sql
-- ユーザー
CREATE TABLE users (
  id UUID PRIMARY KEY REFERENCES auth.users(id),
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  avatar_url TEXT,
  bio TEXT,
  account_level SMALLINT DEFAULT 2 CHECK (account_level IN (2, 3)),
  -- 2: 通常ユーザー, 3: クリエイター（マガジン出品可）
  stripe_account_id TEXT, -- Stripe Connect ID（クリエイターのみ）
  notification_enabled BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_users_username ON users(username);

-- 図鑑フォルダ
CREATE TABLE folders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cover_image_url TEXT,
  description TEXT,
  gps_visibility TEXT DEFAULT 'hidden' CHECK (gps_visibility IN ('exact', 'hidden')),
  -- exact: 正確な位置を公開, hidden: GPS非表示
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_folders_user_id ON folders(user_id);

-- 図鑑エントリ
CREATE TABLE entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  folder_id UUID NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  ai_comment TEXT, -- AI生成3行コメント
  user_comment TEXT, -- ユーザー編集後のコメント
  genre TEXT CHECK (genre IN ('plant', 'bird', 'insect', 'food', 'place', 'spot', 'other')),
  location GEOGRAPHY(POINT, 4326), -- PostGIS地理空間データ
  location_accuracy TEXT CHECK (location_accuracy IN ('gps', 'manual', 'current')),
  image_local_path TEXT, -- 端末ローカルパス（オリジナル画像）
  thumbnail_url TEXT, -- Supabase Storageのサムネイル（公開時のみ）
  captured_at TIMESTAMPTZ,
  is_public BOOLEAN DEFAULT FALSE, -- デフォルト非公開
  like_count INT DEFAULT 0, -- 非正規化（パフォーマンス最適化）
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_entries_folder_id ON entries(folder_id);
CREATE INDEX idx_entries_user_id ON entries(user_id);
CREATE INDEX idx_entries_location ON entries USING GIST(location);
CREATE INDEX idx_entries_public ON entries(is_public) WHERE is_public = TRUE;
CREATE INDEX idx_entries_created_at ON entries(created_at DESC);

-- タグ（正規化）
CREATE TABLE tags (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT UNIQUE NOT NULL,
  usage_count INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_tags_name ON tags(name);

-- エントリとタグの関連
CREATE TABLE entry_tags (
  entry_id UUID REFERENCES entries(id) ON DELETE CASCADE,
  tag_id UUID REFERENCES tags(id) ON DELETE CASCADE,
  is_ai_generated BOOLEAN DEFAULT FALSE,
  PRIMARY KEY (entry_id, tag_id)
);

CREATE INDEX idx_entry_tags_tag_id ON entry_tags(tag_id);

-- マガジン
CREATE TABLE magazines (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT,
  cover_image_url TEXT NOT NULL,
  price INT NOT NULL CHECK (price >= 0), -- 円単位、0なら無料
  status TEXT DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'suspended')),
  purchase_count INT DEFAULT 0,
  total_revenue INT DEFAULT 0, -- 総売上（円）
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_magazines_user_id ON magazines(user_id);
CREATE INDEX idx_magazines_status ON magazines(status) WHERE status = 'published';

-- マガジン内エントリ
CREATE TABLE magazine_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  magazine_id UUID NOT NULL REFERENCES magazines(id) ON DELETE CASCADE,
  entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
  sort_order INT NOT NULL,
  magazine_image_url TEXT, -- マガジン用にアップされた画像（中解像度）
  UNIQUE (magazine_id, entry_id)
);

CREATE INDEX idx_magazine_entries_magazine_id ON magazine_entries(magazine_id, sort_order);

-- 購入履歴
CREATE TABLE purchases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  magazine_id UUID NOT NULL REFERENCES magazines(id),
  amount INT NOT NULL,
  platform_fee INT NOT NULL, -- プラットフォーム手数料（20%）
  stripe_fee INT NOT NULL, -- Stripe手数料
  creator_revenue INT NOT NULL, -- 出品者取り分
  stripe_payment_intent_id TEXT UNIQUE,
  status TEXT DEFAULT 'completed' CHECK (status IN ('pending', 'completed', 'refunded')),
  purchased_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (user_id, magazine_id) -- 二重購入防止
);

CREATE INDEX idx_purchases_user_id ON purchases(user_id);
CREATE INDEX idx_purchases_magazine_id ON purchases(magazine_id);

-- フォロー関係
CREATE TABLE follows (
  follower_id UUID REFERENCES users(id) ON DELETE CASCADE,
  following_id UUID REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (follower_id, following_id),
  CHECK (follower_id != following_id)
);

CREATE INDEX idx_follows_following_id ON follows(following_id);

-- いいね
CREATE TABLE likes (
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  entry_id UUID REFERENCES entries(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (user_id, entry_id)
);

CREATE INDEX idx_likes_entry_id ON likes(entry_id);

-- AI認識キャッシュ
CREATE TABLE ai_cache (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  species_key TEXT UNIQUE NOT NULL, -- 例: "plant_cherry_blossom_somei_yoshino"
  title TEXT NOT NULL,
  ai_comment TEXT NOT NULL,
  genre TEXT,
  auto_tags TEXT[],
  usage_count INT DEFAULT 1,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_ai_cache_species_key ON ai_cache(species_key);

-- 通知
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('like', 'follow', 'new_magazine', 'purchase')),
  actor_id UUID REFERENCES users(id) ON DELETE CASCADE,
  target_entry_id UUID REFERENCES entries(id) ON DELETE CASCADE,
  target_magazine_id UUID REFERENCES magazines(id) ON DELETE CASCADE,
  data JSONB,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_notifications_user_id ON notifications(user_id, created_at DESC);
CREATE INDEX idx_notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
```

### 2.2 トリガー・関数

```sql
-- いいね数の自動更新
CREATE OR REPLACE FUNCTION update_entry_like_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE entries SET like_count = like_count + 1 WHERE id = NEW.entry_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE entries SET like_count = like_count - 1 WHERE id = OLD.entry_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_likes_count
AFTER INSERT OR DELETE ON likes
FOR EACH ROW EXECUTE FUNCTION update_entry_like_count();

-- タグ使用回数の自動更新
CREATE OR REPLACE FUNCTION update_tag_usage_count()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE tags SET usage_count = usage_count + 1 WHERE id = NEW.tag_id;
  ELSIF TG_OP = 'DELETE' THEN
    UPDATE tags SET usage_count = usage_count - 1 WHERE id = OLD.tag_id;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_tags_count
AFTER INSERT OR DELETE ON entry_tags
FOR EACH ROW EXECUTE FUNCTION update_tag_usage_count();

-- 更新日時の自動更新
CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_folders_updated_at BEFORE UPDATE ON folders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_entries_updated_at BEFORE UPDATE ON entries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
CREATE TRIGGER trg_magazines_updated_at BEFORE UPDATE ON magazines
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();
```

---

## 3. RLS（Row Level Security）ポリシー

### 3.1 users
```sql
ALTER TABLE users ENABLE ROW LEVEL SECURITY;

-- 誰でも閲覧可能（公開プロフィール）
CREATE POLICY "users_select_all" ON users FOR SELECT USING (true);

-- 自分のプロフィールのみ更新可
CREATE POLICY "users_update_own" ON users FOR UPDATE USING (auth.uid() = id);
```

### 3.2 folders
```sql
ALTER TABLE folders ENABLE ROW LEVEL SECURITY;

-- 自分のフォルダは全操作可
CREATE POLICY "folders_own_all" ON folders FOR ALL USING (auth.uid() = user_id);

-- 他人は閲覧不可（フォルダ自体は非公開、中の公開エントリのみ見える）
```

### 3.3 entries
```sql
ALTER TABLE entries ENABLE ROW LEVEL SECURITY;

-- 自分のエントリは全操作可
CREATE POLICY "entries_own_all" ON entries FOR ALL USING (auth.uid() = user_id);

-- 公開エントリは誰でも閲覧可
CREATE POLICY "entries_public_select" ON entries FOR SELECT 
  USING (is_public = TRUE);
```

### 3.4 magazines
```sql
ALTER TABLE magazines ENABLE ROW LEVEL SECURITY;

-- 自分のマガジンは全操作可
CREATE POLICY "magazines_own_all" ON magazines FOR ALL USING (auth.uid() = user_id);

-- 公開マガジンは誰でも閲覧可（購入画面用）
CREATE POLICY "magazines_published_select" ON magazines FOR SELECT 
  USING (status = 'published');
```

### 3.5 magazine_entries
```sql
ALTER TABLE magazine_entries ENABLE ROW LEVEL SECURITY;

-- 購入済みまたは自分のマガジンなら閲覧可
CREATE POLICY "magazine_entries_select" ON magazine_entries FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM magazines m WHERE m.id = magazine_id AND m.user_id = auth.uid()
  )
  OR EXISTS (
    SELECT 1 FROM purchases p WHERE p.magazine_id = magazine_entries.magazine_id 
    AND p.user_id = auth.uid() AND p.status = 'completed'
  )
);

-- プレビュー用：最初の3エントリは誰でも閲覧可
CREATE POLICY "magazine_entries_preview" ON magazine_entries FOR SELECT USING (
  sort_order <= 3 AND EXISTS (
    SELECT 1 FROM magazines m WHERE m.id = magazine_id AND m.status = 'published'
  )
);
```

### 3.6 purchases
```sql
ALTER TABLE purchases ENABLE ROW LEVEL SECURITY;

-- 購入者自身と出品者が閲覧可
CREATE POLICY "purchases_select" ON purchases FOR SELECT USING (
  auth.uid() = user_id 
  OR EXISTS (
    SELECT 1 FROM magazines m WHERE m.id = magazine_id AND m.user_id = auth.uid()
  )
);
```

### 3.7 likes, follows, notifications
```sql
ALTER TABLE likes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "likes_own" ON likes FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "likes_select_all" ON likes FOR SELECT USING (true);

ALTER TABLE follows ENABLE ROW LEVEL SECURITY;
CREATE POLICY "follows_own" ON follows FOR ALL USING (auth.uid() = follower_id);
CREATE POLICY "follows_select_all" ON follows FOR SELECT USING (true);

ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "notifications_own" ON notifications FOR ALL USING (auth.uid() = user_id);
```

---

## 4. Supabase Storage 設計

### 4.1 バケット構造

| バケット名 | 公開/非公開 | 用途 |
|---|---|---|
| `avatars` | 公開 | ユーザーアバター画像 |
| `thumbnails` | 公開 | 公開エントリのサムネイル（最大 512×512） |
| `magazine-images` | 非公開 | マガジン用画像（最大 1200×1200） |
| `magazine-covers` | 公開 | マガジン表紙（最大 1200×1200） |

### 4.2 ストレージポリシー
```sql
-- avatars: 自分のみアップロード可、誰でも閲覧可
CREATE POLICY "avatars_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (storage.foldername(name))[1] = auth.uid()::text);

-- thumbnails: 自分のみアップロード可、誰でも閲覧可
CREATE POLICY "thumbnails_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'thumbnails' AND (storage.foldername(name))[1] = auth.uid()::text);

-- magazine-images: 自分のみアップロード可、購入者のみ閲覧可
CREATE POLICY "magazine_images_upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'magazine-images' AND (storage.foldername(name))[1] = auth.uid()::text);

CREATE POLICY "magazine_images_select" ON storage.objects FOR SELECT USING (
  bucket_id = 'magazine-images' AND (
    -- 所有者
    (storage.foldername(name))[1] = auth.uid()::text
    OR
    -- 購入済み（マガジンIDをパスから抽出して照合）
    EXISTS (
      SELECT 1 FROM purchases p
      JOIN magazines m ON m.id = p.magazine_id
      WHERE p.user_id = auth.uid()
      AND p.status = 'completed'
      AND (storage.foldername(name))[2] = m.id::text
    )
  )
);
```

### 4.3 画像のパス規則
- アバター: `avatars/{user_id}/avatar.jpg`
- サムネイル: `thumbnails/{user_id}/{entry_id}.jpg`
- マガジン画像: `magazine-images/{user_id}/{magazine_id}/{entry_id}.jpg`
- マガジン表紙: `magazine-covers/{user_id}/{magazine_id}/cover.jpg`

---

## 5. APIエンドポイント設計

Supabase自動生成RESTと、カスタムEdge Functionsを併用。

### 5.1 Edge Functions一覧

| 関数名 | メソッド | 用途 |
|---|---|---|
| `recognize-image` | POST | Claude Vision APIで画像認識 + キャッシュチェック |
| `create-magazine` | POST | マガジン作成（画像アップロード + DB登録をアトミック化） |
| `create-checkout-session` | POST | Stripeチェックアウトセッション作成 |
| `stripe-webhook` | POST | Stripe Webhook受信（購入完了処理） |
| `onboard-creator` | POST | Stripe Connect Express アカウント作成 |
| `get-creator-dashboard` | GET | 出品者用ダッシュボードデータ |
| `search-entries-near` | POST | GPS近傍検索（PostGIS利用） |

### 5.2 recognize-image

**リクエスト**
```json
{
  "image_base64": "/9j/4AAQSkZJRg...",
  "gps": { "lat": 35.6762, "lng": 139.6503 },
  "captured_at": "2026-04-17T10:30:00Z"
}
```

**処理フロー**
1. 画像をClaude Vision APIに送信
2. 認識結果から`species_key`を生成（例: `plant_cherry_blossom_somei_yoshino`）
3. `ai_cache`テーブルを検索
4. ヒットすれば: キャッシュデータを返却（title、ai_comment、auto_tags）、場所情報のみ差し替え
5. ミスなら: Claude APIで3行コメント生成 → キャッシュに保存
6. GPS座標があればGoogle Places APIで近隣の店舗情報も取得（店舗ジャンルと判定した場合のみ）

**レスポンス**
```json
{
  "title": "ソメイヨシノ",
  "genre": "plant",
  "ai_comment": "桜の代表格。明治時代に東京で作られた園芸品種で、全国に植えられています。接ぎ木で増やされるため、同じクローンが多いのが特徴です。",
  "auto_tags": ["植物", "バラ科", "春", "東京都"],
  "cached": true
}
```

### 5.3 create-magazine

**リクエスト**
```json
{
  "title": "通勤路の野草図鑑",
  "description": "毎日の散歩で出会った野草たち",
  "price": 500,
  "cover_entry_id": "uuid-of-cover-entry",
  "entries": [
    { "entry_id": "uuid1", "sort_order": 1 },
    { "entry_id": "uuid2", "sort_order": 2 }
  ]
}
```

**処理フロー**
1. ユーザーのエントリIDがすべて本人所有か検証
2. 画像をローカル→Supabase Storage（`magazine-images`バケット）にコピー
3. magazinesテーブルとmagazine_entriesテーブルにアトミックに挿入
4. statusは`draft`で作成、別エンドポイントで`published`に変更

### 5.4 create-checkout-session

**リクエスト**
```json
{
  "magazine_id": "uuid"
}
```

**処理フロー**
1. マガジン情報を取得
2. 既購入チェック
3. Stripeチェックアウトセッション作成（Stripe Connect Destination Charges）
4. セッションURLを返却（Webブラウザで決済）

**レスポンス**
```json
{
  "checkout_url": "https://checkout.stripe.com/pay/cs_..."
}
```

### 5.5 stripe-webhook

**イベント**
- `checkout.session.completed`: 購入完了 → purchasesテーブルに記録、通知作成
- `charge.refunded`: 返金 → purchasesのステータス更新

### 5.6 search-entries-near

**リクエスト**
```json
{
  "lat": 35.6762,
  "lng": 139.6503,
  "radius_km": 5,
  "genre": "plant"
}
```

**処理**: PostGISの `ST_DWithin` を使って半径内の公開エントリを検索

---

## 6. Claude Vision API 統合

### 6.1 プロンプト設計

```
以下の画像を分析してください。

1. 何が写っているか判別してください（植物/鳥/虫/食べ物/建物・店舗/場所・風景/その他）
2. 具体的な名前を特定してください（品種・種名・店舗名など）
3. 以下のJSON形式で返してください:

{
  "genre": "plant|bird|insect|food|place|spot|other",
  "title": "具体的な名称",
  "species_key": "識別用キー（例: plant_cherry_blossom_somei_yoshino）",
  "ai_comment": "80-120文字程度の3行コメント（特徴、豆知識、観察ポイントなど）",
  "auto_tags": ["タグ1", "タグ2", "タグ3", "タグ4"],
  "confidence": 0.0-1.0
}

確信度が低い場合（confidence < 0.6）は、titleを「不明」としてください。
その場合もJSON形式で返してください。
```

### 6.2 コスト最適化戦略

1. **キャッシュチェック**: `species_key`で検索、ヒットすればAPI呼び出しスキップ（コメント部分のみ再利用）
2. **画像サイズ制限**: API送信前に最大 1024×1024 にリサイズ
3. **低信頼度の場合**: ユーザーに手動入力を促し、Vision API再呼び出しをしない
4. **レート制限**: 1ユーザーあたり1分10回まで

### 6.3 キャッシュヒット率の想定

ローンチ直後はキャッシュなしでコスト高。運用3-6ヶ月でヒット率50%以上を目標。

---

## 7. Stripe Connect 統合

### 7.1 アカウント種別
**Express アカウント**を使用（簡易オンボーディング）

### 7.2 決済モデル
**Destination Charges** を使用:
- 購入者がStripeで決済 → Findiaの口座に全額入金 → プラットフォーム手数料を差し引いて出品者に転送

### 7.3 手数料計算例（¥1,000のマガジンの場合）

| 項目 | 金額 |
|---|---|
| 販売価格 | ¥1,000 |
| Stripe手数料（3.6%）| ¥36 |
| プラットフォーム手数料（20%）| ¥200 |
| 出品者取り分 | ¥764 |

### 7.4 振込スケジュール
- 月末締め翌月25日払い
- 最低振込額: ¥1,000（未満は翌月繰越）
- Stripe Express のダッシュボードから出品者自身で引き出しも可能

---

## 8. Apple審査対応

### 8.1 Web購入の分離
**アプリ内では購入機能を一切持たない** (note型)

| アプリ内 | Webサイト |
|---|---|
| 図鑑作成・管理 | マガジン探索・購入 |
| 自分の図鑑閲覧 | マガジンプレビュー |
| 購入済みマガジン閲覧 | Stripe決済 |
| 撮影・AI認識 | ー |

### 8.2 Webサイト構成 (web.findia.app)
- ランディングページ
- マガジン一覧
- マガジン詳細（プレビュー: 表紙 + 目次 + 最初の3エントリ）
- Stripeチェックアウト
- 購入完了ページ → 「アプリで読む」の導線（Universal Link）

### 8.3 アプリ内の導線
- 「設定」→「マガジンを探す」でWebサイトを外部ブラウザで開く（WebView不可、Safari起動）
- 購入後はUniversal Linkでアプリに戻り、購入済みマガジンを閲覧

---

## 9. 認証フロー

### 9.1 Sign in with Apple（必須）
- iOS ネイティブの認証シート
- Apple IDトークン → Supabase Auth

### 9.2 Google Sign-In
- GoogleサインインSDK
- IDトークン → Supabase Auth

### 9.3 Email + Password
- Supabase Authの標準フロー
- メール認証必須

### 9.4 初回サインイン時の処理
```
サインイン成功 
  → auth.users にレコード作成（Supabase自動）
  → usersテーブルに対応レコード作成（Edge Function or Trigger）
  → usernameの初期値はランダム、後から変更可
  → account_level = 2 (通常ユーザー)
```

### 9.5 クリエイターへのアップグレード
```
「マガジンを販売する」ボタン
  → Stripe Connect Express のオンボーディング画面（Webブラウザ）
  → オンボーディング完了
  → Webhook受信 → usersテーブルの stripe_account_id を更新
  → account_level = 3 (クリエイター) に昇格
```

---

## 10. Phase 1 実装順序

Claude Codeでの開発推奨順序:

1. **Supabaseプロジェクト作成 + スキーマ適用**
2. **RLSポリシー設定**
3. **Storage バケット作成**
4. **認証フロー実装**（Apple / Google / Email）
5. **Edge Function: recognize-image**（Vision API統合）
6. **REST API: フォルダCRUD**
7. **REST API: エントリCRUD**（画像アップロード込み）
8. **REST API: タグ管理**
9. **Edge Function: search-entries-near**（GPS近傍検索）
10. **REST API: フォロー・いいね**
11. **Edge Function: create-magazine**
12. **Stripe Connect オンボーディング**
13. **Edge Function: create-checkout-session**
14. **Edge Function: stripe-webhook**
15. **通知システム（Supabase Realtime）**
16. **Webサイト構築**（Next.js + Vercel）

---

## 11. 環境変数

```bash
# Supabase
SUPABASE_URL=
SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=

# Claude API
ANTHROPIC_API_KEY=

# Google
GOOGLE_PLACES_API_KEY=
GOOGLE_OAUTH_CLIENT_ID_IOS=
GOOGLE_OAUTH_CLIENT_ID_WEB=

# Apple
APPLE_BUNDLE_ID=com.findia.app
APPLE_TEAM_ID=

# Stripe
STRIPE_SECRET_KEY=
STRIPE_PUBLISHABLE_KEY=
STRIPE_WEBHOOK_SECRET=
STRIPE_CONNECT_CLIENT_ID=

# AdMob
ADMOB_APP_ID_IOS=
ADMOB_BANNER_UNIT_ID=
```

---

## 12. 注意事項・運用方針

### 12.1 API コスト監視
- Claude Vision APIの使用量を日次で監視
- 月¥10万を超えたらアラート → 撤退ライン検討
- キャッシュヒット率を週次でレビュー

### 12.2 違反コンテンツ対策
- Phase 1では通報機能のみ（運営判断で非公開化）
- Phase 2でAIによる自動スクリーニング検討

### 12.3 バックアップ
- Supabase自動バックアップ（有料プラン）
- 画像はSupabase Storageのみ（冗長化はSupabase任せ）

### 12.4 パフォーマンス目標
- API レスポンス: p95 < 500ms
- 画像認識: p95 < 8秒（Claude API依存）
- GPS近傍検索: p95 < 300ms

---

**以上、バックエンド仕様書v1.0**
