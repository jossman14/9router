"use client";

import { useEffect, useState } from "react";
import { Card, Toggle, Button, Input, Badge, SegmentedControl } from "@/shared/components";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";

const EMPTY = { id: "", name: "", description: "", keywords: "", prompt: "" };

async function api(method, body, query = "") {
  const res = await fetch(`/api/skills${query}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

// Range input that saves on release, not on every tick.
function Slider({ label, value, min, max, step = 1, format = (v) => v, onCommit }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => v !== value && onCommit(v);
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
      <span className="flex justify-between gap-2">
        <span>{label}</span>
        <span className="tabular-nums text-text-main">{format(v)}</span>
      </span>
      <input
        type="range" min={min} max={max} step={step} value={v}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={commit} onKeyUp={commit} onBlur={commit}
        className="w-full accent-[var(--color-primary)]"
      />
    </label>
  );
}

const pct = (v) => `${Math.round(v * 100)}%`;

function SkillRow({ skill, onChange, onDelete }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border-subtle bg-surface p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-text-main">{skill.name}</span>
            <Badge size="sm" variant={skill.builtin ? "default" : "primary"}>{skill.builtin ? "built-in" : "custom"}</Badge>
          </div>
          {skill.description && <p className="mt-0.5 text-xs text-text-muted">{skill.description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {!skill.builtin && (
            <button type="button" onClick={() => onDelete(skill)} className="rounded p-1 text-text-muted hover:text-danger" aria-label={`Delete ${skill.name}`}>
              <span className="material-symbols-outlined text-[18px]">delete</span>
            </button>
          )}
          <Toggle checked={skill.enabled} onChange={(enabled) => onChange(skill.id, { enabled })} />
        </div>
      </div>
      {skill.enabled && (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
            <span>Activation</span>
            <SegmentedControl
              size="sm"
              options={[{ value: "always", label: "Always" }, { value: "smart", label: "Smart (topic-aware)" }]}
              value={skill.mode}
              onChange={(mode) => onChange(skill.id, { mode })}
            />
          </div>
          {skill.mode === "smart" && (
            <Slider label="Match threshold" value={skill.threshold} min={0.05} max={1} step={0.05} format={pct} onCommit={(threshold) => onChange(skill.id, { threshold })} />
          )}
          {(skill.config_schema || []).map((cfg) => (
            <Slider key={cfg.key} label={cfg.label || cfg.key} value={skill.config[cfg.key]} min={cfg.min} max={cfg.max} format={(v) => `${v} / ${cfg.max}`} onCommit={(n) => onChange(skill.id, { config: { [cfg.key]: n } })} />
          ))}
        </div>
      )}
    </div>
  );
}

function NewSkillForm({ onSaved, onCancel, setError }) {
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });
  const save = async () => {
    setSaving(true); setError("");
    try { await api("POST", draft); onSaved(); } catch (e) { setError(e.message); }
    setSaving(false);
  };
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border p-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input label="ID" placeholder="my-rule" value={draft.id} onChange={set("id")} />
        <Input label="Name" placeholder="My rule" value={draft.name} onChange={set("name")} />
      </div>
      <Input label="Description" value={draft.description} onChange={set("description")} />
      <Input label="Keywords for Smart mode (comma-separated)" placeholder="sql, database, query" value={draft.keywords} onChange={set("keywords")} />
      <label className="flex flex-col gap-1 text-xs font-medium text-text-main">
        Prompt
        <textarea rows={6} maxLength={8000} value={draft.prompt} onChange={set("prompt")}
          className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs font-normal text-text-main" />
      </label>
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button size="sm" loading={saving} onClick={save}>Save skill</Button>
      </div>
    </div>
  );
}

function EccRouter({ ecc, onPatch }) {
  return (
    <Card padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-main">ECC auto skill router</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Matches each user message against {ecc.catalogSize} ECC skills (TF-IDF, local, no network) and injects the best match.
          </p>
        </div>
        <Toggle checked={ecc.enabled} onChange={(enabled) => onPatch({ ecc: { enabled } })} disabled={!ecc.catalogSize} />
      </div>
      {ecc.enabled && (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          <Slider label="Match threshold" value={ecc.threshold} min={0.05} max={1} step={0.05} format={pct} onCommit={(threshold) => onPatch({ ecc: { threshold } })} />
          <Slider label="Max skills per request" value={ecc.maxSkills} min={1} max={3} onCommit={(maxSkills) => onPatch({ ecc: { maxSkills } })} />
        </div>
      )}
    </Card>
  );
}

function HermesMemory({ hermes, apiKeys, onPatch }) {
  const [open, setOpen] = useState(false);
  const toggleKey = (id) => {
    const keyIds = hermes.keyIds.includes(id) ? hermes.keyIds.filter((k) => k !== id) : [...hermes.keyIds, id];
    onPatch({ hermes: { keyIds } });
  };
  return (
    <Card padding="md" className="flex min-w-0 flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-main">Hermes memory bridge</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Adds Hermes Agent&apos;s MEMORY.md and USER.md to the system prompt, only for the API keys you pick. Read-only: 9router never edits Hermes memory.
          </p>
          <p className="mt-1 break-all text-[11px] text-text-muted">
            {hermes.found ? `${hermes.dir} · ${hermes.counts.memory} memory, ${hermes.counts.user} user entries` : `No memory files found in ${hermes.dir}`}
          </p>
        </div>
        <Toggle checked={hermes.enabled} onChange={(enabled) => onPatch({ hermes: { enabled } })} disabled={!hermes.found} />
      </div>
      {hermes.enabled && (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-xs text-text-muted">Send memory to these API keys</span>
            <div className="flex flex-wrap gap-2">
              {apiKeys.map((k) => (
                <label key={k.id} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs text-text-main">
                  <input type="checkbox" checked={hermes.keyIds.includes(k.id)} onChange={() => toggleKey(k.id)} className="accent-[var(--color-primary)]" />
                  {k.name}
                </label>
              ))}
            </div>
            {hermes.keyIds.length === 0 && <p className="text-[11px] text-warning">No key selected, so nothing is injected yet.</p>}
          </div>
          <p className="text-[11px] text-text-muted">The memory text goes to whichever upstream provider serves the request, and the app holding that key can read it back.</p>
          <button type="button" onClick={() => setOpen(!open)} className="self-start text-xs text-primary hover:underline">
            {open ? "Hide entries" : "Show entries"}
          </button>
          {open && (
            <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
              {["memory", "user"].map((t) => (
                <div key={t} className="min-w-0">
                  <div className="mb-1 text-xs font-medium text-text-main">{t === "memory" ? "MEMORY.md" : "USER.md"}</div>
                  <ul className="max-h-64 space-y-1 overflow-auto rounded-lg bg-surface-2 p-2 text-[11px] text-text-main">
                    {hermes.entries[t].map((e, i) => <li key={i} className="whitespace-pre-wrap break-words">{e}</li>)}
                    {hermes.entries[t].length === 0 && <li className="text-text-muted">Empty</li>}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function CopyCmd({ cmd }) {
  const { copied, copy } = useCopyToClipboard(2000);
  return (
    <button type="button" onClick={() => copy(cmd)} title="Copy command"
      className="inline-flex min-w-0 items-center gap-1.5 rounded bg-surface-2 px-2 py-1 font-mono text-[11px] text-text-main hover:bg-surface-3">
      <span className="truncate">{cmd}</span>
      <span className="material-symbols-outlined shrink-0 text-[12px]">{copied ? "check" : "content_copy"}</span>
    </button>
  );
}

function CliTools({ tools }) {
  return (
    <Card padding="md" className="flex min-w-0 flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-text-main">Agent CLI tools</h2>
        <p className="mt-0.5 text-xs text-text-muted">Run these on the 9router host. The dashboard shows status only and never runs commands.</p>
      </div>
      {tools.map((t) => (
        <div key={t.id} className="flex min-w-0 flex-col gap-2 rounded-[14px] border border-border-subtle p-3">
          <div className="flex flex-wrap items-center gap-2">
            <a href={t.source} target="_blank" rel="noreferrer" className="text-sm font-medium text-text-main hover:text-primary">{t.name}</a>
            <Badge size="sm" variant={t.installed ? "success" : "default"}>{t.installed ? "installed" : "not installed"}</Badge>
            <span className="text-xs text-text-muted">{t.description}</span>
          </div>
          <div className="flex min-w-0 flex-wrap gap-2">
            {(t.installed ? ["update", "uninstall"] : ["install"]).map((a) => <CopyCmd key={a} cmd={t.commands[a]} />)}
          </div>
        </div>
      ))}
    </Card>
  );
}

// Skills page top section: prompt skills, ECC router, Hermes memory, CLI tools.
export default function PromptSkillsCard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);

  const load = () => api("GET").then(setData).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const update = async (id, patch) => {
    setError("");
    try {
      const { skill } = await api("PUT", { id, ...patch });
      setData((d) => ({ ...d, skills: d.skills.map((s) => (s.id === id ? skill : s)) }));
    } catch (e) { setError(e.message); }
  };
  const patch = async (body) => {
    setError("");
    try { const r = await api("PATCH", body); setData((d) => ({ ...d, ...r })); } catch (e) { setError(e.message); }
  };
  const remove = async (skill) => {
    if (!window.confirm(`Delete custom skill "${skill.name}"?`)) return;
    try { await api("DELETE", null, `?id=${encodeURIComponent(skill.id)}`); load(); } catch (e) { setError(e.message); }
  };

  if (!data) return error ? <p className="text-xs text-danger" role="alert">{error}</p> : null;

  return (
    <div className="flex min-w-0 flex-col gap-6">
      <Card padding="md" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-text-main">Prompt skills</h2>
            <p className="mt-0.5 text-xs text-text-muted">
              Enabled skills are added to the system prompt. Always: every request. Smart: only when the user&apos;s message matches the skill&apos;s topic.
            </p>
          </div>
          {!adding && <Button size="sm" variant="secondary" icon="add" onClick={() => setAdding(true)}>New skill</Button>}
        </div>
        {error && <p className="text-xs text-danger" role="alert">{error}</p>}
        {adding && <NewSkillForm setError={setError} onCancel={() => setAdding(false)} onSaved={() => { setAdding(false); load(); }} />}
        <div className="flex min-w-0 flex-col gap-2">
          {data.skills.map((s) => <SkillRow key={s.id} skill={s} onChange={update} onDelete={remove} />)}
        </div>
      </Card>
      <EccRouter ecc={data.ecc} onPatch={patch} />
      <HermesMemory hermes={data.hermes} apiKeys={data.apiKeys} onPatch={patch} />
      <CliTools tools={data.cliTools} />
    </div>
  );
}
