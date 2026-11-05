// Small TF-IDF matcher (ported from thunderkex/9router-extended src/skills/tfidf.js).
// Pure functions, no I/O. Used by "smart" skills and the ECC auto router.

const STOP_WORDS = new Set(("a an the and or but if then else when at by for with about against between into through " +
  "during before after above below to from up down in out on off over under again further once here there all any " +
  "both each few more most other some such no nor not only own same so than too very can will just don should now " +
  "i me my myself we our ours ourselves you your yours he him his she her it its they them their what which who whom " +
  "this that these those am is are was were be been being have has had having do does did doing would could code " +
  "file please help want like make need").split(" "));

export function stemWord(w) {
  if (w.length <= 3) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (w.endsWith("ing") && w.length > 5) return w.slice(0, -3);
  if (w.endsWith("ed") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && !w.endsWith("ss") && w.length > 3) return w.slice(0, -1);
  if (w.endsWith("ment") && w.length > 6) return w.slice(0, -4);
  if (w.endsWith("tion") && w.length > 6) return w.slice(0, -4);
  return w;
}

export function tokenize(text) {
  if (!text || typeof text !== "string") return [];
  const tokens = [];
  for (const w of text.toLowerCase().replace(/[^\w\s-]/g, " ").split(/[\s_]+/)) {
    if (w.length <= 1 || STOP_WORDS.has(w)) continue;
    tokens.push(w);
    const st = stemWord(w);
    if (st !== w && st.length > 2) tokens.push(st);
  }
  return tokens;
}

function normalize(tf, idf) {
  const vec = {};
  let sumSq = 0;
  for (const [term, count] of Object.entries(tf)) {
    const w = count * idf(term);
    vec[term] = w;
    sumSq += w * w;
  }
  const norm = Math.sqrt(sumSq) || 1;
  for (const t of Object.keys(vec)) vec[t] /= norm;
  return vec;
}

const countTerms = (tokens) => tokens.reduce((tf, t) => ((tf[t] = (tf[t] || 0) + 1), tf), {});

/** docs: [{ id, name, description, keywords?, triggers? }] */
export function buildIndex(docs) {
  const df = {};
  const tokenLists = docs.map((d) => {
    const id = tokenize(d.id), name = tokenize(d.name);
    const kw = (d.keywords || []).flatMap(tokenize), trig = (d.triggers || []).flatMap(tokenize);
    // id/name/keywords weigh more than the description
    const all = [...id, ...id, ...id, ...name, ...name, ...name, ...kw, ...kw, ...trig, ...tokenize(d.description)];
    for (const t of new Set(all)) df[t] = (df[t] || 0) + 1;
    return all;
  });
  const n = docs.length;
  const idf = (t) => Math.log((1 + n) / (1 + (df[t] || 0))) + 1;
  return {
    n, df,
    docs: docs.map((d, i) => ({ id: d.id, triggers: (d.triggers || []).map((t) => String(t).toLowerCase()), vector: normalize(countTerms(tokenLists[i]), idf) })),
  };
}

/** Returns [{ id, score }] sorted by score, score in 0..1. */
export function scoreQuery(index, text) {
  const tokens = tokenize(text);
  if (!index?.docs?.length || tokens.length === 0) return [];
  const idf = (t) => Math.log((1 + index.n) / (1 + (index.df[t] || 0))) + 1;
  const q = normalize(countTerms(tokens), idf);
  const words = new Set(String(text).toLowerCase().split(/\s+/).filter((w) => w.length > 2));
  return index.docs.map((d) => {
    let dot = 0;
    for (const [t, w] of Object.entries(q)) if (d.vector[t]) dot += w * d.vector[t];
    let boost = 0; // trigger phrases: share of trigger words present in the query
    for (const trig of d.triggers) {
      const tw = trig.split(/\s+/).filter((w) => w.length > 2);
      if (tw.length) boost = Math.max(boost, (tw.filter((w) => words.has(w)).length / tw.length) * 0.4);
    }
    return { id: d.id, score: Math.round(Math.min(1, dot * 2 + boost) * 100) / 100 };
  }).sort((a, b) => b.score - a.score);
}

/** Last user message text from OpenAI / Claude / Gemini / Responses bodies. */
export function lastUserText(body) {
  const pick = (c) => typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : p?.text || "")).join("\n") : "";
  for (const list of [body?.messages, body?.input]) {
    if (!Array.isArray(list)) continue;
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i]?.role === "user") { const t = pick(list[i].content).trim(); if (t) return t; }
    }
  }
  if (Array.isArray(body?.contents)) {
    for (let i = body.contents.length - 1; i >= 0; i--) {
      const c = body.contents[i];
      if (c?.role === "user") { const t = (c.parts || []).map((p) => p?.text || "").join("\n").trim(); if (t) return t; }
    }
  }
  return typeof body?.input === "string" ? body.input : typeof body?.prompt === "string" ? body.prompt : "";
}

// Greetings and bare arithmetic never trigger a skill.
export const isTrivialQuery = (t) => !t || /^(hi|hello|hey|halo|\d+\s*[-+*/]\s*\d+)\W*$/i.test(t.trim());
