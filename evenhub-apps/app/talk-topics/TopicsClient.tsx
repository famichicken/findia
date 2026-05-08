"use client";

import { useMemo, useState } from "react";
import { TOPIC_CATEGORIES } from "./data";
import DeepDiveModal from "./DeepDiveModal";

export default function TopicsClient() {
  const [activeId, setActiveId] = useState<string>(TOPIC_CATEGORIES[0].id);
  const [query, setQuery] = useState("");
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);

  const active = useMemo(
    () => TOPIC_CATEGORIES.find((c) => c.id === activeId) ?? TOPIC_CATEGORIES[0],
    [activeId],
  );

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return active.topics;
    return active.topics.filter((t) => t.includes(q));
  }, [active, query]);

  return (
    <>
      <div className="sticky top-0 z-10 -mx-6 mb-4 border-b border-zinc-200 bg-white/80 px-6 py-3 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
        <input
          type="search"
          inputMode="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="ネタを絞り込む（例：天気、ラーメン）"
          className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
        />
      </div>

      <div className="mb-4 -mx-6 overflow-x-auto px-6">
        <div className="flex gap-2 pb-1">
          {TOPIC_CATEGORIES.map((c) => {
            const isActive = c.id === activeId;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setActiveId(c.id)}
                className={
                  "shrink-0 rounded-full border px-3 py-1.5 text-sm transition " +
                  (isActive
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-300 bg-white text-zinc-700 hover:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300")
                }
              >
                <span className="mr-1">{c.emoji}</span>
                {c.name}
              </button>
            );
          })}
        </div>
      </div>

      <p className="mb-3 text-sm text-zinc-500">
        {active.description}（{filtered.length}件）
      </p>

      <ul className="space-y-1.5">
        {filtered.map((topic) => (
          <li key={topic}>
            <button
              type="button"
              onClick={() => setSelectedTopic(topic)}
              className="flex w-full items-start gap-2 rounded-lg px-3 py-2 text-left text-[15px] leading-snug hover:bg-zinc-100 active:bg-zinc-200 dark:hover:bg-zinc-800 dark:active:bg-zinc-700"
            >
              <span aria-hidden className="mt-0.5 select-none text-zinc-400">
                ・
              </span>
              <span className="flex-1">{topic}</span>
              <span
                aria-hidden
                className="mt-0.5 shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
              >
                深掘り
              </span>
            </button>
          </li>
        ))}
        {filtered.length === 0 && (
          <li className="rounded-lg border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
            該当するネタが見つかりませんでした
          </li>
        )}
      </ul>

      <DeepDiveModal
        topic={selectedTopic}
        onClose={() => setSelectedTopic(null)}
      />
    </>
  );
}
