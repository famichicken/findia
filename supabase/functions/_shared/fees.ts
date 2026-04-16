// 手数料計算ロジック
// 仕様書 §7.3 準拠

export const PLATFORM_FEE_RATE = 0.20; // 20%
export const STRIPE_FEE_RATE = 0.036;  // 3.6%

export interface FeeBreakdown {
  amount: number;           // 販売価格 (円)
  stripe_fee: number;       // Stripe手数料 (円)
  platform_fee: number;     // プラットフォーム手数料 (円)
  creator_revenue: number;  // 出品者取り分 (円)
}

export function calculateFees(priceYen: number): FeeBreakdown {
  if (priceYen < 0) throw new Error("price must be non-negative");

  // Stripe手数料は総額から、プラットフォーム手数料も総額から差し引く
  // (Destination Charges で application_fee_amount にプラットフォーム手数料を指定)
  const stripeFee = Math.floor(priceYen * STRIPE_FEE_RATE);
  const platformFee = Math.floor(priceYen * PLATFORM_FEE_RATE);
  const creatorRevenue = priceYen - platformFee - stripeFee;

  return {
    amount: priceYen,
    stripe_fee: stripeFee,
    platform_fee: platformFee,
    creator_revenue: creatorRevenue,
  };
}
