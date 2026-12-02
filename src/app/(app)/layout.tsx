import Link from "next/link";
import { LogOut } from "lucide-react";
import { requireUser } from "@/lib/session";
import { logoutAction } from "@/app/login/actions";
import { ChatDrawer } from "@/components/chat/chat-drawer";
import { NavLinks } from "@/components/nav-links";
import { getChatModel } from "@/lib/chat/model";

export const dynamic = "force-dynamic";

const CONTAINER = "mx-auto w-full max-w-[1760px] px-4 sm:px-6 lg:px-8 2xl:px-12";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const chatReady = getChatModel() !== null;
  const name = user.name ?? user.username ?? user.email ?? "You";
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 bg-bg/80 backdrop-blur-md">
        <div className={`${CONTAINER} flex h-16 items-center gap-3 sm:gap-6 lg:h-20`}>
          <Link href="/" className="flex shrink-0 items-center gap-2.5" aria-label="Kharcha home">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ink text-base font-bold text-ink-fg">
              ₹
            </span>
            <span className="hidden text-lg font-bold tracking-tight md:inline">kharcha</span>
          </Link>

          <NavLinks />

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            <div className="hidden text-right leading-tight sm:block">
              <div className="max-w-44 truncate text-sm font-semibold">{name}</div>
              {user.username && <div className="text-xs text-muted">@{user.username}</div>}
            </div>
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-good-soft text-sm font-semibold text-good"
              aria-hidden="true"
            >
              {initials}
            </span>
            <form action={logoutAction}>
              <button className="icon-btn" type="submit" aria-label="Sign out" title="Sign out">
                <LogOut size={16} />
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className={`${CONTAINER} pb-28 pt-4 sm:pt-6`}>{children}</main>
      <ChatDrawer chatReady={chatReady} />
    </div>
  );
}
