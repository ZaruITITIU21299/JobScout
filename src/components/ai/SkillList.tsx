type Skill = { name: string; category: string; required?: boolean };

const CATEGORY_LABELS: Record<string, string> = {
  technical: "Technical",
  soft: "Soft skills",
  language: "Languages",
};

const CATEGORY_ORDER = ["technical", "soft", "language"];

/** Skills grouped by category. Required vs. nice-to-have is written out, not only styled. */
export function SkillList({ skills }: { skills: Skill[] }) {
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    items: skills.filter((s) => s.category === category),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="flex flex-col gap-4">
      {groups.map((group) => (
        <section key={group.category} aria-label={CATEGORY_LABELS[group.category]}>
          <h3 className="hud-label mb-2">{CATEGORY_LABELS[group.category]}</h3>
          <ul className="flex flex-wrap gap-2">
            {group.items.map((skill) => (
              <li
                key={skill.name}
                className={`border px-2 py-1 text-sm ${
                  skill.required === false ? "border-border text-muted" : "border-accent-dim text-text"
                }`}
              >
                {skill.name}
                {skill.required === false ? <span className="sr-only"> (nice to have)</span> : null}
                {skill.required === false ? (
                  <span aria-hidden="true" className="ml-1 font-mono text-xs">
                    +
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
