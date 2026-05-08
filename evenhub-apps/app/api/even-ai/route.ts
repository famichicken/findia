import { NextResponse } from "next/server";

export const runtime = "nodejs";

type EvenAIRequest = { topic?: string };

function buildPrompt(topic: string): string {
  return [
    "あなたは雑談のプロです。日本語で、以下の会話ネタを深掘りしてください。",
    "目的: 利用者は『会話の最中で手も口も使えない』状況です。一目で吸収できる情報を提供してください。",
    "出力フォーマット:",
    "1. 概要（1〜2文で結論的に）",
    "2. 相手に振れる質問 3つ（短く）",
    "3. 自分の意見・体験談として使える文例 3つ（各1〜2文）",
    "4. 豆知識・最新トレンド 2つ（数字や固有名詞があれば軽く添える）",
    "5. 注意したい話の地雷 1つ",
    "全体で400〜600字程度。Markdown見出しは使わず、番号付きの短い箇条書きで。",
    "",
    `会話ネタ: 「${topic}」`,
  ].join("\n");
}

export async function POST(req: Request) {
  let body: EvenAIRequest;
  try {
    body = (await req.json()) as EvenAIRequest;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 },
    );
  }

  const topic = (body.topic ?? "").trim();
  if (!topic) {
    return NextResponse.json({ error: "topic is required" }, { status: 400 });
  }

  const endpoint = process.env.EVEN_AI_ENDPOINT;
  const apiKey = process.env.EVEN_AI_API_KEY;
  const model = process.env.EVEN_AI_MODEL ?? "default";

  const prompt = buildPrompt(topic);

  if (!endpoint || !apiKey) {
    const stub = [
      "（EvenAI 仮応答 / 環境変数 EVEN_AI_ENDPOINT・EVEN_AI_API_KEY を設定すると本番接続されます）",
      "",
      `テーマ: ${topic}`,
      "",
      "1. 概要: このネタは初対面でも安心して使える定番。共通体験を引き出しやすい。",
      "2. 質問例:",
      "   ・最近で一番印象に残ったエピソードは？",
      "   ・周りの人はどう感じてる？",
      "   ・もし選べるとしたら何派？",
      "3. 体験談文例:",
      "   ・自分も似たことがあって…",
      "   ・最近ニュースで見て驚いたんですが…",
      "   ・ちょうど話題になってますよね。",
      "4. 豆知識: 検索トレンドが直近で上昇／関連サービスが増えている等。",
      "5. 地雷: 個人の収入・政治信条・宗教に直結させない。",
    ].join("\n");

    return NextResponse.json({
      content: stub,
      stub: true,
      topic,
    });
  }

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        prompt,
        topic,
      }),
    });

    if (!upstream.ok) {
      const text = await upstream.text().catch(() => "");
      return NextResponse.json(
        { error: `EvenAI upstream ${upstream.status}: ${text.slice(0, 200)}` },
        { status: 502 },
      );
    }

    const data = (await upstream.json()) as {
      content?: string;
      output?: string;
      text?: string;
      message?: string;
    };

    const content =
      data.content ?? data.output ?? data.text ?? data.message ?? "";

    return NextResponse.json({ content, topic });
  } catch (err) {
    return NextResponse.json(
      {
        error: `EvenAI fetch failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      },
      { status: 500 },
    );
  }
}
