// stripe-webhook
// 仕様書 §5.5 準拠
// checkout.session.completed / charge.refunded / account.updated を処理

import { corsHeaders } from "../_shared/cors.ts";
import { getServiceClient } from "../_shared/supabase.ts";
import { calculateFees } from "../_shared/fees.ts";
import Stripe from "https://esm.sh/stripe@14.25.0?target=deno";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!stripeKey || !webhookSecret) {
    return new Response("Stripe not configured", { status: 500 });
  }

  const stripe = new Stripe(stripeKey, {
    apiVersion: "2024-06-20",
    httpClient: Stripe.createFetchHttpClient(),
  });

  const signature = req.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature", { status: 400 });
  }

  const rawBody = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      rawBody,
      signature,
      webhookSecret,
      undefined,
      Stripe.createSubtleCryptoProvider(),
    );
  } catch (err) {
    console.error("signature verification failed", err);
    return new Response("Invalid signature", { status: 400 });
  }

  const service = getServiceClient();

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const magazineId = session.metadata?.magazine_id;
        const buyerId = session.metadata?.buyer_id;
        const paymentIntentId =
          typeof session.payment_intent === "string"
            ? session.payment_intent
            : session.payment_intent?.id;

        if (!magazineId || !buyerId || !paymentIntentId) {
          console.error("missing metadata", session.id);
          break;
        }

        const { data: magazine } = await service
          .from("magazines")
          .select("id, price, user_id")
          .eq("id", magazineId)
          .single();
        if (!magazine) break;

        const fees = calculateFees(magazine.price);

        const { error: insertErr } = await service.from("purchases").upsert(
          {
            user_id: buyerId,
            magazine_id: magazine.id,
            amount: fees.amount,
            platform_fee: fees.platform_fee,
            stripe_fee: fees.stripe_fee,
            creator_revenue: fees.creator_revenue,
            stripe_payment_intent_id: paymentIntentId,
            status: "completed",
          },
          { onConflict: "user_id,magazine_id" },
        );
        if (insertErr) {
          console.error("insert purchase failed", insertErr);
          throw insertErr;
        }

        // マガジン集計
        await service
          .from("magazines")
          .update({
            purchase_count: (await service
              .from("purchases")
              .select("id", { count: "exact", head: true })
              .eq("magazine_id", magazine.id)
              .eq("status", "completed")).count ?? 0,
          })
          .eq("id", magazine.id);

        // RPCで出品者への通知を作成
        await service.from("notifications").insert({
          user_id: magazine.user_id,
          type: "purchase",
          actor_id: buyerId,
          target_magazine_id: magazine.id,
          data: { amount: fees.amount, creator_revenue: fees.creator_revenue },
        });
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const paymentIntentId =
          typeof charge.payment_intent === "string"
            ? charge.payment_intent
            : charge.payment_intent?.id;
        if (!paymentIntentId) break;

        await service
          .from("purchases")
          .update({ status: "refunded" })
          .eq("stripe_payment_intent_id", paymentIntentId);
        break;
      }

      case "account.updated": {
        // Stripe Connect オンボーディング完了時
        const account = event.data.object as Stripe.Account;
        if (account.details_submitted && account.charges_enabled) {
          const { data: creator } = await service
            .from("users")
            .select("id")
            .eq("stripe_account_id", account.id)
            .maybeSingle();
          if (creator) {
            await service
              .from("users")
              .update({ account_level: 3 })
              .eq("id", creator.id);
          }
        }
        break;
      }

      default:
        // 未処理イベントは無視
        break;
    }

    return new Response(JSON.stringify({ received: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("webhook handler error", err);
    return new Response("Webhook handler failed", { status: 500 });
  }
});
