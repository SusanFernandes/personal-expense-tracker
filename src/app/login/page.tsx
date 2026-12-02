import { redirect } from "next/navigation";
import { googleEnabled } from "@/auth";
import { getUser } from "@/lib/session";
import { LoginForms } from "./login-forms";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const user = await getUser();
  if (user) redirect("/");

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-ink text-2xl font-bold text-ink-fg">
            ₹
          </div>
          <h1 className="text-3xl font-bold tracking-tight">kharcha</h1>
          <p className="mt-2 text-sm text-muted">Chat your expenses. See what you need.</p>
        </div>
        <LoginForms googleEnabled={googleEnabled} />
      </div>
    </main>
  );
}
