// Tombol export dengan pilihan sebelum diunduh: satu atau beberapa grup centang
// (mis. "Jenis": Green bean, Roasted, …). Tiap grup wajib minimal satu tercentang.
// Pilihan diingat selama halaman terbuka; grup yang opsinya berubah kembali ke bawaan.

import { useEffect, useRef, useState } from "react";
import ExportButton from "./ExportButton";

export interface ExportGroup {
  key: string;
  label: string;
  /** [nilai, label] */
  options: [string, string][];
  /** Bawaan saat pertama dibuka; kalau kosong semua opsi tercentang. */
  defaults?: string[];
}
export type ExportPick = Record<string, string[]>;

export default function ExportMenu({ label = "Unduh CSV", groups, note, disabled, onExport }: {
  label?: string;
  groups: ExportGroup[];
  /** Keterangan kecil di bawah pilihan, mis. filter halaman yang ikut terbawa. */
  note?: string;
  disabled?: boolean;
  onExport: (pick: ExportPick) => unknown;
}) {
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState<ExportPick>({});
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

  // Nilai tercentang per grup; buang nilai yang sudah tidak ada di opsi (mis. ganti sub-tab).
  const chosen = (g: ExportGroup) => {
    const all = g.options.map(([v]) => v);
    const cur = pick[g.key] ?? g.defaults ?? all;
    return cur.filter((v) => all.includes(v));
  };
  const set = (g: ExportGroup, vals: string[]) => setPick((p) => ({ ...p, [g.key]: g.options.map(([v]) => v).filter((v) => vals.includes(v)) }));
  const missing = groups.find((g) => g.options.length && !chosen(g).length);

  async function run() {
    await onExport(Object.fromEntries(groups.map((g) => [g.key, chosen(g)])));
    setOpen(false);
  }

  return (
    <div className="relative no-print" ref={box}>
      <button type="button" className="btn btn-ghost btn-sm" aria-expanded={open} disabled={disabled} onClick={() => setOpen((o) => !o)}>{label} ▾</button>
      {open && (
        <div className="panel absolute right-0 top-full z-40 mt-1.5 grid max-h-[70vh] w-72 gap-3 overflow-y-auto !p-3.5 text-left" style={{ background: "var(--surface-strong)" }} role="dialog" aria-label="Pilih data yang diunduh">
          <b className="text-sm">Pilih data yang diunduh</b>
          {groups.filter((g) => g.options.length).map((g) => {
            const c = chosen(g);
            const all = c.length === g.options.length;
            return (
              <fieldset key={g.key} className="grid gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <legend className="hint font-semibold">{g.label}</legend>
                  {g.options.length > 1 && (
                    <label className="check !text-xs"><input type="checkbox" checked={all} onChange={() => set(g, all ? [] : g.options.map(([v]) => v))} /> Semua</label>
                  )}
                </div>
                {g.options.map(([v, l]) => (
                  <label key={v} className="check"><input type="checkbox" checked={c.includes(v)} onChange={() => set(g, c.includes(v) ? c.filter((x) => x !== v) : [...c, v])} /> {l}</label>
                ))}
              </fieldset>
            );
          })}
          {note && <p className="hint">{note}</p>}
          <ExportButton label={missing ? `Pilih minimal satu ${missing.label.toLowerCase()}` : "Unduh"} disabled={!!missing} run={run} />
        </div>
      )}
    </div>
  );
}
