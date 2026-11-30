import Link from "next/link";

const TABS = [
  { href: "/admin/review", label: "Review queue" },
  { href: "/admin/history", label: "History" },
  { href: "/admin/blacklist", label: "Blacklist" },
  { href: "/admin/ai-check", label: "AI diagnostics" },
] as const;

export function AdminTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Admin sections">
      <ul className="flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <li key={tab.href}>
            <Link
              href={tab.href}
              aria-current={tab.href === current ? "page" : undefined}
              className={`inline-flex min-h-9 items-center border px-3 text-sm uppercase tracking-wider ${
                tab.href === current ? "border-accent text-accent" : "border-border text-muted hover:text-text"
              }`}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
