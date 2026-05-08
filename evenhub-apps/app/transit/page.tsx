import Link from "next/link";

export const metadata = {
  title: "電車乗り換え案内 | Evenhub Apps",
};

export default function TransitPage() {
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <div className="mb-6">
        <Link
          href="/"
          className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          ← ホーム
        </Link>
      </div>

      <h1 className="mb-2 text-2xl font-bold tracking-tight">
        🚆 電車乗り換え案内
      </h1>
      <p className="mb-8 text-sm text-zinc-600 dark:text-zinc-400">
        駅すぱあとWebサービスAPI連携で経路検索を提供予定です。
      </p>

      <div className="rounded-2xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
        Phase 2 で実装します
        <br />
        （駅すぱあとAPI契約 → 検索フォーム → 経路結果）
      </div>
    </div>
  );
}
