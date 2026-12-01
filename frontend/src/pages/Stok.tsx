import { useEffect, useRef, useState, type FormEvent } from "react";
import { createLedgerEntry } from "../api/ledger";
import { fetchStockReport } from "../api/reports";
import { useToast } from "../components/Toast";
import { ItemSelect, Loading, Panel, Segmented, StockStatus } from "../components/ui";
import { useAppData } from "../context/AppData";
import { useLoad } from "../hooks/useLoad";
import type { StockKind, StockRow } from "../types";
import ExportButton from "../components/ExportButton";
import { dated, downloadCsv, type Cell } from "../utils/export";
import { nf, num, pct, rp, rps, today } from "../utils/format";
import { T_LABEL, T_UNIT } from "../utils/ledger";

type Filter = "all" | "have" | "low";
const KINDS: StockKind[] = ["green", "roasted", "blend", "pack"];
// Nilai per baris = stok × biaya, sama dengan tabel stok lama.
const valOf = (r: StockRow) => Math.max(0, r.qty * r.avg);

export default function Stok() {
  const { master } = useAppData();
  const [kind, setKind] = useState<StockKind>("green");
  const [filter, setFilter] = useState<Filter>("all");
  const [q, setQ] = useState("");
  const { data, error } = useLoad(() => fetchStockReport(kind), [kind]);
  const unit = T_UNIT[kind];

  // Seperti app lama: hanya item aktif yang ditampilkan.
  const pick = (list: StockRow[]) => list
    .filter((r) => r.active)
    .filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()))
    .filter((r) => filter === "all" || (filter === "have" && r.qty > 1e-6) || (filter === "low" && r.min > 0 && r.qty < r.min));
  const rows = pick(data?.rows || []);
  const total = rows.reduce((a, r) => a + valOf(r), 0);

  const sub = (k: StockKind, r: StockRow) => {
    if (k === "green") {
      const g = master?.greens.find((x) => x.id === r.id);
      const sup = (master?.suppliers || []).filter((s) => s.active && s.greenIds.includes(r.id)).map((s) => s.name).join(", ");
      return g ? [g.category, sup].filter(Boolean).join(" · ") : "";
    }
    if (k === "roasted" && r.yield) return `susut rata² ${pct(1 - r.yield)} dari ${nf(r.roastIn || 0)} kg roasting`;
    return "";
  };

  // Satu file berisi jenis stok yang dipilih (green, roasted, blend, kemasan). Pencarian & filter status ikut.
  // Angka mentah supaya bisa dihitung di Excel; satuan per baris karena kemasan dalam pcs.
  async function exportCsv(kinds: StockKind[]) {
    const reports = await Promise.all(kinds.map((k) => fetchStockReport(k)));
    const status = (r: StockRow) => (r.qty <= 1e-6 ? "Habis" : r.min && r.qty < r.min ? "Menipis" : "Aman");
    const out: Cell[][] = [["Jenis", "Nama", "Keterangan", "Stok", "Reorder", "Satuan", "Status", "Biaya/satuan (Rp)", "Nilai (Rp)"]];
    let grand = 0;
    kinds.forEach((k, i) => {
      const list = pick(reports[i].rows).sort((a, b) => a.name.localeCompare(b.name, "id"));
      list.forEach((r) => out.push([T_LABEL[k], r.name, sub(k, r), +r.qty.toFixed(k === "pack" ? 0 : 3), r.min || "", T_UNIT[k], status(r), Math.round(r.avg), Math.round(valOf(r))]));
      const t = list.reduce((a, r) => a + valOf(r), 0);
      grand += t;
      if (list.length) out.push(["", `Subtotal ${T_LABEL[k]}`, "", "", "", "", "", "", Math.round(t)]);
    });
    out.push(["", "Total nilai stok", "", "", "", "", "", "", Math.round(grand)]);
    downloadCsv(dated(kinds.length === KINDS.length ? "stok" : "stok-" + kinds.join("-")), out);
  }

  return (
    <div className="grid gap-3.5">
      <div className="subbar">
        <Segmented value={kind} onChange={setKind} items={[["green", "Green bean"], ["roasted", "Roasted"], ["blend", "Blend"], ["pack", "Kemasan"]]} />
        <div className="chips">
          <input type="search" className="input max-w-[260px]" placeholder="Cari nama…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Cari" />
          <Segmented value={filter} onChange={setFilter} items={[["all", "Semua"], ["have", "Ada stok"], ["low", "Perlu restock"]]} />
          <StockExport onExport={exportCsv} filterNote={[q && `nama "${q}"`, filter !== "all" && (filter === "have" ? "ada stok" : "perlu restock")].filter(Boolean).join(", ")} />
        </div>
      </div>
      <div className="work">
        <Panel title="Stok opname" hint="Samakan dengan hitungan fisik">
          <Opname kind={kind} key={kind} />
        </Panel>
        <Panel title={T_LABEL[kind] + (rows.length ? ` · ${rows.length} item` : "")} hint={rows.length ? "Nilai: " + rp(total) : ""}>
          {!data ? <Loading error={error} /> : !rows.length ? (
            <p className="empty">{q || filter !== "all" ? "Tidak ada item yang cocok dengan filter." : "Belum ada data. Tambahkan di Data Master."}</p>
          ) : (
            <div className="tw">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>{T_LABEL[kind]}</th><th className="num">Stok ({unit})</th><th className="num">Reorder</th>
                    <th className="num">{kind === "pack" ? "Harga/pcs" : "Biaya/kg"}</th><th className="num">Nilai</th><th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const s = sub(kind, r);
                    return (
                      <tr key={r.id}>
                        <td><b>{r.name}</b>{s && <span className="sub">{s}</span>}</td>
                        <td className="num">{nf(r.qty, kind === "pack" ? 0 : 2)}</td>
                        <td className="num">{r.min ? nf(r.min, 2) : "–"}</td>
                        <td className="num">{rp(r.avg)}</td>
                        <td className="num">{rp(valOf(r))}</td>
                        <td><StockStatus qty={r.qty} min={r.min} /></td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr><td colSpan={4}>Total nilai</td><td className="num">{rp(total)}</td><td /></tr>
                </tfoot>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

// Tombol export stok: membuka pilihan jenis (centang) sebelum diunduh. Semua jenis tercentang di awal.
function StockExport({ onExport, filterNote }: { onExport: (kinds: StockKind[]) => Promise<void>; filterNote: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<StockKind[]>(KINDS);
  const box = useRef<HTMLDivElement>(null);

  // Tutup saat klik di luar panel atau tekan Esc.
  useEffect(() => {
    if (!open) return;
    const click = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", click);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", click); document.removeEventListener("keydown", key); };
  }, [open]);

  const toggle = (k: StockKind) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : KINDS.filter((x) => x === k || p.includes(x))));
  const all = picked.length === KINDS.length;

  return (
    <div className="relative" ref={box}>
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Unduh stok (CSV) ▾</button>
      {open && (
        <div className="panel absolute right-0 top-full z-30 mt-1.5 grid w-64 gap-2 !p-3.5" style={{ background: "var(--surface-strong)" }} role="dialog" aria-label="Pilih data stok">
          <b className="text-sm">Pilih data yang diunduh</b>
          <label className="check"><input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : KINDS)} /> Semua</label>
          <div className="grid gap-1.5 border-t pt-2" style={{ borderColor: "var(--glass-border)" }}>
            {KINDS.map((k) => (
              <label key={k} className="check"><input type="checkbox" checked={picked.includes(k)} onChange={() => toggle(k)} /> {T_LABEL[k]}</label>
            ))}
          </div>
          {filterNote && <p className="hint">Filter ikut: {filterNote}</p>}
          <ExportButton label={picked.length ? `Unduh ${picked.length} jenis` : "Pilih minimal satu"} disabled={!picked.length} run={async () => { await onExport(picked); setOpen(false); }} />
        </div>
      )}
    </div>
  );
}

