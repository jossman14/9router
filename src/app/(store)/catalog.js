"use client";

import { useState } from "react";
import { amount, field, KIND, panel, rp, Segments } from "./ui";

const FEW = 10;
const BRANDS = [["claude", "Claude"], ["gpt", "GPT"], ["gemini", "Gemini"], ["deepseek", "DeepSeek"], ["kimi", "Kimi"], ["glm", "GLM"], ["grok", "Grok"], ["qwen", "Qwen"], ["minimax", "MiniMax"], ["mimo", "MiMo"], ["muse", "Muse"], ["gemma", "Gemma"], ["nemotron", "Nemotron"], ["hy4", "Hunyuan"], ["mistral", "Mistral"]];
const brandOf = (p) => BRANDS.find(([start]) => p.model.startsWith(start))?.[1] || "Lainnya";
/** Brands on sale and how many models each has, in the order above. */
export const brands = (prices) => [...BRANDS.map(([, name]) => name), "Lainnya"].map((name) => [name, prices.filter((p) => brandOf(p) === name).length]).filter(([, n]) => n);

function priceCells(p, freeDaily) {
  if (p.isFree) return [`Gratis, ${freeDaily} permintaan sehari`];
  if (p.kind !== "text") return [p.unitIdr ? `${rp(p.unitIdr)} per ${p.kind === "image" ? "gambar" : `video, maks. ${p.maxSeconds} detik`}` : "Hanya lewat paket"];
  return p.inputIdr + p.outputIdr === 0 ? ["Hanya lewat paket"] : [rp(p.inputIdr), rp(p.outputIdr)];
}

export default function Catalog({ prices, freeDaily, className, heading = true }) {
  const [q, setQ] = useState("");
  const [brand, setBrand] = useState("");
  const [all, setAll] = useState(!heading);
  const found = prices.filter((p) => (!brand || brandOf(p) === brand) && `${p.model} ${p.label || ""} ${KIND[p.kind]}`.toLowerCase().includes(q.trim().toLowerCase()));
  const shown = all || q || brand ? found : found.slice(0, FEW);
  const inPackage = prices.some((p) => p.balanceOnly) && prices.some((p) => !p.balanceOnly && !p.isFree);
  const hasMin = shown.some((p) => p.minIdr > 0);
  const list = brands(prices);
  return (
    <section id="model" className={className}>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          {heading && <h2 className="text-3xl sm:text-4xl">Model dan harga</h2>}
          <p className={`${heading ? "mt-2 " : ""}max-w-prose text-text-muted`}>Harga per 1 juta token, dipotong dari saldo.{inPackage && " Model bertanda Paket juga bisa dibayar dengan token paket."}</p>
        </div>
        {prices.length > 8 && <input aria-label="Cari model" type="search" placeholder="Cari model" className={`${field} sm:max-w-64`} value={q} onChange={(e) => setQ(e.target.value)} />}
      </div>
      {!prices.length ? <p className={`${panel} mt-6 p-6 text-text-muted`}>Daftar model sedang disiapkan.</p> : (
        <>
          {list.length > 2 && <div className="mt-5"><Segments label="Saring menurut pembuat model" options={[["", "Semua"], ...list.map(([name, n]) => [name, `${name} ${n}`])]} value={brand} onChange={setBrand} /></div>}
          <div className={`${panel} mt-4 overflow-x-auto`}>
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border text-text-muted">
                <tr><th scope="col" className="px-4 py-3 font-medium sm:px-6">Model</th><th scope="col" className="px-3 py-3 text-right font-medium">Input</th><th scope="col" className="px-4 py-3 text-right font-medium sm:px-6">Output</th></tr>
              </thead>
              <tbody>
                {shown.map((p) => {
                  const cells = priceCells(p, freeDaily);
                  return (
                    <tr key={p.model} className="border-b border-border-subtle last:border-0 hover:bg-surface-2">
                      <th scope="row" className="px-4 py-3 font-normal sm:px-6">
                        <span className="font-semibold">{p.label || p.model}</span>
                        {inPackage && !p.balanceOnly && !p.isFree && <span className="ml-2 rounded-md bg-primary px-1.5 py-0.5 text-xs font-bold text-on-primary">Paket</span>}
                        <span className="block break-all font-mono text-xs text-text-muted">{p.model}</span>
                      </th>
                      {cells.map((c, i) => <td key={i} colSpan={cells.length === 1 ? 2 : 1} className="px-3 py-3 text-right tabular-nums last:pr-4 last:sm:pr-6">{c}{p.minIdr > 0 && i === 0 && <span aria-hidden="true">*</span>}</td>)}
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

/** One line about a package: how long it lasts and what it is for. */
export const packageTerms = (p, qty = 1) => `Aktif ${p.durationDays} hari sejak dibayar${p.weeklyQuota > 0 ? `, paling banyak ${amount(p.kind, p.weeklyQuota * qty)} per minggu` : ""}`;
