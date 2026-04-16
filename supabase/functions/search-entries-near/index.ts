// search-entries-near
// 仕様書 §5.6 準拠
// PostGIS RPC 関数を呼んで近傍の公開エントリを返す

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, HttpError } from "../_shared/supabase.ts";

interface SearchRequest {
  lat: number;
  lng: number;
  radius_km?: number;
  genre?: string | null;
  limit?: number;
}

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  try {
    const body = (await req.json()) as SearchRequest;
    if (typeof body.lat !== "number" || typeof body.lng !== "number") {
      return errorResponse("lat and lng are required", 400);
    }
    if (body.lat < -90 || body.lat > 90 || body.lng < -180 || body.lng > 180) {
      return errorResponse("lat/lng out of range", 400);
    }

    const radius = Math.min(Math.max(body.radius_km ?? 5, 0.1), 50);
    const limit = Math.min(Math.max(body.limit ?? 50, 1), 200);

    const service = getServiceClient();
    const { data, error } = await service.rpc("search_entries_near", {
      p_lat: body.lat,
      p_lng: body.lng,
      p_radius_km: radius,
      p_genre: body.genre ?? null,
      p_limit: limit,
    });

    if (error) throw error;

    return jsonResponse({ results: data ?? [] });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("search-entries-near error", err);
    return errorResponse("Internal server error", 500);
  }
});
