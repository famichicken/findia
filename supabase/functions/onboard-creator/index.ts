// onboard-creator
// 仕様書 §9.5 準拠
// Stripe Connect Express アカウントを作成し、オンボーディング URL を返す

import { handleCors, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { getServiceClient, getAuthedUser, HttpError } from "../_shared/supabase.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";

Deno.serve(async (req) => {
  const cors = handleCors(req);
  if (cors) return cors;

  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405);
  }

  try {
    const { user } = await getAuthedUser(req);
    const service = getServiceClient();

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) return errorResponse("Stripe not configured", 500);
    const stripe = new Stripe(stripeKey, {
      apiVersion: "2024-06-20",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const { data: profile, error: profileErr } = await service
      .from("users")
      .select("stripe_account_id, account_level")
      .eq("id", user.id)
      .single();
    if (profileErr) throw profileErr;

    let stripeAccountId = profile?.stripe_account_id;
    if (!stripeAccountId) {
      const account = await stripe.accounts.create({
        type: "express",
        country: "JP",
        email: user.email ?? undefined,
        capabilities: {
          transfers: { requested: true },
          card_payments: { requested: true },
        },
        business_type: "individual",
        metadata: { findia_user_id: user.id },
      });
      stripeAccountId = account.id;

      await service
        .from("users")
        .update({ stripe_account_id: stripeAccountId })
        .eq("id", user.id);
    }

    const webBaseUrl = Deno.env.get("WEB_BASE_URL") ?? "https://web.findia.app";
    const link = await stripe.accountLinks.create({
      account: stripeAccountId,
      refresh_url: `${webBaseUrl}/creator/onboarding?refresh=1`,
      return_url: `${webBaseUrl}/creator/onboarding/complete`,
      type: "account_onboarding",
    });

    return jsonResponse({
      url: link.url,
      stripe_account_id: stripeAccountId,
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return errorResponse(err.message, err.status, err.detail);
    }
    console.error("onboard-creator error", err);
    return errorResponse("Internal server error", 500);
  }
});
