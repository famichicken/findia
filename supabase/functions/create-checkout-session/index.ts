// create-checkout-session
// 仕様書 §5.4 準拠
// Stripe Connect Destination Charges でチェックアウトセッション作成

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, getAuthedUser, HttpError } from "../_shared/supabase.ts";
import { calculateFees } from "../_shared/fees.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";

interface CheckoutRequest {
  magazine_id: string;
  success_url?: string;
  cancel_url?: string;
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

    const body = (await req.json()) as CheckoutRequest;
    if (!body.magazine_id) {
      return errorResponse("magazine_id is required", 400);
    }

    // マガジン取得
    const { data: magazine, error: magErr } = await service
      .from("magazines")
      .select("id, title, price, status, user_id, cover_image_url")
      .eq("id", body.magazine_id)
      .maybeSingle();
    if (magErr) throw magErr;
    if (!magazine || magazine.status !== "published") {
      return errorResponse("Magazine not found or not published", 404);
    }
    if (magazine.price <= 0) {
      return errorResponse("Magazine is free, no checkout needed", 400);
    }

    // 二重購入防止
    const { data: existing } = await service
      .from("purchases")
      .select("id")
      .eq("user_id", user.id)
      .eq("magazine_id", magazine.id)
      .eq("status", "completed")
      .maybeSingle();
    if (existing) {
      return errorResponse("Already purchased", 409);
    }

    // 出品者の Stripe アカウント取得
    const { data: creator, error: creatorErr } = await service
      .from("users")
      .select("stripe_account_id")
      .eq("id", magazine.user_id)
      .single();
    if (creatorErr) throw creatorErr;
    if (!creator?.stripe_account_id) {
      return errorResponse("Creator has no Stripe account configured", 400);
    }

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) return errorResponse("Stripe not configured", 500);

    const stripe = new Stripe(stripeKey, {
      apiVersion: "2024-06-20",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const fees = calculateFees(magazine.price);
    const webBaseUrl = Deno.env.get("WEB_BASE_URL") ?? "https://web.findia.app";

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: "jpy",
            unit_amount: magazine.price,
            product_data: {
              name: magazine.title,
              images: magazine.cover_image_url ? [magazine.cover_image_url] : [],
            },
          },
          quantity: 1,
        },
      ],
      payment_intent_data: {
        application_fee_amount: fees.platform_fee,
        transfer_data: {
          destination: creator.stripe_account_id,
        },
        metadata: {
          magazine_id: magazine.id,
          buyer_id: user.id,
          creator_id: magazine.user_id,
        },
      },
      metadata: {
        magazine_id: magazine.id,
        buyer_id: user.id,
      },
      success_url:
        body.success_url ??
        `${webBaseUrl}/magazines/${magazine.id}/purchased?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:
        body.cancel_url ?? `${webBaseUrl}/magazines/${magazine.id}`,
      customer_email: user.email ?? undefined,
    });

    return jsonResponse({
      checkout_url: session.url,
      session_id: session.id,
      fees,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("create-checkout-session error", err);
    return errorResponse("Internal server error", 500);
  }
});
