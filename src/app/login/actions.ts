"use server";

import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { prisma } from "@/lib/db";

export type FormState = { error?: string } | undefined;

const USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  if (!username || !password) return { error: "Enter your username and password." };
  try {
    await signIn("credentials", { username, password, redirectTo: "/" });
  } catch (err) {
    if (err instanceof AuthError) return { error: "Wrong username or password." };
    throw err; // redirect
  }
}

export async function registerAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const name = String(formData.get("name") ?? "").trim();
  const username = String(formData.get("username") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!name) return { error: "Enter your name." };
  if (!USERNAME_RE.test(username))
    return { error: "Username must be 3–30 characters: letters, numbers, _ or ." };
  if (password.length < 6) return { error: "Password must be at least 6 characters." };

  const exists = await prisma.user.findUnique({ where: { username } });
  if (exists) return { error: "That username is taken." };

  await prisma.user.create({
    data: { name, username, passwordHash: await bcrypt.hash(password, 10) },
  });

  try {
    await signIn("credentials", { username, password, redirectTo: "/" });
  } catch (err) {
    if (err instanceof AuthError) return { error: "Account created — please sign in." };
    throw err;
  }
}

export async function googleAction() {
  await signIn("google", { redirectTo: "/" });
}

export async function logoutAction() {
  await signOut({ redirectTo: "/login" });
}
