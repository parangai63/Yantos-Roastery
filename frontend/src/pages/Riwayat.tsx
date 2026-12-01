// Riwayat aktivitas: siapa mengubah apa (data master, transaksi, pengaturan, akun, reset data).
// Semua peran boleh melihat. Login/logout tidak dicatat. Data dicatat server di transaksi yang sama
// dengan perubahannya (backend/src/lib/activity.ts).

import { useEffect, useState } from "react";
import { fetchActivity, fetchActivityUsers } from "../api/activity";
import ExportMenu from "../components/ExportMenu";
import { Loading, Panel, Pill, type Tone } from "../components/ui";
import { useAuth } from "../context/AuthContext";
import { dated, downloadCsv, keep, type Cell } from "../utils/export";
import type { ActivityItem, ActivityUser } from "../types/activity";
import { dLabel, nf, today } from "../utils/format";

const PAGE = 50;

const ENTITY_FILTERS: [string, string][] = [
  ["", "Semua data"], ["master", "Data master"], ["ledger", "Transaksi"], ["config", "Pengaturan"], ["users", "Akun"], ["data", "Reset data"],
];

const ACTION: Record<string, [string, Tone | undefined]> = {
  create: ["Tambah", "ok"], update: ["Ubah", "bean"], delete: ["Hapus", "bad"], archive: ["Arsip", "warn"], restore: ["Aktifkan", "ok"],
  mark_paid: ["Lunas", "ok"], pin: ["PIN", "roast"], rename: ["Ganti nama", "bean"], reset: ["Reset data", "bad"],
};

const dayKey = (iso: string) => new Date(iso).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
const val = (v: unknown) => (v == null || v === "" ? "–" : typeof v === "number" ? nf(v, 3) : String(v));

interface Filters { userId: string; entity: string; from: string; to: string }

/** Tanggal lokal (YYYY-MM-DD) → rentang waktu ISO untuk API: dari 00.00 tanggal awal sampai sebelum 00.00 sehari setelah tanggal akhir. */
function range(from: string, to: string) {
  const at = (d: string, plusDay = 0) => { const x = new Date(`${d}T00:00:00`); x.setDate(x.getDate() + plusDay); return x.toISOString(); };
  return { since: from ? at(from) : undefined, until: to ? at(to, 1) : undefined };
}
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return ymd(d); };
const PRESETS: [string, () => [string, string]][] = [
  ["Hari ini", () => [today(), today()]],
  ["7 hari", () => [daysAgo(6), today()]],
  ["Bulan ini", () => [today().slice(0, 8) + "01", today()]],
  ["Semua", () => ["", ""]],
];

/** Unduh seluruh riwayat sesuai filter (semua halaman, bukan hanya yang sudah tampil). Khusus admin. */
async function exportAll({ userId, entity, from, to }: Filters, actions: string[]) {
  const all: ActivityItem[] = [];
  for (let before: string | undefined; ;) {
    const p = await fetchActivity({ userId, entity, ...range(from, to), limit: 100, before });
    all.push(...p.items);
    if (!p.hasMore || !p.items.length) break;
    before = p.items[p.items.length - 1].at;
  }
  const rows: Cell[][] = [["Tanggal", "Jam", "Akun", "Aksi", "Jenis data", "Ringkasan", "Perubahan"]];
  const opts = Object.entries(ACTION).map(([k, [l]]) => [k, l] as [string, string]);
  for (const it of all.filter((x) => keep(opts, actions, x.action))) {
    const d = new Date(it.at);
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const changes = it.changes ? Object.entries(it.changes).map(([f, [a, b]]) => `${f}: ${val(a)} → ${val(b)}`).join("; ") : "";
    rows.push([date, time(it.at), it.userName, (ACTION[it.action] || [it.action])[0], it.entity, it.summary, changes]);
  }
  downloadCsv(from || to ? `riwayat-aktivitas-${from || "awal"}_${to || today()}.csv` : dated("riwayat-aktivitas"), rows);
}

