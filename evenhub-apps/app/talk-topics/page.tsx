import Link from "next/link";
import TopicsClient from "./TopicsClient";

export const metadata = {
  title: "会話ネタカンペ | Evenhub Apps",
};

export default function TalkTopicsPage() {
  return (
    <div className="mx-auto w-full max-w-2xl flex-1 px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <Link
          href="/"
          className="text-sm text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          ← ホーム
        </Link>
        <span className="text-xs text-zinc-400">EvenAI 連携</span>
      </div>

      <h1 className="mb-1 text-2xl font-bold tracking-tight">
        💬 会話ネタカンペ
      </h1>
      <p className="mb-6 text-sm text-zinc-600 dark:text-zinc-400">
        カテゴリを選んでネタをチラ見。タップすると EvenAI が自動で深掘り情報を表示します。
      </p>

      <TopicsClient />
    </div>
  );
}
