"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, Repeat } from "lucide-react";

const LINKS = [
  { href: "/", label: "Dashboard", short: "Home", Icon: LayoutGrid },
  { href: "/monthly", label: "Monthly items", short: "Monthly", Icon: Repeat },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card p-1" aria-label="Main">
      {LINKS.map(({ href, label, short, Icon }) => {
        const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-2 whitespace-nowrap rounded-full px-3 py-2 text-sm font-medium transition sm:px-4 ${
              active ? "bg-ink text-ink-fg" : "text-muted hover:bg-card-2 hover:text-fg"
            }`}
          >
            <Icon size={15} className="hidden sm:block" aria-hidden="true" />
            <span className="sm:hidden">{short}</span>
            <span className="hidden sm:inline">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
