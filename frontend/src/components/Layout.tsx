import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAppData } from "../context/AppData";
import { useAuth } from "../context/AuthContext";

export const TABS: [string, string, boolean][] = [
  // [path, label, pakai pemilih periode] — sama dengan TABS & VIEWS.*.period di app lama
  ["/", "Ringkasan", true],
  ["/stok", "Stok", false],
  ["/produksi", "Produksi", true],
  ["/penjualan", "Penjualan", true],
  ["/keuangan", "Kas & Pembelian", true],
  ["/laporan", "Laporan", true],
  ["/master", "Data Master", false],
  ["/riwayat", "Riwayat", false],
  ["/akun", "Akun", false],
];

/** Logo Yantos (maskot ayam). `light` = versi untuk latar gelap (layar PIN); stiker sudah berisi putih jadi tetap terbaca. */
export function Logo({ size = 38, light = false }: { size?: number; light?: boolean }) {
  return (
    <img
      src={light ? "/logo-putih.png" : "/logo-hitam.png"}
      alt="Logo Yantos Roastery"
      width={size}
      height={size}
      className="flex-none select-none object-contain"
      draggable={false}
    />
  );
}

export default function Layout() {
  const { month, setMonth, error, master, config } = useAppData();
  const { user, lock } = useAuth();
  const { pathname } = useLocation();
  const tab = TABS.find(([p]) => p === pathname) || TABS[0];
  const status = error ? ["off", "Server tidak terhubung"] : master ? ["on", "Tersambung ke server"] : ["", "Menghubungkan…"];

  return (
    <div className="mx-auto max-w-[1240px] px-4 pb-[72px] pt-3 sm:px-6">
      <div className="topbar">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="brand flex min-w-0 items-center gap-3">
            <Logo />
            <div>
              <h1>{config?.bizName || "Yantos Roastery"}</h1>
              <p>Gudang, produksi &amp; keuangan</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className={`status ${status[0]}`}><span className="dot" /><span>{status[1]}</span></div>
            {user && (
              <>
                <NavLink to="/akun" className="status" title={`${user.role === "admin" ? "Admin" : "Staf"} · kelola akun & PIN`}>{user.name}</NavLink>
                <button type="button" className="btn btn-sm btn-ghost" onClick={lock}>Kunci</button>
              </>
            )}
          </div>
        </header>
        <nav className="tabs" aria-label="Menu">
          {TABS.map(([path, label]) => (
            <NavLink key={path} to={path} end className={({ isActive }) => (isActive ? "active" : "")}>{label}</NavLink>
          ))}
        </nav>
      </div>
      <div className="toolbar">
        <h2>{tab[1]}</h2>
        {tab[2] && (
          <div className="flex items-center gap-2">
            <label htmlFor="month">Periode</label>
            <input id="month" type="month" className="input w-auto" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
          </div>
        )}
      </div>
      {error && <p className="notice mb-3.5">Tidak bisa terhubung ke server: {error}</p>}
      <Outlet />
    </div>
  );
}
