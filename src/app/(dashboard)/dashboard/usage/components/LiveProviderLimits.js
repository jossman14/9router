"use client";

import { useEffect, useState } from "react";
import Card from "@/shared/components/Card";

const POLL_MS = 2000;
// At or above this share of a limit, combos start spilling to the next model.
const NEAR_LIMIT = 0.8;

function Meter({ label, used, limit }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const tone = limit > 0 && used >= limit ? "bg-red-500" : pct >= NEAR_LIMIT * 100 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex justify-between text-xs text-text-muted">
        <span>{label}</span>
        <span className="tabular-nums text-text-main">{used}{limit > 0 ? ` / ${limit}` : " · no limit"}</span>
      </div>
      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10"
        role="progressbar"
        aria-label={label}
        aria-valuenow={used}
        aria-valuemin={0}
        aria-valuemax={limit || undefined}
      >
        {limit > 0 && <div className={`h-full ${tone} transition-[width] duration-500`} style={{ width: `${pct}%` }} />}
      </div>
    </div>
  );
}

function statusOf(p) {
  if (p.queued > 0) return { text: `${p.queued} queued`, cls: "text-red-600 dark:text-red-400" };
  const full = (p.concurrency > 0 && p.activeConcurrency >= p.concurrency) || (p.rpm > 0 && p.inWindow >= p.rpm);
  if (full) return { text: "At limit · spilling", cls: "text-red-600 dark:text-red-400" };
  const near = (p.concurrency > 0 && p.activeConcurrency >= p.concurrency * NEAR_LIMIT) || (p.rpm > 0 && p.inWindow >= p.rpm * NEAR_LIMIT);
  if (near) return { text: "Near limit", cls: "text-amber-600 dark:text-amber-400" };
  if (p.activeConcurrency > 0 || p.inWindow > 0) return { text: "Active", cls: "text-emerald-600 dark:text-emerald-400" };
  return { text: "Idle", cls: "text-text-muted" };
}

// Live concurrency / RPM per provider connection, from the limiter (/api/queue).
export default function LiveProviderLimits() {
  const [providers, setProviders] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch("/api/queue", { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const j = await res.json();
        if (alive) { setProviders(j.providers?.items || []); setError(""); }
      } catch (e) {
        if (alive) setError(e.message || "Failed to load live limits");
      }
    };
    load();
    const id = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, []);

  if (providers === null && !error) return null;
  // Only connections with a limit set, or with traffic right now.
  const shown = (providers || [])
    .filter((p) => p.isActive && (p.rpm > 0 || p.concurrency > 0 || p.activeConcurrency > 0 || p.inWindow > 0))
    .sort((a, b) => (b.activeConcurrency + b.inWindow) - (a.activeConcurrency + a.inWindow));

  return (
    <Card className="flex min-w-0 flex-col gap-3 p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold">Live provider limits</h3>
        <span className="text-xs text-text-muted">updates every {POLL_MS / 1000}s · RPM = last 60s</span>
      </div>
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      {!error && shown.length === 0 && (
        <p className="text-sm text-text-muted">No provider has a concurrency or RPM limit set, and none has traffic right now. Set limits under Providers → connection.</p>
      )}
      <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {shown.map((p) => {
          const s = statusOf(p);
          return (
            <div key={p.id} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-medium" title={p.provider}>{p.name}</span>
                <span className={`shrink-0 text-xs font-medium ${s.cls}`}>{s.text}</span>
              </div>
              <Meter label="Concurrent" used={p.activeConcurrency} limit={p.concurrency} />
              <Meter label="Requests / min" used={p.inWindow} limit={p.rpm} />
            </div>
          );
        })}
      </div>
    </Card>
  );
}
