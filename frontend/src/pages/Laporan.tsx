import { useState } from "react";
import { fetchBills, fetchCashbook, fetchHppReport, fetchMonthlyReport, fetchYearlyReport } from "../api/reports";
import EntryFeed from "../components/EntryFeed";
import ExportButton from "../components/ExportButton";
import ExportMenu, { type ExportGroup, type ExportPick } from "../components/ExportMenu";
import { Line, Loading, Panel, Segmented } from "../components/ui";
import { useAppData } from "../context/AppData";
import { useLoad } from "../hooks/useLoad";
import type { LedgerEntry, Supplier } from "../types";
import { billRows, cashGroups, cashRows, dated, downloadCsv, keep, pctNum, pickCash, roundNum, type Cell } from "../utils/export";
import { BULAN, dLabel, mLabel, nf, pct, rp, rps, short, today } from "../utils/format";

type Sub = "bulanan" | "tahunan" | "hpp" | "tagihan";

const SUB_LABEL: Record<Sub, string> = { bulanan: "Bulanan & bagi hasil", tahunan: "Rekap tahunan", hpp: "HPP & margin", tagihan: "Piutang & hutang" };

export default function Laporan() {
  const { month, master, meta, config } = useAppData();
  const [sub, setSub] = useState<Sub>("bulanan");
  const year = month.slice(0, 4);

  const groups = meta?.groups || [];
  const MONTHS = BULAN.map((b, i) => [String(i), b] as [string, string]);

  // Pilihan & isi file per sub-tab. Data diambil ulang saat diunduh supaya selalu sesuai data terbaru.
  const EXPORT: Record<Sub, { label: string; groups: ExportGroup[]; run: (p: ExportPick) => Promise<void> }> = {
    bulanan: {
      label: "Unduh laporan bulanan (CSV)",
      groups: [{ key: "parts", label: "Bagian", options: [["sum", "Arus kas & bagi hasil"], ["kas", "Buku kas"]] }, ...cashGroups(meta)],
      run: async (p) => {
        const out: Cell[][] = [];
        if (p.parts.includes("sum")) {
          const r = await fetchMonthlyReport(month);
          const cats = (l: { cat: string; amt: number }[]) => l.filter((x) => keep(cashGroups(meta)[1].options, p.cat, x.cat)).map((x) => ["  " + x.cat, roundNum(x.amt)]);
          out.push(
            [`Arus kas ${mLabel(month)}`, "Rp"], ["Kas awal bulan", roundNum(r.start)],
            ...(p.dir.includes("in") ? [["Pemasukan"], ...cats(r.ins), ["Total pemasukan", roundNum(r.cin)]] : []),
            ...(p.dir.includes("out") ? [["Pengeluaran"], ...cats(r.outs), ["Total pengeluaran", roundNum(r.cout)]] : []),
            ["Kas akhir bulan", roundNum(r.end)], [],
            ["Laba & pembagian", "Rp"], ["Laba (profit)", roundNum(r.laba)],
            ...r.distrib.shares.map((s) => [`${s.label} ${s.pct}%`, roundNum(s.amt)]),
            ["Saving", roundNum(r.distrib.saving)], ["Sisa setelah distribusi", roundNum(r.distrib.sisa)],
            ["Distribusi/dividen sudah ditransfer", roundNum(r.realized)], [],
          );
        }
        if (p.parts.includes("kas")) {
          const { lines } = await fetchCashbook(month);
          if (out.length) out.push([`Buku kas ${mLabel(month)}`]);
          out.push(...cashRows(pickCash(lines, p, meta)));
        }
        downloadCsv(p.parts.length === 1 && p.parts[0] === "kas" ? `buku-kas-${month}.csv` : `laporan-bulanan-${month}.csv`, out);
      },
    },
    tahunan: {
      label: "Unduh rekap tahunan (CSV)",
      groups: [
        { key: "cols", label: "Kolom", options: [["arus", "Pemasukan, pengeluaran & laba"], ["bagi", "Bagi hasil, saving & sisa"], ["kas", "Kas awal & akhir"]] },
        { key: "months", label: "Bulan", options: MONTHS },
      ],
      run: async (p) => {
        const r = await fetchYearlyReport(year);
        const has = (c: string) => p.cols.includes(c);
        const rows = r.rows.filter((_, i) => p.months.includes(String(i)));
        const tot = (f: (x: (typeof rows)[number]) => number) => roundNum(rows.reduce((a, x) => a + (f(x) || 0), 0));
        const out: Cell[][] = [[
          "Bulan",
          ...(has("arus") ? ["Pemasukan (Rp)", "Pengeluaran (Rp)", "Laba (Rp)"] : []),
          ...(has("bagi") ? [...r.shareLabels.map((l) => `${l} (Rp)`), "Saving (Rp)", "Sisa (Rp)"] : []),
          ...(has("kas") ? ["Kas awal (Rp)", "Kas akhir (Rp)"] : []),
        ]];
        rows.forEach((x) => out.push([
          mLabel(x.month),
          ...(has("arus") ? [roundNum(x.cin), roundNum(x.cout), roundNum(x.laba)] : []),
          ...(has("bagi") ? [...r.shareLabels.map((_, j) => roundNum(x.shares[j]?.amt)), roundNum(x.saving), roundNum(x.sisa)] : []),
          ...(has("kas") ? [roundNum(x.awal), roundNum(x.akhir)] : []),
        ]));
        out.push([
          "Total",
          ...(has("arus") ? [tot((x) => x.cin), tot((x) => x.cout), tot((x) => x.laba)] : []),
          ...(has("bagi") ? [...r.shareLabels.map((_, j) => tot((x) => x.shares[j]?.amt || 0)), tot((x) => x.saving), ""] : []),
          ...(has("kas") ? ["", roundNum(rows[rows.length - 1]?.akhir)] : []),
        ]);
        downloadCsv(`rekap-tahunan-${year}.csv`, out);
      },
    },
    hpp: {
      label: "Unduh HPP & margin (CSV)",
      groups: [
        { key: "parts", label: "Bagian", options: [["produk", "HPP & margin per produk"], ["nota", "Laba kotor nota"], ["usage", "Nilai stok keluar"]] },
        { key: "groups", label: "Grup produk", options: groups.map((g) => [g, g]) },
      ],
      run: async (p) => {
        if (!master) return;
        const r = await fetchHppReport(month);
        const out: Cell[][] = [];
        if (p.parts.includes("produk")) {
          const packName = (id: string) => master.packs.find((x) => x.id === id)?.name || "";
          const order = (g: string) => groups.indexOf(g) + 1 || 999;
          out.push(["Grup", "Produk", "Kemasan", "HPP (Rp)", "Harga jual (Rp)", "Margin (Rp)", "Margin (%)", `Terjual ${mLabel(month)}`, "Omzet (Rp)"]);
          r.products.filter((x) => keep(groups.map((g) => [g, g]), p.groups, x.group))
            .sort((a, b) => order(a.group) - order(b.group) || a.name.localeCompare(b.name, "id") || a.grams - b.grams)
            .forEach((x) => out.push([x.group, x.name, packName(x.packId), roundNum(x.cost), roundNum(x.price), roundNum(x.margin), x.price ? pctNum(x.margin / x.price) : "", x.soldQty, roundNum(x.rev)]));
          out.push([]);
        }
        if (p.parts.includes("nota")) out.push([`Laba kotor nota ${mLabel(month)}`, "Rp"], ["Penjualan", roundNum(r.sales)], ["Diskon", roundNum(r.disc)], ["HPP", roundNum(r.cogs)], ["Laba kotor", roundNum(r.gross)], []);
        if (p.parts.includes("usage")) out.push([`Nilai stok keluar ${mLabel(month)}`, "Berat (kg)", "Nilai (Rp)"], ...r.usage.map((u) => [u.cat, roundNum(u.kg, 3), roundNum(u.val)]), ["Total", roundNum(r.usage.reduce((a, u) => a + u.kg, 0), 3), roundNum(r.usage.reduce((a, u) => a + u.val, 0))]);
        downloadCsv(`hpp-margin-${month}.csv`, out);
      },
    },
    tagihan: {
      label: "Unduh piutang & hutang (CSV)",
      groups: [{ key: "kinds", label: "Jenis", options: [["recv", "Piutang pelanggan"], ["pay", "Hutang ke supplier"]] }],
      run: async (p) => {
        if (!master) return;
        const r = await fetchBills();
        const only = p.kinds.length === 1 ? (p.kinds[0] === "recv" ? "piutang" : "hutang") : "piutang-hutang";
        downloadCsv(dated(only), billRows(p.kinds.includes("recv") ? r.recv : [], p.kinds.includes("pay") ? r.pay : [], master));
      },
    },
  };
  const period = sub === "tahunan" ? year : sub === "tagihan" ? "per " + dLabel(today()) : mLabel(month);

  return (
    <div className="grid gap-3.5">
      <div className="subbar">
        <Segmented value={sub} onChange={setSub} items={Object.entries(SUB_LABEL) as [Sub, string][]} />
        <div className="chips">
          <ExportMenu key={sub} label={EXPORT[sub].label} groups={EXPORT[sub].groups} onExport={EXPORT[sub].run} disabled={!master || !meta}
            note={sub === "tahunan" ? `Tahun ${year}` : sub === "tagihan" ? "Semua yang belum lunas" : `Periode ${mLabel(month)}`} />
          <ExportButton run={() => window.print()} label="Cetak / PDF" />
        </div>
      </div>
      <div className="print-only">
        <h1 className="text-lg font-semibold">{config?.bizName || "Yantos Roastery"} · {SUB_LABEL[sub]}</h1>
        <p className="hint">Periode {period} · dicetak {dLabel(today())}</p>
      </div>
      {sub === "bulanan" && <Bulanan />}
      {sub === "tahunan" && <Tahunan />}
      {sub === "hpp" && <Hpp />}
      {sub === "tagihan" && <Tagihan />}
    </div>
  );
}

