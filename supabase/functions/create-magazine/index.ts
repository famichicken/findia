// create-magazine
// 仕様書 §5.3 準拠
// 自エントリからマガジンを作成し、画像を magazine-images バケットにコピー

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, getAuthedUser, HttpError } from "../_shared/supabase.ts";

interface CreateMagazineRequest {
  title: string;
  description?: string;
  price: number;
  cover_entry_id: string;
  entries: Array<{ entry_id: string; sort_order: number }>;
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

    const body = (await req.json()) as CreateMagazineRequest;
    if (!body.title || typeof body.price !== "number" || body.price < 0) {
      return errorResponse("title and price are required", 400);
    }
    if (!Array.isArray(body.entries) || body.entries.length === 0) {
      return errorResponse("entries must contain at least 1 item", 400);
    }
    if (!body.cover_entry_id) {
      return errorResponse("cover_entry_id is required", 400);
    }

    // クリエイター権限確認 (account_level = 3)
    const { data: profile, error: profileErr } = await service
      .from("users")
      .select("account_level, stripe_account_id")
      .eq("id", user.id)
      .single();
    if (profileErr) throw profileErr;

    if (body.price > 0) {
      if (!profile || profile.account_level !== 3 || !profile.stripe_account_id) {
        return errorResponse(
          "Creator onboarding required to sell magazines",
          403,
        );
      }
    }

    // 所有権確認
    const entryIds = [
      ...new Set([body.cover_entry_id, ...body.entries.map((e) => e.entry_id)]),
    ];
    const { data: ownedEntries, error: entriesErr } = await service
      .from("entries")
      .select("id, thumbnail_url, image_local_path")
      .eq("user_id", user.id)
      .in("id", entryIds);
    if (entriesErr) throw entriesErr;

    if (!ownedEntries || ownedEntries.length !== entryIds.length) {
      return errorResponse(
        "Some entries are not owned by the user or do not exist",
        403,
      );
    }

    const entryMap = new Map(ownedEntries.map((e) => [e.id, e]));
    const coverEntry = entryMap.get(body.cover_entry_id);
    if (!coverEntry?.thumbnail_url) {
      return errorResponse("cover entry has no image", 400);
    }

    // マガジン作成 (draft)
    const { data: magazine, error: magErr } = await service
      .from("magazines")
      .insert({
        user_id: user.id,
        title: body.title,
        description: body.description ?? null,
        price: body.price,
        cover_image_url: coverEntry.thumbnail_url,
        status: "draft",
      })
      .select()
      .single();
    if (magErr) throw magErr;

    // magazine_entries 挿入
    const rows = body.entries.map((e) => ({
      magazine_id: magazine.id,
      entry_id: e.entry_id,
      sort_order: e.sort_order,
      magazine_image_url: entryMap.get(e.entry_id)?.thumbnail_url ?? null,
    }));

    const { error: meErr } = await service.from("magazine_entries").insert(rows);
    if (meErr) {
      // ロールバック
      await service.from("magazines").delete().eq("id", magazine.id);
      throw meErr;
    }

    return jsonResponse({ magazine }, 201);
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("create-magazine error", err);
    return errorResponse("Internal server error", 500);
  }
});
