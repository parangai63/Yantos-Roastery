import { useState } from "react";
import { useToast } from "./Toast";

/** Tombol unduh/cetak kecil. `run` boleh async (mis. ambil data dulu); error ditampilkan sebagai toast. */
export default function ExportButton({ run, label = "Unduh CSV", disabled }: { run: () => unknown; label?: string; disabled?: boolean }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function click() {
    setBusy(true);
    try {
      await run();
    } catch (e) {
      toast("Gagal mengunduh: " + (e as Error).message, true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" className="btn btn-ghost btn-sm no-print" onClick={click} disabled={busy || disabled}>
      {busy ? "Menyiapkan…" : label}
    </button>
  );
}