function Bulanan() {
  const { month } = useAppData();
  const { data: r, error } = useLoad(() => fetchMonthlyReport(month), [month]);
  if (!r) return <Loading error={error} />;
  const c = r.config;
  return (
    <div className="grid2b">
      <Panel title={`Arus kas ${mLabel(month)}`}>
        <Line label="Kas awal bulan" value={rps(r.start)} tone="tot" />
        <Line label="Pemasukan" value="" tone="sec" />
        {r.ins.length ? r.ins.map((x) => <Line key={x.cat} label={x.cat} value={rp(x.amt)} tone="in" />) : <Line label="Tidak ada" value={rp(0)} tone="in" />}
        <Line label="Total pemasukan" value={rp(r.cin)} tone="tot" />
        <Line label="Pengeluaran" value="" tone="sec" />
        {r.outs.length ? r.outs.map((x) => <Line key={x.cat} label={x.cat} value={rp(x.amt)} tone="in" />) : <Line label="Tidak ada" value={rp(0)} tone="in" />}
        <Line label="Total pengeluaran" value={rp(r.cout)} tone="tot" />
        <Line label="Kas akhir bulan" value={rps(r.end)} tone="big" />
      </Panel>
      <Panel title="Laba & pembagian" hint={r.basis === "op" ? "Laba tanpa modal & dividen" : "Laba = pemasukan − pengeluaran (seperti Excel)"}>
        <Line label="Laba (profit)" value={<span className={r.laba >= 0 ? "pos" : "neg"}>{rps(r.laba)}</span>} tone="big" />
        {r.distrib.shares.map((s) => <Line key={s.label} label={`${s.label} ${nf(s.pct, 2)}%`} value={rp(s.amt || 0)} tone="in" />)}
        <Line label={`Saving (min ${short(c.savingMin)} atau ${nf(c.savingPct)}% laba)`} value={rp(r.distrib.saving)} tone="in" />
        <Line label="Sisa setelah distribusi" value={<span className={r.distrib.sisa >= 0 ? "pos" : "neg"}>{rps(r.distrib.sisa)}</span>} tone="big" />
        <Line label="Distribusi/dividen sudah ditransfer bulan ini" value={rp(r.realized)} tone="in" />
        {r.laba <= 0 && <p className="hint mt-2">Laba bulan ini tidak positif, jadi pembagian 0. Saving minimum tetap dihitung, sama seperti rumus Excel.</p>}
      </Panel>
    </div>
  );
}

