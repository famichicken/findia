import Link from "next/link";

export default function Home() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-16">
      <div className="w-full max-w-2xl">
        <h1 className="mb-2 text-3xl font-bold tracking-tight sm:text-4xl">
          Evenhub Apps
        </h1>
        <p className="mb-10 text-zinc-600 dark:text-zinc-400">
          会話と移動をサポートする2つのミニアプリ
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <Link
            href="/talk-topics"
            className="group rounded-2xl border border-zinc-200 bg-white p-6 transition hover:border-zinc-400 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-600"
          >
            <div className="mb-3 text-2xl">💬</div>
            <h2 className="mb-1 text-lg font-semibold">会話ネタカンペ</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              話題に困ったとき、定番ネタを大量にチラ見＆EvenAIで深掘り
            </p>
          </Link>

          <Link
            href="/transit"
            className="group rounded-2xl border border-zinc-200 bg-white p-6 transition hover:border-zinc-400 hover:shadow-md dark:border-zinc-800 dark:bg-zinc-950 dark:hover:border-zinc-600"
          >
            <div className="mb-3 text-2xl">🚆</div>
            <h2 className="mb-1 text-lg font-semibold">電車乗り換え案内</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              出発駅と到着駅を入れて経路を検索（駅すぱあとAPI連携・準備中）
            </p>
          </Link>
        </div>
      </div>
    </div>
  );
}
