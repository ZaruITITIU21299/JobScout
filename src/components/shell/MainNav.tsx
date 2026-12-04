"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

type NavLink = { href: string; label: string; section: string };

const LINKS: NavLink[] = [
  { href: "/board", label: "Board", section: "/board" },
  { href: "/dashboard", label: "Statistics", section: "/dashboard" },
  { href: "/cvs", label: "CVs", section: "/cvs" },
  { href: "/profile", label: "Profile", section: "/profile" },
];

const ADMIN_LINK: NavLink = { href: "/admin/review", label: "Admin", section: "/admin" };

export function MainNav({ showAdmin = false }: { showAdmin?: boolean }) {
  const pathname = usePathname();
  const links = showAdmin ? [...LINKS, ADMIN_LINK] : LINKS;

  return (
    <nav aria-label="Main">
      <ul className="flex flex-wrap gap-2 md:flex-col">
        {links.map((link) => {
          const active = pathname === link.section || pathname.startsWith(`${link.section}/`);
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-10 items-center border-l-2 px-3 font-display text-lg font-semibold uppercase tracking-wider transition-colors ${
                  active ? "border-accent bg-surface-raised text-accent" : "border-transparent text-muted hover:text-text"
                }`}
              >
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
