import { cn } from "@/shared/utils/cn";
import { tok } from "../../ui";

const DAY = 86_400_000;

/** Fills the days without usage, so gaps show as gaps. Days are Jakarta calendar days, as the server counts them. */
export function lastDays(days, count) {
  const byKey = new Map(days.map((d) => [d.key, d]));
  const today = Date.now() + 7 * 3600_000;
  return Array.from({ length: count }, (_, i) => {
    const key = new Date(today - (count - 1 - i) * DAY).toISOString().slice(0, 10);
    return byKey.get(key) || { key, tokens: 0 };
  });
}

const short = (key) => `${Number(key.slice(8))}/${Number(key.slice(5, 7))}`;

export function Bars({ days, className }) {
  const max = Math.max(1, ...days.map((d) => d.tokens));
  const every = Math.ceil(days.length / 7);
  return (
    <figure className={cn("rounded-2xl border border-border bg-surface p-5", className)}>
      <figcaption className="text-sm text-text-muted">Tertinggi {tok(Math.max(...days.map((d) => d.tokens)))} token sehari</figcaption>
      <ul className="mt-4 flex h-40 items-end gap-[max(2px,.6%)]">
        {days.map((d, i) => (
          <li key={d.key} title={`${short(d.key)}: ${tok(d.tokens)} token`} className="group flex h-full min-w-0 flex-1 flex-col justify-end">
            <span className="sr-only">{short(d.key)}: {tok(d.tokens)} token</span>
            <span aria-hidden="true" className={cn("sprout mx-auto w-full max-w-14 rounded-t-md", d.tokens ? "bg-[var(--meter)] group-hover:opacity-80" : "bg-border")} style={{ animationDelay: `${Math.min(i * 30, 400)}ms`, height: d.tokens ? `${Math.max(2, (d.tokens / max) * 100)}%` : "2px" }} />
            <span aria-hidden="true" className="mt-2 h-4 overflow-visible whitespace-nowrap text-center text-xs tabular-nums text-text-muted">{(days.length - 1 - i) % every === 0 ? short(d.key) : ""}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
