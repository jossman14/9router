"use client";

import { useEffect, useState } from "react";
import { Card, Toggle, Button, Input, Badge } from "@/shared/components";

const EMPTY = { id: "", name: "", description: "", prompt: "" };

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

function Slider({ cfg, value, onCommit }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <label className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
      <span className="flex justify-between">
        <span>{cfg.label || cfg.key}</span>
        <span className="tabular-nums text-text-main">{v} / {cfg.max}</span>
      </span>
      <input
        type="range"
        min={cfg.min}
        max={cfg.max}
        value={v}
        onChange={(e) => setV(Number(e.target.value))}
        onPointerUp={() => v !== value && onCommit(v)}
        onKeyUp={() => v !== value && onCommit(v)}
        className="w-full accent-[var(--color-primary)]"
      />
    </label>
  );
}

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
      {skill.enabled && skill.config_schema?.length > 0 && (
        <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
          {skill.config_schema.map((cfg) => (
            <Slider key={cfg.key} cfg={cfg} value={skill.config[cfg.key]} onCommit={(n) => onChange(skill.id, { config: { [cfg.key]: n } })} />
          ))}
        </div>
      )}
    </div>
  );
}

// Prompt skills: toggled rules injected into the system prompt of every request.
export default function PromptSkillsCard() {
  const [skills, setSkills] = useState(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);

  const load = () => api("GET").then((d) => setSkills(d.skills)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const update = async (id, patch) => {
    setError("");
    try {
      const { skill } = await api("PUT", { id, ...patch });
      setSkills((list) => list.map((s) => (s.id === id ? skill : s)));
    } catch (e) { setError(e.message); }
  };

  const remove = async (skill) => {
    if (!window.confirm(`Delete custom skill "${skill.name}"?`)) return;
    try { await api("DELETE", null, `?id=${encodeURIComponent(skill.id)}`); load(); } catch (e) { setError(e.message); }
  };

  const create = async () => {
    setSaving(true); setError("");
    try { await api("POST", draft); setDraft(null); load(); } catch (e) { setError(e.message); }
    setSaving(false);
  };

  return (
    <Card padding="md" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-main">Prompt skills</h2>
          <p className="mt-0.5 text-xs text-text-muted">
            Enabled skills are added to the system prompt of every request through this router. Sliders fill the skill&apos;s {"{placeholders}"}.
          </p>
        </div>
        {!draft && <Button size="sm" variant="secondary" icon="add" onClick={() => setDraft(EMPTY)}>New skill</Button>}
      </div>

      {error && <p className="text-xs text-danger" role="alert">{error}</p>}

      {draft && (
        <div className="flex min-w-0 flex-col gap-3 rounded-[14px] border border-border p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="ID" placeholder="my-rule" value={draft.id} onChange={(e) => setDraft({ ...draft, id: e.target.value })} />
            <Input label="Name" placeholder="My rule" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </div>
          <Input label="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          <label className="flex flex-col gap-1 text-xs font-medium text-text-main">
            Prompt
            <textarea
              rows={6}
              maxLength={8000}
              value={draft.prompt}
              onChange={(e) => setDraft({ ...draft, prompt: e.target.value })}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs font-normal text-text-main"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button>
            <Button size="sm" loading={saving} onClick={create}>Save skill</Button>
          </div>
        </div>
      )}

      {skills === null && !error && <p className="text-xs text-text-muted">Loading…</p>}
      <div className="flex min-w-0 flex-col gap-2">
        {skills?.map((s) => <SkillRow key={s.id} skill={s} onChange={update} onDelete={remove} />)}
      </div>
    </Card>
  );
}
