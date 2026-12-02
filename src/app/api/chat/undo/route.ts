import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { getUser } from "@/lib/session";
import { undoChanges } from "@/lib/ledger";
import type { MessageMeta } from "@/lib/chat/engine";

export async function POST(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { messageId } = ((await req.json().catch(() => ({}))) ?? {}) as { messageId?: string };
  if (!messageId) return NextResponse.json({ error: "messageId required" }, { status: 400 });

  const msg = await prisma.chatMessage.findFirst({
    where: { id: messageId, thread: { userId: user.id } },
  });
  if (!msg) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (msg.undone) return NextResponse.json({ ok: true });

  const meta = msg.changes as MessageMeta | null;
  let skipped: string[] = [];
  try {
    ({ skipped } = await undoChanges(user.id, meta?.items ?? []));
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Couldn't fully undo — some of these entries were changed again later." },
      { status: 409 },
    );
  }
  await prisma.chatMessage.update({ where: { id: msg.id }, data: { undone: true } });
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true, skipped });
}
