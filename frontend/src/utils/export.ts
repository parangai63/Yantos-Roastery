// Export CSV. Angka ditulis mentah (tanpa "Rp" dan titik ribuan) supaya bisa dihitung di Excel.

import type { CashLine, LedgerEntry, MasterData, StockKind } from "../types";
import { today } from "./format";
import { describe, namer, payStatus, T_UNIT } from "./ledger";

/** Isi satu sel CSV: kosong, teks, atau angka. */
export type Cell = string | number | null | undefined;

const cell = (v: Cell) => {
  const s = v == null ? "" : String(v);
  return /[",;\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** Unduh baris-baris sebagai file CSV. Diawali BOM supaya Excel membaca UTF-8. */
export function downloadCsv(filename: string, rows: Cell[][]) {
  const csv = "﻿" + rows.map((r) => r.map(cell).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Saring sesuai pilihan menu export: nilai yang dikenal ikut pilihan, nilai di luar daftar (data lama) selalu ikut. */
export const keep = (options: [string, string][], picked: string[] | undefined, v: unknown) =>
  !picked || !options.some(([o]) => o === String(v ?? "")) || picked.includes(String(v ?? ""));

/** Nama file dengan tanggal hari ini, untuk data "posisi saat ini" (bukan per periode). */
export const dated = (name: string) => `${name}-${today()}.csv`;

const round = (n: unknown, d = 0) => { const f = 10 ** d; return Math.round((Number(n) || 0) * f) / f; };
const ratio = (n: number) => (isFinite(n) ? round(n * 100, 1) : "");
const sum = <T,>(list: T[], f: (x: T) => number) => list.reduce((a, x) => a + (f(x) || 0), 0);

/* eslint-disable @typescript-eslint/no-explicit-any */

/** Buku kas. Saldo per baris tetap saldo berjalan buku lengkap, walau sebagian baris disaring. */
export function cashRows(lines: CashLine[]): Cell[][] {
  const rows: Cell[][] = [["Tanggal", "Keterangan", "Kategori", "Masuk (Rp)", "Keluar (Rp)", "Saldo (Rp)"]];
  lines.forEach((c) => rows.push([c.date, c.desc, c.cat, c.dir === "in" ? round(c.amt) : "", c.dir === "out" ? round(c.amt) : "", round(c.bal)]));
  rows.push(["Total", "", "", round(sum(lines, (c) => (c.dir === "in" ? c.amt : 0))), round(sum(lines, (c) => (c.dir === "out" ? c.amt : 0))), ""]);
  return rows;
}

/** Pilihan menu export buku kas: arah & kategori. */
export const cashGroups = (meta: { catsIn: string[]; catsOut: string[] } | null | undefined) => [
  { key: "dir", label: "Arah", options: [["in", "Masuk"], ["out", "Keluar"]] as [string, string][] },
  { key: "cat", label: "Kategori", options: [...(meta?.catsIn || []), ...(meta?.catsOut || [])].map((c) => [c, c] as [string, string]) },
];
export const pickCash = (lines: CashLine[], p: Record<string, string[]>, meta: Parameters<typeof cashGroups>[0]) => {
  const [dir, cat] = cashGroups(meta);
  return lines.filter((c) => keep(dir.options, p.dir, c.dir) && keep(cat.options, p.cat, c.cat));
};

/** Nota penjualan, satu baris per nota. */
export function saleRows(entries: LedgerEntry[]): Cell[][] {
  const rows: Cell[][] = [["Tanggal", "Pelanggan", "Kanal", "Metode bayar", "Item", "Berat (kg)", "Subtotal (Rp)", "Diskon (Rp)", "Ongkir (Rp)", "Total (Rp)", "Status", "Jatuh tempo", "Tanggal lunas", "Dicatat oleh", "Catatan"]];
  for (const e of entries as any[]) {
    const items = (e.items || []) as any[];
    rows.push([
      e.date, e.customer || "Pelanggan umum", e.channel, e.method,
      items.map((i) => `${i.qty}× ${i.name}`).join("; "),
      round(sum(items, (i) => (+i.grams || 0) * (+i.qty || 0)) / 1000, 3),
      round(e.subtotal ?? sum(items, (i) => i.qty * i.price)), round(e.discount), round(e.shipping), round(e.total),
      payStatus(e)?.label, e.due, e.paidDate, e.by, e.note,
    ]);
  }
  rows.push(["Total", "", "", "", "", round(sum(rows.slice(1), (r) => +(r[5] as number)), 3), "", "", "", round(sum(entries as any[], (e) => +e.total)), "", "", "", "", ""]);
  return rows;
}

/** Pembelian green bean / kemasan. */
export function purchaseRows(entries: LedgerEntry[], m: MasterData, kind: "green" | "pack"): Cell[][] {
  const n = namer(m);
  const unit = kind === "green" ? "kg" : "pcs";
  const rows: Cell[][] = [["Tanggal", kind === "green" ? "Green bean" : "Kemasan", "Supplier", `Jumlah (${unit})`, `Harga/${unit} (Rp)`, "Total (Rp)", "Status", "Tanggal bayar", "Dicatat oleh", "Catatan"]];
  for (const e of entries as any[]) {
    const q = kind === "green" ? +e.kg : +e.qty;
    rows.push([
      e.date, kind === "green" ? n.g(e.greenId) : n.p(e.packId), m.suppliers.find((s) => s.id === e.supplierId)?.name || e.supplier || "",
      round(q, 3), q ? round(+e.total / q) : "", round(e.total), payStatus(e)?.label, e.paidDate, e.by, e.note,
    ]);
  }
  rows.push(["Total", "", "", round(sum(entries as any[], (e) => (kind === "green" ? +e.kg : +e.qty)), 3), "", round(sum(entries as any[], (e) => +e.total)), "", "", "", ""]);
  return rows;
}

/** Log produksi: roasting, racik blend, stok keluar, stok opname. */
export function productionRows(entries: LedgerEntry[], m: MasterData): Cell[][] {
  const n = namer(m);
  const TYPE: Record<string, string> = { roast: "Roasting", blend: "Racik blend", usage: "Stok keluar", adjust: "Stok opname" };
  const rows: Cell[][] = [["Tanggal", "Jenis", "Item", "Bahan (kg)", "Hasil (kg)", "Susut (%)", "Keluar", "Selisih opname", "Satuan", "Kategori", "Keterangan", "Dicatat oleh"]];
  for (const e of entries as any[]) {
    const base = [e.date, TYPE[e.type] || e.type];
    if (e.type === "roast") {
      rows.push([...base, n.g(e.greenId), round(e.inKg, 3), round(e.outKg, 3), e.inKg ? ratio(1 - e.outKg / e.inKg) : "", "", "", "kg", "", [e.batch, e.note].filter(Boolean).join(" · "), e.by]);
    } else if (e.type === "blend") {
      const parts = (e.parts || []) as { greenId: string; kg: number }[];
      const kg = round(sum(parts, (p) => +p.kg), 3);
      rows.push([...base, n.b(e.blendId), kg, kg, "", "", "", "kg", "", [parts.map((p) => `${n.g(p.greenId)} ${round(p.kg, 3)} kg`).join(" + "), e.note].filter(Boolean).join(" · "), e.by]);
    } else if (e.type === "usage") {
      const pack = e.packId ? `${e.packQty}× ${n.p(e.packId)}` : "";
      rows.push([...base, n.label(e.target, e.itemId), "", "", "", round(e.kg, 3), "", "kg", e.category, [pack, e.note].filter(Boolean).join(" · "), e.by]);
    } else if (e.type === "adjust") {
      rows.push([...base, n.label(e.target, e.itemId), "", "", "", "", round(e.delta, 3), T_UNIT[e.target as StockKind] || "", "", e.note, e.by]);
    }
  }
  return rows;
}

/** Piutang pelanggan & hutang ke supplier yang belum lunas. */
export function billRows(recv: LedgerEntry[], pay: LedgerEntry[], m: MasterData): Cell[][] {
  const rows: Cell[][] = [["Jenis", "Tanggal", "Pihak", "Rincian", "Jatuh tempo", "Status", "Total (Rp)", "Dicatat oleh"]];
  for (const e of recv as any[]) rows.push(["Piutang", e.date, e.customer || "Pelanggan umum", describe(e, m).text, e.due, payStatus(e)?.label, round(e.total), e.by]);
  for (const e of pay as any[]) rows.push(["Hutang", e.date, m.suppliers.find((s) => s.id === e.supplierId)?.name || e.supplier || "Tanpa supplier", describe(e, m).text, "", payStatus(e)?.label, round(e.total), e.by]);
  rows.push(["Total piutang", "", "", "", "", "", round(sum(recv as any[], (e) => +e.total)), ""]);
  rows.push(["Total hutang", "", "", "", "", "", round(sum(pay as any[], (e) => +e.total)), ""]);
  return rows;
}

export { round as roundNum, ratio as pctNum };
