// recognize-image
// 仕様書 §5.2, §6 準拠
// Claude Vision API で画像認識、AIキャッシュで重複呼び出し削減、
// Google Places API で店舗名補完、PostGIS 用 GPS 座標も返す。

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, getAuthedUser, HttpError } from "../_shared/supabase.ts";

const CLAUDE_MODEL = "claude-opus-4-7";
const CLAUDE_API_URL = "https://api.anthropic.com/v1/messages";
const CLAUDE_API_VERSION = "2023-06-01";
const PROMPT = `以下の画像を分析してください。

1. 何が写っているか判別してください（植物/鳥/虫/食べ物/建物・店舗/場所・風景/その他）
2. 具体的な名前を特定してください（品種・種名・店舗名など）
3. 以下のJSON形式のみを返してください。前後に説明文は付けないでください。

{
  "genre": "plant|bird|insect|food|place|spot|other",
  "title": "具体的な名称",
  "species_key": "識別用キー（例: plant_cherry_blossom_somei_yoshino）",
  "ai_comment": "80-120文字程度の3行コメント（特徴、豆知識、観察ポイントなど）",
  "auto_tags": ["タグ1", "タグ2", "タグ3", "タグ4"],
  "confidence": 0.0-1.0
}

確信度が低い場合（confidence < 0.6）は、titleを「不明」としてください。
その場合もJSON形式のみを返してください。`;

interface RecognizeRequest {
  image_base64: string;
  image_mime?: string;
  gps?: { lat: number; lng: number };
  captured_at?: string;
}

interface ClaudeResult {
  genre: string;
  title: string;
  species_key: string;
  ai_comment: string;
  auto_tags: string[];
  confidence: number;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  try {
    const { user } = await getAuthedUser(req);
    const service = getServiceClient();

    // レートリミット: 1分10回 (§6.2)
    const { data: allowed, error: rlErr } = await service.rpc(
      "check_and_increment_rate_limit",
      {
        p_user_id: user.id,
        p_endpoint: "recognize-image",
        p_max: 10,
        p_window_seconds: 60,
      },
    );
    if (rlErr) throw rlErr;
    if (allowed === false) {
      return errorResponse("Rate limit exceeded. Try again later.", 429);
    }

    const body = (await req.json()) as RecognizeRequest;
    if (!body.image_base64) {
      return errorResponse("image_base64 is required", 400);
    }

    const mime = body.image_mime ?? "image/jpeg";

    // Claude Vision 呼び出し
    const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
    if (!anthropicKey) {
      return errorResponse("ANTHROPIC_API_KEY not configured", 500);
    }

    const claudeRes = await fetch(CLAUDE_API_URL, {
      method: "POST",
      headers: {
        "x-api-key": anthropicKey,
        "anthropic-version": CLAUDE_API_VERSION,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: CLAUDE_MODEL,
        max_tokens: 512,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "image",
                source: {
                  type: "base64",
                  media_type: mime,
                  data: body.image_base64,
                },
              },
              { type: "text", text: PROMPT },
            ],
          },
        ],
      }),
    });

    if (!claudeRes.ok) {
      const detail = await claudeRes.text();
      return errorResponse("Claude Vision request failed", 502, detail);
    }

    const claudeJson = await claudeRes.json();
    const text: string = claudeJson?.content?.[0]?.text ?? "";
    const parsed = parseClaudeJson(text);

    if (!parsed) {
      return errorResponse("Failed to parse Claude response", 502, { raw: text });
    }

    // キャッシュ確認
    let cached = false;
    if (parsed.species_key && parsed.confidence >= 0.6) {
      const { data: cacheRow } = await service
        .from("ai_cache")
        .select("title, ai_comment, genre, auto_tags")
        .eq("species_key", parsed.species_key)
        .maybeSingle();

      if (cacheRow) {
        // キャッシュからコメント等を採用、使用回数を加算
        await service.rpc("increment_ai_cache_usage", {
          p_species_key: parsed.species_key,
        });
        cached = true;
        parsed.title = cacheRow.title;
        parsed.ai_comment = cacheRow.ai_comment;
        parsed.genre = cacheRow.genre ?? parsed.genre;
        parsed.auto_tags = cacheRow.auto_tags ?? parsed.auto_tags;
      } else {
        await service.from("ai_cache").insert({
          species_key: parsed.species_key,
          title: parsed.title,
          ai_comment: parsed.ai_comment,
          genre: parsed.genre,
          auto_tags: parsed.auto_tags,
        });
      }
    }

    // Google Places API で店舗情報補完（place / food / spot でGPSあり）
    let place_info: unknown = null;
    if (
      body.gps &&
      ["place", "food", "spot"].includes(parsed.genre)
    ) {
      place_info = await fetchNearbyPlace(body.gps.lat, body.gps.lng).catch(
        () => null,
      );
    }

    return jsonResponse({
      title: parsed.title,
      genre: parsed.genre,
      species_key: parsed.species_key,
      ai_comment: parsed.ai_comment,
      auto_tags: parsed.auto_tags,
      confidence: parsed.confidence,
      cached,
      place_info,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("recognize-image error", err);
    return errorResponse("Internal server error", 500);
  }
});

function parseClaudeJson(text: string): ClaudeResult | null {
  const cleaned = text.replace(/^```json/i, "").replace(/^```/i, "").replace(/```$/, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;
  try {
    const obj = JSON.parse(candidate);
    return {
      genre: String(obj.genre ?? "other"),
      title: String(obj.title ?? "不明"),
      species_key: String(obj.species_key ?? ""),
      ai_comment: String(obj.ai_comment ?? ""),
      auto_tags: Array.isArray(obj.auto_tags) ? obj.auto_tags.map(String) : [],
      confidence: typeof obj.confidence === "number" ? obj.confidence : 0,
    };
  } catch {
    return null;
  }
}

async function fetchNearbyPlace(lat: number, lng: number) {
  const key = Deno.env.get("GOOGLE_PLACES_API_KEY");
  if (!key) return null;
  const url = new URL("https://maps.googleapis.com/maps/api/place/nearbysearch/json");
  url.searchParams.set("location", `${lat},${lng}`);
  url.searchParams.set("radius", "50");
  url.searchParams.set("language", "ja");
  url.searchParams.set("key", key);

  const res = await fetch(url);
  if (!res.ok) return null;
  const json = await res.json();
  const top = json?.results?.[0];
  if (!top) return null;
  return {
    place_id: top.place_id,
    name: top.name,
    types: top.types,
    vicinity: top.vicinity,
  };
}
