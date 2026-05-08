"use client";

import { useEffect, useState } from "react";

type Props = {
  topic: string | null;
  onClose: () => void;
};

type Status = "loading" | "ok" | "error";

export default function DeepDiveModal({ topic, onClose }: Props) {
  const [status, setStatus] = useState<Status>("loading");
  const [content, setContent] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (!topic) return;
    const controller = new AbortController();
    setStatus("loading");
    setContent("");
    setErrorMsg("");

    fetch("/api/even-ai", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic }),
      signal: controller.signal,
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data?.error || `HTTP ${res.status}`);
        }
        setContent(data.content ?? "");
        setStatus("ok");
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setStatus("error");
      });

    return () => controller.abort();
  }, [topic]);

  useEffect(() => {
    if (!topic) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [topic, onClose]);

  if (!topic) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-0 sm:items-center sm:p-6"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-t-2xl bg-white shadow-xl dark:bg-zinc-900 sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-zinc-200 p-5 dark:border-zinc-800">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              EvenAI 深掘り
            </p>
            <h2 className="mt-1 text-lg font-semibold leading-snug">
              {topic}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="rounded-full p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            ✕
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5">
          {status === "loading" && (
            <div className="flex items-center gap-3 text-zinc-600 dark:text-zinc-400">
              <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-zinc-400 border-t-transparent" />
              EvenAIに深掘りを依頼中…
            </div>
          )}
          {status === "ok" && (
            <div className="prose prose-zinc max-w-none whitespace-pre-wrap text-sm leading-relaxed dark:prose-invert">
              {content || "（応答が空でした）"}
            </div>
          )}
          {status === "error" && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
              <p className="font-medium">深掘り取得に失敗しました</p>
              <p className="mt-1 text-xs opacity-80">{errorMsg}</p>
              <p className="mt-3 text-xs opacity-80">
                EvenAIのエンドポイント・APIキーが未設定の可能性があります（環境変数 EVEN_AI_ENDPOINT / EVEN_AI_API_KEY）。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
