import "server-only";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/db";

/** Returns the signed-in user from the database, or null. */
export async function getUser() {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return null;
  return prisma.user.findUnique({ where: { id } });
}

/** For pages and actions that need a signed-in user. */
export async function requireUser() {
  const user = await getUser();
  if (!user) redirect("/login");
  return user;
}
