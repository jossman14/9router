"use client";

import { useState } from "react";
import { modelName, modelTokens, packRates } from "@/lib/store/catalog";
import { amount, field, KIND, panel, rp, Segments, tok, unitName } from "./ui";

const FEW = 10;
// [start of the model id, brand]; the first match wins.
const BRANDS = [["claude", "Claude"], ["gpt-image", "GPT Image"], ["gpt-4o-image", "GPT Image"], ["gpt", "GPT"], ["gemini", "Gemini"], ["veo", "Google"], ["imagen", "Google"], ["nano-banana", "Google"], ["deepseek", "DeepSeek"], ["kimi", "Kimi"], ["glm", "GLM"], ["grok", "Grok"], ["qwen", "Qwen"], ["wan", "Wan"], ["happywan", "Wan"], ["z-image", "Z-Image"], ["minimax", "MiniMax"], ["hailuo", "MiniMax"], ["mimo", "MiMo"], ["muse", "Muse"], ["gemma", "Gemma"], ["nemotron", "Nemotron"], ["hy4", "Hunyuan"], ["mistral", "Mistral"], ["seed", "ByteDance"], ["bytedance", "ByteDance"], ["flux", "Flux"], ["ideogram", "Ideogram"], ["kling", "Kling"], ["pixverse", "PixVerse"], ["ltx", "LTX"], ["vidu", "Vidu"], ["magi", "Magi"], ["happyhorse", "HappyHorse"], ["elevenlabs", "ElevenLabs"], ["suno", "Suno"], ["ace-", "ACE"]];
export const brandOf = (p) => { const id = p.model.split("/").pop(); return BRANDS.find(([start]) => id.startsWith(start))?.[1] || "Lainnya"; };
/** Brands on sale and how many models each has, in the order above. */
export const brands = (prices) => [...new Set(BRANDS.map(([, name]) => name)), "Lainnya"].map((name) => [name, prices.filter((p) => brandOf(p) === name).length]).filter(([, n]) => n);
/** The dearest model of each maker, dearest first: the ones people ask about. */
export const flagships = (models) => [...models].sort((a, b) => modelTokens(a, 1e6) - modelTokens(b, 1e6) || b.model.localeCompare(a.model))
  .filter((m, i, all) => brandOf(m) !== "Lainnya" && all.findIndex((x) => brandOf(x) === brandOf(m)) === i);
/** Kinds that have at least one model on sale. */
export const kindsOf = (prices) => Object.keys(KIND).filter((k) => prices.some((p) => p.kind === k));

/** Speech and music are never sold in packages. */
export const packable = (p) => !p.balanceOnly && !p.isFree && p.kind !== "audio" && p.kind !== "music";

/** "×7,4": how many package tokens one token of a model uses. */
export const times = (n) => `×${n.toLocaleString("id-ID", { maximumFractionDigits: 2 })}`;

/** One cell for text input and output each; media has a single price with its unit and, for video, the length. */
function priceCells(p, freeDaily) {
  if (p.isFree) return [`Gratis, ${freeDaily} permintaan sehari`];
  if (p.kind === "text") return p.inputIdr + p.outputIdr === 0 ? ["Hanya lewat paket"] : [rp(p.inputIdr), rp(p.outputIdr)];
  if (!p.unitIdr) return ["Hanya lewat paket"];
  const notes = [];
  if (p.unitPer === "1k") notes.push("Dibulatkan ke atas per 1.000.");
  if ((p.kind === "video" || p.unitPer === "second") && p.maxSeconds > 0) {
    const example = Math.min(5, p.maxSeconds);
    if (p.unitPer === "second") notes.push(`Contoh ${example} detik: ${rp(p.unitIdr * example)}.`);
    notes.push(`Maks. ${p.maxSeconds} detik.`);
  }
  return [<>{rp(p.unitIdr)} per {unitName(p.kind, p.unitPer)}{notes.length > 0 && <span className="block text-xs text-text-muted">{notes.join(" ")}</span>}</>];
}

