import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getUser } from "@/lib/session";
import { runChat } from "@/lib/chat/engine";
import { getChatModel } from "@/lib/chat/model";
import { LedgerError } from "@/lib/ledger";

// 60s is the most every Vercel plan allows; Groq normally replies in 1–6s.
export const maxDuration = 60;

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { text?: unknown; threadId?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  const threadId = typeof body?.threadId === "string" ? body.threadId : null;
  if (!text.trim()) return NextResponse.json({ error: "Type a message first." }, { status: 400 });

  const model = getChatModel();
  if (!model) {
    return NextResponse.json(
      { error: "The AI is not set up yet. Add GROQ_API_KEY to .env.local (or Vercel env vars) and restart." },
      { status: 503 },
    );
  }

  try {
    const result = await runChat({ userId: user.id, userName: user.name, threadId, text, model });
    revalidatePath("/", "layout");
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof LedgerError) return NextResponse.json({ error: err.message }, { status: 400 });
    console.error(err);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
