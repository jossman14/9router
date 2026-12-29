"use client";

import { useState } from "react";
import { modelTokens, packRates } from "@/lib/store/catalog";
import { amount, field, KIND, panel, rp, Segments, tok, unitName } from "./ui";

const FEW = 10;
// [start of the model id, brand]; the first match wins.
const BRANDS = [["claude", "Claude"], ["gpt-image", "GPT Image"], ["gpt-4o-image", "GPT Image"], ["gpt", "GPT"], ["gemini", "Gemini"], ["veo", "Google"], ["imagen", "Google"], ["nano-banana", "Google"], ["deepseek", "DeepSeek"], ["kimi", "Kimi"], ["glm", "GLM"], ["grok", "Grok"], ["qwen", "Qwen"], ["wan", "Wan"], ["happywan", "Wan"], ["z-image", "Z-Image"], ["minimax", "MiniMax"], ["hailuo", "MiniMax"], ["mimo", "MiMo"], ["muse", "Muse"], ["gemma", "Gemma"], ["nemotron", "Nemotron"], ["hy4", "Hunyuan"], ["mistral", "Mistral"], ["seed", "ByteDance"], ["bytedance", "ByteDance"], ["flux", "Flux"], ["ideogram", "Ideogram"], ["kling", "Kling"], ["pixverse", "PixVerse"], ["ltx", "LTX"], ["vidu", "Vidu"], ["magi", "Magi"], ["happyhorse", "HappyHorse"], ["elevenlabs", "ElevenLabs"], ["suno", "Suno"], ["ace-", "ACE"]];
const brandOf = (p) => { const id = p.model.split("/").pop(); return BRANDS.find(([start]) => id.startsWith(start))?.[1] || "Lainnya"; };
/** Brands on sale and how many models each has, in the order above. */
export const brands = (prices) => [...new Set(BRANDS.map(([, name]) => name)), "Lainnya"].map((name) => [name, prices.filter((p) => brandOf(p) === name).length]).filter(([, n]) => n);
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

export default function Catalog({ prices, freeDaily, className, heading = true }) {
  const [q, setQ] = useState("");
  const [picked, setKind] = useState("text");
  const [brandPick, setBrand] = useState("");
  const [all, setAll] = useState(!heading);
  const match = prices.filter((p) => `${p.model} ${p.label || ""} ${brandOf(p)} ${KIND[p.kind]}`.toLowerCase().includes(q.trim().toLowerCase()));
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
        {heading && <h2 className="text-3xl sm:text-4xl">Model dan harga</h2>}
        <p className={`${heading ? "mt-2 " : ""}max-w-prose text-text-muted`}>{text ? "Harga per 1 juta token, dipotong dari saldo." : "Harga sesuai satuan yang tertulis, dipotong dari saldo saat permintaan dikirim."}{inPackage && " Model bertanda Paket juga bisa dibayar dengan paket."}{text && prices.some(packable) && " Angka × adalah jumlah token paket yang terpotong per 1 token."}</p>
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
                        <span className="font-semibold">{p.label || p.model}</span>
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

const ROWS = 8;
/** What a text package comes to for each model it covers: the dearer the model, the fewer tokens. */
export function PackageTokens({ models, quota }) {
  const [all, setAll] = useState(false);
  const rows = models.map((p) => ({ ...p, get: modelTokens(p, quota), rates: packRates(p) })).sort((a, b) => b.get - a.get);
  return (
    <div>
      <div className={`${panel} overflow-x-auto`}>
        <table className="w-full text-left text-sm">
          <thead className="border-b border-border text-text-muted">
            <tr><th scope="col" className="px-3 py-3 sm:px-4 font-medium">Model</th><th scope="col" className="px-2 py-3 text-right font-medium">Potongan input / output</th><th scope="col" className="px-3 py-3 sm:px-4 text-right font-medium">Kira-kira dapat</th></tr>
          </thead>
          <tbody>
            {(all ? rows : rows.slice(0, ROWS)).map((p) => (
              <tr key={p.model} className="border-b border-border-subtle last:border-0">
                <th scope="row" className="px-3 py-2.5 font-semibold sm:px-4">{p.label || p.model}</th>
                <td className="px-2 py-2.5 text-right tabular-nums text-text-muted">{times(p.rates[0])} / {times(p.rates[1])}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums sm:px-4">±{tok(p.get)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!all && rows.length > ROWS && <button type="button" onClick={() => setAll(true)} className="mt-3 h-11 rounded-lg border border-border px-5 text-sm font-semibold hover:bg-surface-2">Lihat semua {rows.length} model</button>}
    </div>
  );
}

/** The fewest and most tokens a package comes to, as text. */
export function tokenRange(models, quota) {
  const got = models.map((p) => modelTokens(p, quota));
  if (!got.length) return "";
  const [least, most] = [tok(Math.min(...got)), tok(Math.max(...got))];
  return least === most ? `±${most} token` : `±${least} sampai ${most} token, tergantung model`;
}

/** One line about a package: how long it lasts and what it is for. */
export const packageTerms = (p, qty = 1) => `Aktif ${p.durationDays} hari sejak dibayar${p.weeklyQuota > 0 ? `, paling banyak ${amount(p.kind, p.weeklyQuota * qty)} per minggu` : ""}`;