export default function Catalog({ prices, freeDaily, className, heading = true, startBrand = "" }) {
  const [q, setQ] = useState("");
  const [picked, setKind] = useState(() => prices.find((p) => startBrand && brandOf(p) === startBrand)?.kind || "text");
  const [brandPick, setBrand] = useState(startBrand);
  const [all, setAll] = useState(!heading);
  const match = prices.filter((p) => `${p.model} ${modelName(p)} ${brandOf(p)} ${KIND[p.kind]}`.toLowerCase().includes(q.trim().toLowerCase()));
  const kinds = kindsOf(prices);
  // A search that only finds another kind moves there instead of showing nothing.
  const kind = [picked, ...kinds].find((k) => match.some((p) => p.kind === k)) || (kinds.includes(picked) ? picked : kinds[0]);
  const list = brands(prices.filter((p) => p.kind === kind));
  const brand = list.some(([name]) => name === brandPick) ? brandPick : "";
  const found = match.filter((p) => p.kind === kind && (!brand || brandOf(p) === brand));
  const shown = all || q || brand ? found : found.slice(0, FEW);
  const inPackage = prices.some((p) => p.balanceOnly) && prices.some(packable);
  const hasMin = shown.some((p) => p.minIdr > 0);
  const text = kind === "text" || !kind;
  return (
    <section id="model" className={className}>
      <div>
        {heading && <h2 className="reveal text-4xl leading-[1.02] sm:text-5xl lg:text-6xl">Model dan harga</h2>}
        <p className={`${heading ? "mt-4 " : ""}max-w-prose text-text-muted`}>{text ? "Harga per 1 juta token, dipotong dari saldo." : "Harga sesuai satuan yang tertulis, dipotong dari saldo saat permintaan dikirim."}{inPackage && " Model bertanda Paket juga bisa dibayar dengan paket."}{text && prices.some(packable) && " Angka × adalah jumlah token paket yang terpotong per 1 token."}</p>
      </div>
      {!prices.length ? <p className={`${panel} mt-6 p-6 text-text-muted`}>Daftar model sedang disiapkan.</p> : (
        <>
          {kinds.length > 1 && <div className="mt-5 flex"><Segments label="Jenis model" options={kinds.map((k) => [k, match.filter((p) => p.kind === k).length]).filter(([k, n]) => n || k === kind).map(([k, n]) => [k, `${KIND[k]} ${n}`])} value={kind} onChange={(k) => { setKind(k); setBrand(""); }} /></div>}
          {(prices.length > 8 || list.length > 2) && (
            <div className="mt-3 flex flex-col gap-3 sm:flex-row">
              {prices.length > 8 && <input aria-label="Cari model" type="search" placeholder="Cari model" className={`${field} sm:max-w-64`} value={q} onChange={(e) => setQ(e.target.value)} />}
              {list.length > 2 && <select aria-label="Saring menurut pembuat model" className={`${field} sm:max-w-64`} value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">Semua pembuat</option>{list.map(([name, n]) => <option key={name} value={name}>{name} ({n})</option>)}</select>}
            </div>
          )}
          <div className={`${panel} mt-4 overflow-x-auto`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-text-muted">
                <tr><th scope="col" className="px-4 py-3 font-medium sm:px-6">Model</th>{text
                  ? <><th scope="col" className="px-3 py-3 text-right font-medium">Input</th><th scope="col" className="px-4 py-3 text-right font-medium sm:px-6">Output</th></>
                  : <th scope="col" className="w-1/2 px-4 py-3 text-right font-medium sm:px-6">Harga</th>}</tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const cells = priceCells(p, freeDaily);
                  return (
                    <tr key={p.model} className="border-b border-border-subtle last:border-0 hover:bg-surface-2">
                      <th scope="row" className="px-4 py-3 font-normal sm:px-6">
                        <span className="font-semibold">{modelName(p)}</span>
                        {inPackage && packable(p) && <span className="ml-2 rounded-md bg-primary px-1.5 py-0.5 text-xs font-bold text-on-primary">Paket</span>}
                        <span className="block break-all font-mono text-xs text-text-muted">{p.model}</span>
                      </th>
                      {cells.map((c, i) => <td key={i} colSpan={text && cells.length === 1 ? 2 : 1} className="px-3 py-3 text-right tabular-nums last:pr-4 last:sm:pr-6">{c}{p.minIdr > 0 && i === 0 && <span aria-hidden="true">*</span>}{text && cells.length === 2 && packable(p) && <span className="block text-xs text-text-muted">{times(packRates(p)[i])}</span>}</td>)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!shown.length && <p className="px-6 py-6 text-text-muted">Tidak ada model yang cocok.</p>}
          </div>
          {hasMin && <p className="mt-3 text-sm text-text-muted">* Paling sedikit {rp(Math.max(...shown.map((p) => p.minIdr)))} per permintaan, karena penyedia model ini menagih minimum.</p>}
          {shown.length < found.length && <button type="button" onClick={() => setAll(true)} className="mt-4 h-11 rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Lihat semua {found.length} model</button>}
        </>
      )}
    </section>
  );
}

/** Models with the tokens each one comes to; `rows` are [model id, name, note, tokens]. */
export const TokenList = ({ rows }) => (
  <ul className="grid gap-x-10 text-sm sm:grid-cols-2">
    {rows.map(([id, name, note, tokens]) => (
      <li key={id} className="flex items-baseline justify-between gap-4 border-b border-border-subtle py-2.5">
        <span className="min-w-0"><span className="block font-semibold">{name}</span><span className="block text-xs tabular-nums text-text-muted">{note}</span></span>
        <span className="shrink-0 font-semibold tabular-nums">{tokens > 0 ? `±${tok(tokens)}` : "0"}</span>
      </li>
    ))}
  </ul>
);

/** What a text package comes to for each model it covers: the dearer the model, the fewer tokens. */
export function PackageTokens({ models, quota }) {
  const rows = models.map((p) => [p.model, modelName(p), packRates(p).map(times).join(" input, ") + " output", modelTokens(p, quota)]).sort((a, b) => b[3] - a[3]);
  return <TokenList rows={rows} />;
}

/** The models that get the fewest and the most tokens out of a package, as text. */
export function tokenRange(models, quota) {
  const got = models.map((p) => [modelTokens(p, quota), modelName(p)]).sort((a, b) => a[0] - b[0]);
  if (!got.length) return "";
  const [least, most] = [got[0], got.at(-1)].map(([n, name]) => `±${tok(n)} token ${name}`);
  return least === most ? least : `Dari ${least} sampai ${most}`;
}

/** One line about a package: how long it lasts and what it is for. */
export const packageTerms = (p, qty = 1) => `Aktif ${p.durationDays} hari sejak dibayar${p.weeklyQuota > 0 ? `, paling banyak ${amount(p.kind, p.weeklyQuota * qty)} per minggu` : ""}`;