function Tahunan() {
  const { month } = useAppData();
  const year = month.slice(0, 4);
  const { data: r, error } = useLoad(() => fetchYearlyReport(year), [year]);
  if (!r) return <Loading error={error} />;
  const rows = r.rows;
  const sum = (f: (x: (typeof rows)[number]) => number) => rows.reduce((a, x) => a + f(x), 0);
  return (
    <Panel title={`Laporan bulanan ${year}`} hint="Sama dengan sheet Laporan Bulanan di Excel">
      <div className="tw">
        <table className="tbl">
          <thead>
            <tr>
              <th>Periode</th><th className="num">Pemasukan</th><th className="num">Pengeluaran</th><th className="num">Laba</th>
              {r.shareLabels.map((l) => <th key={l} className="num">{l}</th>)}
              <th className="num">Saving</th><th className="num">Sisa</th><th className="num">Kas awal</th><th className="num">Kas akhir</th>
            </tr>
          </thead>
          <tbody>
            {r.rows.map((x, i) => (
              <tr key={x.month} className={x.month === month ? "cur" : ""}>
                <td>{BULAN[i].slice(0, 3)} {year}</td>
                <td className="num">{rp(x.cin)}</td><td className="num">{rp(x.cout)}</td>
                <td className={`num ${x.laba < 0 ? "neg" : ""}`}>{rps(x.laba)}</td>
                {x.shares.map((s) => <td key={s.label} className="num">{rp(s.amt || 0)}</td>)}
                <td className="num">{rp(x.saving)}</td>
                <td className={`num ${x.sisa < 0 ? "neg" : ""}`}>{rps(x.sisa)}</td>
                <td className="num">{rps(x.awal)}</td><td className="num">{rps(x.akhir)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total {year}</td><td className="num">{rp(sum((x) => x.cin))}</td><td className="num">{rp(sum((x) => x.cout))}</td>
              <td className="num">{rps(sum((x) => x.laba))}</td>
              {r.shareLabels.map((l, j) => <td key={l} className="num">{rp(sum((x) => x.shares[j]?.amt || 0))}</td>)}
              <td className="num">{rp(sum((x) => x.saving))}</td><td /><td />
              <td className="num">{rps(r.rows[11].akhir)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function Hpp() {
  const { month, master, meta } = useAppData();
  const { data: r, error } = useLoad(() => fetchHppReport(month), [month]);
  if (!r || !master || !meta) return <Loading error={error} />;
  const net = r.sales - r.disc;
  const packName = (id: string) => master.packs.find((p) => p.id === id)?.name || "";
  return (
    <div className="grid gap-4">
      <div className="grid2b">
        <Panel title={`Laba kotor nota ${mLabel(month)}`}>
          <Line label="Penjualan (nota)" value={rp(r.sales)} />
          <Line label="Diskon" value={"−" + rp(r.disc)} tone="in" />
          <Line label="HPP (biaya stok terjual)" value={"−" + rp(r.cogs)} />
          <Line label={`Laba kotor${net ? " · " + pct(r.gross / net) : ""}`} value={<span className={r.gross >= 0 ? "pos" : "neg"}>{rps(r.gross)}</span>} tone="big" />
          <p className="hint mt-2">Hanya dari penjualan yang dicatat lewat menu Penjualan. Pemasukan lama dari Excel tidak punya rincian produk.</p>
        </Panel>
        <Panel title={`Nilai stok keluar ${mLabel(month)}`}>
          {r.usage.length ? (
            <>
              {r.usage.map((u) => <Line key={u.cat} label={`${u.cat} · ${nf(u.kg)} kg`} value={rp(u.val)} />)}
              <Line label="Total" value={rp(r.usage.reduce((a, u) => a + u.val, 0))} tone="tot" />
            </>
          ) : <p className="empty">Belum ada stok keluar bulan ini.</p>}
        </Panel>
      </div>
      <Panel title="HPP & margin per produk" hint="HPP = biaya rata-rata stok saat ini, atau harga referensi kalau belum ada stok">
        <div className="tw">
          <table className="tbl">
            <thead><tr><th>Produk</th><th className="num">HPP</th><th className="num">Harga jual</th><th className="num">Margin</th><th className="num">%</th><th className="num">Terjual</th><th className="num">Omzet</th></tr></thead>
            <tbody>
              {meta.groups.flatMap((g) => {
                const ps = r.products.filter((p) => p.group === g).sort((a, b) => a.name.localeCompare(b.name, "id") || a.grams - b.grams);
                if (!ps.length) return [];
                return [
                  <tr key={g} className="grp"><td colSpan={7}>{g}</td></tr>,
                  ...ps.map((p) => (
                    <tr key={p.id}>
                      <td><b>{p.name}</b><div className="hint">{p.packId ? packName(p.packId) : "tanpa kemasan"}</div></td>
                      <td className="num">{rp(p.cost)}</td><td className="num">{rp(p.price)}</td>
                      <td className={`num ${p.margin < 0 ? "neg" : "pos"}`}>{rps(p.margin)}</td>
                      <td className="num">{p.price ? pct(p.margin / p.price) : "–"}</td>
                      <td className="num">{nf(p.soldQty, 0)}</td><td className="num">{rp(p.rev)}</td>
                    </tr>
                  )),
                ];
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

function Tagihan() {
  const { master } = useAppData();
  const { data: r, error } = useLoad(() => fetchBills(), []);
  if (!r) return <Loading error={error} />;
  const tot = (l: typeof r.recv) => rp(l.reduce((a, e) => a + (Number(e.total) || 0), 0));
  return (
    <div className="grid2b">
      <Panel title="Piutang pelanggan" hint={r.recv.length ? tot(r.recv) : ""}><EntryFeed entries={r.recv} empty="Tidak ada piutang." /></Panel>
      <Panel title="Hutang ke supplier" hint={r.pay.length ? tot(r.pay) : ""}>
        {!r.pay.length ? <p className="empty">Tidak ada hutang.</p> : (
          <div className="grid gap-4">
            {payBySupplier(r.pay, master?.suppliers || []).map((g) => (
              <div key={g.key} className="grid gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <b>{g.name}</b>
                  <span className="hint">{g.entries.length} transaksi · {tot(g.entries)}</span>
                </div>
                <EntryFeed entries={g.entries} empty="" />
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}

/** Hutang dikelompokkan per supplier, yang terbesar dulu. Nama dari master (terbaru), atau nama saat dicatat. */
function payBySupplier(pay: LedgerEntry[], suppliers: Supplier[]) {
  const groups = new Map<string, { key: string; name: string; total: number; entries: LedgerEntry[] }>();
  for (const e of pay) {
    const id = typeof e.supplierId === "string" ? e.supplierId : "";
    const key = id || "_none";
    const name = suppliers.find((s) => s.id === id)?.name || (typeof e.supplier === "string" && e.supplier) || "Tanpa supplier";
    const g = groups.get(key) || { key, name, total: 0, entries: [] };
    g.total += Number(e.total) || 0;
    g.entries.push(e);
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}
