# Findia Backend

Supabase ベースの Findia バックエンド実装です。
仕様書 `Findia_Backend_Spec.md` v1.0 に準拠しています。

## 構成

```
supabase/
├── config.toml                     # Supabase ローカル開発設定
├── migrations/
│   ├── 20260417000001_schema.sql   # テーブル・インデックス
│   ├── 20260417000002_triggers.sql # トリガー・補助関数
│   ├── 20260417000003_rls.sql      # RLS ポリシー
│   ├── 20260417000004_storage.sql  # Storage バケット・ポリシー
│   └── 20260417000005_rpc.sql      # RPC (検索・公開・レート制限)
└── functions/
    ├── _shared/                    # 共通 util (CORS, Supabase client, 手数料)
    ├── recognize-image/            # Claude Vision 画像認識 (§5.2)
    ├── create-magazine/            # マガジン作成 (§5.3)
    ├── create-checkout-session/    # Stripe Checkout 起票 (§5.4)
    ├── stripe-webhook/             # 決済・返金・Connect 更新 (§5.5)
    ├── onboard-creator/            # Stripe Connect オンボーディング (§9.5)
    ├── search-entries-near/        # GPS 近傍検索 (§5.6)
    └── get-creator-dashboard/      # 出品者ダッシュボード集計
```

## セットアップ

### 1. 前提

- [Supabase CLI](https://supabase.com/docs/guides/cli) v1.200 以上
- Docker (ローカル実行時)
- Stripe アカウント (Connect 有効化済み)
- Anthropic API キー
- Google Cloud プロジェクト (Places API 有効化、OAuth クライアント発行)

### 2. 環境変数

```bash
cp .env.example .env
# .env を編集して各種キーを入力
```

Supabase 側の Secrets にも反映:

```bash
supabase secrets set --env-file .env
```

### 3. ローカル起動

```bash
supabase start
supabase db reset        # マイグレーション適用
supabase functions serve
```

### 4. 本番デプロイ

```bash
# DB マイグレーション
supabase link --project-ref <project-ref>
supabase db push

# Edge Functions
supabase functions deploy recognize-image
supabase functions deploy create-magazine
supabase functions deploy create-checkout-session
supabase functions deploy stripe-webhook --no-verify-jwt
supabase functions deploy onboard-creator
supabase functions deploy search-entries-near
supabase functions deploy get-creator-dashboard
```

## API 概要

### REST (Supabase 自動生成)

標準の PostgREST 経由で、RLS で制御:

| リソース | 操作 |
|---|---|
| `folders` | 本人のみ CRUD |
| `entries` | 本人は全操作、他者は `is_public = true` のみ閲覧 |
| `magazines` | 本人は全操作、他者は `status = 'published'` のみ閲覧 |
| `magazine_entries` | 所有者 or 購入者のみ閲覧、プレビューは `sort_order <= 3` |
| `purchases` | 購入者と出品者のみ閲覧 |
| `likes` / `follows` / `notifications` | 本人中心 |

RPC:

| 関数 | 用途 |
|---|---|
| `search_entries_near(lat,lng,radius_km,genre,limit)` | PostGIS 近傍検索 |
| `publish_magazine(magazine_id)` | ドラフト → 公開 |
| `mark_notifications_read(ids)` | 通知既読化 |
| `attach_tags_to_entry(entry_id, tag_names[], is_ai_generated)` | タグ付与 |

### Edge Functions

| エンドポイント | メソッド | JWT | 概要 |
|---|---|---|---|
| `/functions/v1/recognize-image` | POST | 必須 | 画像認識 + キャッシュ + Places |
| `/functions/v1/create-magazine` | POST | 必須 | マガジン作成 (draft) |
| `/functions/v1/create-checkout-session` | POST | 必須 | Stripe Checkout URL 発行 |
| `/functions/v1/stripe-webhook` | POST | なし | Stripe Webhook |
| `/functions/v1/onboard-creator` | POST | 必須 | Connect アカウント + リンク発行 |
| `/functions/v1/search-entries-near` | POST | 必須 | 近傍検索 (RPC ラッパー) |
| `/functions/v1/get-creator-dashboard` | GET/POST | 必須 | 出品者向け集計 |

## 手数料計算 (仕様 §7.3)

`¥1,000` のマガジンを例に:

| 項目 | 金額 |
|---|---|
| 販売価格 | ¥1,000 |
| Stripe 手数料 (3.6%) | ¥36 |
| プラットフォーム手数料 (20%) | ¥200 |
| 出品者取り分 | ¥764 |

`supabase/functions/_shared/fees.ts` の `calculateFees` で算出しています。

## AI キャッシュ (仕様 §6)

- 認識結果の `species_key` をキーに `ai_cache` に保存
- 次回以降は Claude API を呼ばずキャッシュ値を返却
- レート制限: 1 ユーザーあたり `recognize-image` は 1 分 10 回

## Apple 審査対応 (仕様 §8)

- アプリ内課金は**実装しない**
- 購入導線は外部ブラウザで `WEB_BASE_URL` (デフォルト `https://web.findia.app`) を開く
- 購入完了後の復帰は Universal Link で処理

## 次ステップ

1. Supabase プロジェクトを作成し、`.env` を設定
2. `supabase db push` でスキーマ適用
3. `supabase functions deploy` で Edge Functions デプロイ
4. Stripe ダッシュボードで Webhook を `stripe-webhook` の URL に設定
   - 購読イベント: `checkout.session.completed` / `charge.refunded` / `account.updated`
5. 必要に応じて `ai_cache` の初期データを投入