// Form stok opname: catat selisih stok fisik vs sistem sebagai entri "adjust".
function Opname({ kind }: { kind: StockKind }) {
  const { qty, cost, changed } = useAppData();
  const toast = useToast();
  const [item, setItem] = useState("");
  const [actual, setActual] = useState("");
  const [date, setDate] = useState(today());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const unit = T_UNIT[kind];
  const sys = item ? qty(kind, item) : 0;
  const d = num(actual) - sys;

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (!item) return toast("Pilih barang dulu.", true);
    if (Math.abs(d) < 1e-9) return toast("Stok fisik sama dengan sistem.");
    setBusy(true);
    try {
      await createLedgerEntry({ type: "adjust", date, target: kind, itemId: item, delta: Math.round(d * 1000) / 1000, note });
      toast("Stok disesuaikan.");
      setActual(""); setNote("");
      changed();
    } catch (e) {
      toast((e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <label className="field"><span>{T_LABEL[kind]}</span><ItemSelect kind={kind} show={kind} value={item} onChange={setItem} required /></label>
      <div className="row">
        <label className="field"><span>Stok fisik ({unit})</span><input className="input" type="number" step="any" min="0" value={actual} onChange={(e) => setActual(e.target.value)} required /></label>
        <label className="field"><span>Tanggal</span><input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
      </div>
      <div className="calc">
        {!item ? "Pilih barang untuk melihat stok di sistem." : (
          <>
            <div>Stok di sistem: <b>{nf(sys)} {unit}</b></div>
            {actual !== "" && <div className={d < 0 ? "bad" : ""}>Selisih: <b>{d > 0 ? "+" : ""}{nf(d)} {unit}</b> · nilai {rps(d * cost(kind, item))}</div>}
          </>
        )}
      </div>
      <label className="field"><span>Alasan</span><input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Hitung bulanan, rusak, tumpah…" /></label>
      <div><button className="btn" type="submit" disabled={busy}>Simpan penyesuaian</button></div>
    </form>
  );
}
