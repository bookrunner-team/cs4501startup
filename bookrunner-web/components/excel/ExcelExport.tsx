"use client";

import { useRef, useState } from "react";
import { createExportWorkbook, type ExcelExportData } from "../../lib/excel/export";

interface Props {
  loadData: () => Promise<ExcelExportData>;
}

export function ExcelExport({ loadData }: Props) {
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function download() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      const { people, tasks, links, firms, relatedPeople } = await loadData();
      const workbook = await createExportWorkbook(firms, relatedPeople)(people, tasks, links);
      const url = URL.createObjectURL(workbook);
      const link = document.createElement("a");
      link.href = url;
      link.download = "bookrunner.xlsx";
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        // Let the browser start the download before releasing the Blob URL.
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not download the Excel workbook.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" className="btn btn-sm" onClick={download} disabled={busy}>
        Download everything as Excel
      </button>
      {busy && <p role="status">Preparing Excel download…</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
