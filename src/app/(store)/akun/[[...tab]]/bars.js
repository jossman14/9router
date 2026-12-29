import { cn } from "@/shared/utils/cn";
import { modelName } from "@/lib/store/catalog";
import { panel, tok } from "../../ui";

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
const COLORS = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)"];

/** Tokens per day, split into the three most used models and the rest. */
export function Bars({ days, className }) {
  const sum = {};
  for (const d of days) for (const [model, n] of Object.entries(d.models || {})) sum[model] = (sum[model] || 0) + n;
  const top = Object.keys(sum).filter((m) => sum[m] > 0).sort((a, b) => sum[b] - sum[a]).slice(0, COLORS.length);
  const split = (d) => {
    const parts = top.map((m, i) => [modelName({ model: m }), d.models?.[m] || 0, COLORS[i], m]);
    return [...parts, ["Lainnya", d.tokens - parts.reduce((n, p) => n + p[1], 0), "var(--chart-rest)", ""]].filter((p) => p[1] > 0);
  };
  const legend = split({ tokens: days.reduce((n, d) => n + d.tokens, 0), models: sum });
  const max = Math.max(1, ...days.map((d) => d.tokens));
  const every = Math.ceil(days.length / 7);
  return (
    <figure className={cn(panel, "p-5", className)}>
      <figcaption className="text-sm text-text-muted">Tertinggi {tok(Math.max(...days.map((d) => d.tokens)))} token sehari</figcaption>
      <ul className="mt-4 flex h-44 items-end gap-[max(2px,.6%)]">
        {days.map((d, i) => {
          const parts = split(d);
          const words = [`${short(d.key)}: ${tok(d.tokens)} token`, ...parts.map(([name, n]) => `${name} ${tok(n)}`)];
          return (
            <li key={d.key} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end">
              <span className="sr-only">{words.join(", ")}</span>
              <span aria-hidden="true" className={cn("sprout mx-auto flex w-full max-w-10 flex-col-reverse overflow-hidden rounded-t group-hover:opacity-80", !d.tokens && "bg-border", d.tokens > max / 8 && "gap-0.5")} style={{ animationDelay: `${Math.min(i * 30, 400)}ms`, height: d.tokens ? `${Math.max(2, (d.tokens / max) * 100)}%` : "2px" }}>
                {parts.map(([, n, color, id]) => <span key={id} style={{ background: color, flex: n }} />)}
              </span>
              <span aria-hidden="true" className="mt-2 h-4 overflow-visible whitespace-nowrap text-center text-xs tabular-nums text-text-muted">{(days.length - 1 - i) % every === 0 ? short(d.key) : ""}</span>
              {d.tokens > 0 && (
                <span aria-hidden="true" className={cn("pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-lg border border-border bg-surface px-3 py-2 text-xs shadow-lg group-hover:block", i < days.length / 2 ? "left-0" : "right-0")}>
                  <b className="mb-1 block">{words[0]}</b>
                  {parts.map(([name, n, color, id]) => <span key={id} className="flex items-center gap-2 tabular-nums"><i className="size-2 rounded-sm" style={{ background: color }} />{name}<span className="ml-auto pl-3">{tok(n)}</span></span>)}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {legend.length > 0 && <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted">{legend.map(([name, n, color, id]) => <li key={id} className="flex items-center gap-1.5"><i aria-hidden="true" className="size-2.5 rounded-sm" style={{ background: color }} />{name} <span className="tabular-nums">{tok(n)}</span></li>)}</ul>}
    </figure>
  );
}
