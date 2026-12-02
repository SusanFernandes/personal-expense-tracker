import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getUser } from "@/lib/session";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Ctx) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const thread = await prisma.chatThread.findFirst({ where: { id, userId: user.id } });
  if (!thread) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const messages = await prisma.chatMessage.findMany({
    where: { threadId: id },
    orderBy: { createdAt: "asc" },
  });
  return NextResponse.json({
    thread: { id: thread.id, title: thread.title },
    messages: messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      meta: m.changes,
      undone: m.undone,
      createdAt: m.createdAt,
    })),
  });
}

export async function DELETE(_req: Request, { params }: Ctx) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  await prisma.chatThread.deleteMany({ where: { id, userId: user.id } });
  return NextResponse.json({ ok: true });
}