export default function Riwayat() {
  const isAdmin = useAuth().user?.role === "admin";
  const [userId, setUserId] = useState("");
  const [entity, setEntity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [users, setUsers] = useState<ActivityUser[]>([]);
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { fetchActivityUsers().then(setUsers).catch(() => undefined); }, []);

  useEffect(() => {
    let alive = true;
    setItems(null);
    setError(null);
    fetchActivity({ userId, entity, ...range(from, to), limit: PAGE })
      .then((p) => { if (alive) { setItems(p.items); setHasMore(p.hasMore); } })
      .catch((e: Error) => alive && setError(e.message));
    return () => { alive = false; };
  }, [userId, entity, from, to]);

  async function more() {
    if (!items?.length) return;
    setBusy(true);
    try {
      const p = await fetchActivity({ userId, entity, ...range(from, to), limit: PAGE, before: items[items.length - 1].at });
      setItems([...items, ...p.items]);
      setHasMore(p.hasMore);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  // Kelompokkan per hari, urutan tetap terbaru dulu.
  const groups: [string, ActivityItem[]][] = [];
  for (const it of items || []) {
    const k = dayKey(it.at);
    const last = groups[groups.length - 1];
    if (last && last[0] === k) last[1].push(it);
    else groups.push([k, [it]]);
  }

  const filters: Filters = { userId, entity, from, to };
  const setRange = ([a, b]: [string, string]) => { setFrom(a); setTo(b); };
  const rangeLabel = from || to ? `${from ? dLabel(from) : "awal"} – ${to ? dLabel(to) : "hari ini"}` : "semua tanggal";

  return (
    <div className="grid gap-3.5">
      <div className="subbar">
        <div className="chips">
          <label className="hint" htmlFor="riw-from">Dari</label>
          <input id="riw-from" type="date" className="input w-auto" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
          <label className="hint" htmlFor="riw-to">Sampai</label>
          <input id="riw-to" type="date" className="input w-auto" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
          {PRESETS.map(([l, f]) => {
            const [a, b] = f();
            return <button key={l} type="button" className={`btn btn-sm ${a === from && b === to ? "" : "btn-ghost"}`} onClick={() => setRange([a, b])}>{l}</button>;
          })}
        </div>
        {isAdmin && (
          <ExportMenu label="Unduh riwayat (CSV)" disabled={!items?.length} note={`Tanggal: ${rangeLabel}. Filter akun & jenis data ikut terbawa.`}
            groups={[{ key: "actions", label: "Aksi", options: Object.entries(ACTION).map(([k, [l]]) => [k, l]) }]}
            onExport={(p) => exportAll(filters, p.actions)} />
        )}
      </div>
    <Panel
      title="Riwayat aktivitas"
      hint={
        <div className="flex flex-wrap items-center gap-2">
          <select className="input w-auto" aria-label="Filter akun" value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">Semua akun</option>
            {users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.deleted ? " (dihapus)" : ""}</option>)}
          </select>
          <select className="input w-auto" aria-label="Filter jenis data" value={entity} onChange={(e) => setEntity(e.target.value)}>
            {ENTITY_FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      }
    >
      {!items ? (
        <Loading error={error} />
      ) : !items.length ? (
        <p className="empty">Belum ada aktivitas{userId || entity || from || to ? " untuk filter ini" : ""}.</p>
      ) : (
        <>
          {groups.map(([day, list]) => (
            <section key={day} className="mb-3">
              <h3 className="hint pb-1 font-semibold">{day}</h3>
              <div className="feed">
                {list.map((it) => {
                  const [label, tone] = ACTION[it.action] || [it.action, undefined];
                  return (
                    <div key={it.id} className="it">
                      <Pill tone={tone}>{label}</Pill>
                      <div className="txt">
                        {it.summary}
                        {it.changes && (
                          <ul className="meta mt-1 grid gap-0.5">
                            {Object.entries(it.changes).map(([field, [a, b]]) => (
                              <li key={field}><b>{field}:</b> {val(a)} → {val(b)}</li>
                            ))}
                          </ul>
                        )}
                        <div className="meta">{time(it.at)} · {it.userName}</div>
                      </div>
                      <span />
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          {error && <p className="notice">{error}</p>}
          {hasMore && (
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={more}>{busy ? "Memuat…" : "Muat lebih banyak"}</button>
          )}
        </>
      )}
    </Panel>
    </div>
  );
}
