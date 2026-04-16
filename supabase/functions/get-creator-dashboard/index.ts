// get-creator-dashboard
// 仕様書 §5.1 準拠
// 出品者用のダッシュボード集計データを返す

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, getAuthedUser, HttpError } from "../_shared/supabase.ts";

interface MagazineStat {
  id: string;
  title: string;
  status: string;
  price: number;
  purchase_count: number;
  total_revenue: number;
  published_at: string | null;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "GET" && req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  try {
    const { user } = await getAuthedUser(req);
    const service = getServiceClient();

    const { data: magazines, error: magErr } = await service
      .from("magazines")
      .select("id, title, status, price, published_at")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    if (magErr) throw magErr;

    const magazineIds = (magazines ?? []).map((m) => m.id);

    // 集計: 購入件数・売上
    const { data: purchases, error: purErr } = magazineIds.length
      ? await service
          .from("purchases")
          .select("magazine_id, amount, platform_fee, stripe_fee, creator_revenue, status, purchased_at")
          .in("magazine_id", magazineIds)
          .eq("status", "completed")
      : { data: [], error: null };
    if (purErr) throw purErr;

    const byMagazine = new Map<string, { count: number; revenue: number; gross: number }>();
    let totalGross = 0;
    let totalCreator = 0;

    for (const p of purchases ?? []) {
      const row = byMagazine.get(p.magazine_id) ?? { count: 0, revenue: 0, gross: 0 };
      row.count += 1;
      row.revenue += p.creator_revenue;
      row.gross += p.amount;
      byMagazine.set(p.magazine_id, row);
      totalGross += p.amount;
      totalCreator += p.creator_revenue;
    }

    const stats: MagazineStat[] = (magazines ?? []).map((m) => ({
      id: m.id,
      title: m.title,
      status: m.status,
      price: m.price,
      purchase_count: byMagazine.get(m.id)?.count ?? 0,
      total_revenue: byMagazine.get(m.id)?.revenue ?? 0,
      published_at: m.published_at,
    }));

    // 直近30日のタイムライン
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const timeline: Record<string, number> = {};
    for (const p of purchases ?? []) {
      const d = new Date(p.purchased_at ?? "");
      if (d < thirtyDaysAgo) continue;
      const key = d.toISOString().slice(0, 10);
      timeline[key] = (timeline[key] ?? 0) + p.creator_revenue;
    }

    return jsonResponse({
      magazines: stats,
      summary: {
        magazine_count: magazines?.length ?? 0,
        published_count:
          magazines?.filter((m) => m.status === "published").length ?? 0,
        total_purchases: purchases?.length ?? 0,
        total_gross_revenue: totalGross,
        total_creator_revenue: totalCreator,
      },
      recent_30d_revenue: timeline,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("get-creator-dashboard error", err);
    return errorResponse("Internal server error", 500);
  }
});
