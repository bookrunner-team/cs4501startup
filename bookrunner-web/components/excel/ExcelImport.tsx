"use client";

import { useId, useRef, useState } from "react";
import type { ImportedPerson, ImportPreview } from "../../lib/contracts";
import { finishImport, parseCsv, parseWorkbook } from "../../lib/excel/import";

interface Props {
  countNewContacts?: (rows: ImportedPerson[]) => number;
  onImport: (rows: ImportedPerson[]) => void;
}

const columnLabels: Partial<Record<keyof ImportedPerson | "ignore", string>> = {
  name: "Name",
  firmText: "Firm",
  group: "Group",
};

export function ExcelImport({ countNewContacts, onImport }: Props) {
  const inputId = useId();
  const inFlight = useRef(false);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState("");

  async function load(file: File) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setPreview(null);
    setAnswers({});
    setError("");
    setSummary("");
    try {
      if (/\.csv$/i.test(file.name)) {
        setPreview(parseCsv(await file.text()));
      } else if (/\.xlsx$/i.test(file.name)) {
        setPreview(await parseWorkbook(await file.arrayBuffer(), []));
      } else {
        setError("Choose an .xlsx or .csv file.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not read the file.");
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const needsAnswer = preview?.questions.some(
    (question) => question.blocksSaving && !answers[question.id],
  );
  const readyRows = preview && !needsAnswer ? finishImport(preview, answers) : null;
  const readyCount = readyRows ? countNewContacts?.(readyRows) ?? readyRows.length : undefined;

  function confirm() {
    if (!readyRows || !readyCount || inFlight.current) return;
    setError("");
    try {
      onImport(readyRows);
      setSummary("Import complete.");
      setPreview(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not import contacts.");
    }
  }

  const inferredColumns = preview?.columns.filter(({ sure }) => !sure) ?? [];

  return (
    <section
      aria-label="Excel import"
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = busy ? "none" : "copy";
      }}
      onDrop={(event) => {
        const file = event.dataTransfer.files[0];
        if (!file) return;
        event.preventDefault();
        void load(file);
      }}
    >
      <div className="excel-file-picker">
        <input
          id={inputId}
          type="file"
          accept=".xlsx,.csv"
          disabled={busy}
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) void load(file);
          }}
        />
        <label className="btn btn-sm" htmlFor={inputId}>Import contacts from Excel</label>
      </div>
      {" "}<small className="muted">or drop an .xlsx or .csv file here</small>
      {busy && <p role="status">Reading file…</p>}
      {error && <p role="alert">{error}</p>}
      {summary && <p role="status">{summary}</p>}
      {preview && (
        <>
          <p aria-live="polite">
            {readyCount === undefined
              ? `${preview.rows.length} contacts to review`
              : `${readyCount} ${readyCount === 1 ? "person" : "people"} to add`}
          </p>
          {inferredColumns.length > 0 && (
            <ul aria-label="Inferred column mappings">
              {inferredColumns.map(({ sheetColumn, mapsTo }) => (
                <li key={sheetColumn}>{sheetColumn} → {columnLabels[mapsTo] ?? mapsTo} (inferred)</li>
              ))}
            </ul>
          )}
          <ul>
            {preview.rows.map(({ name, firmText, title, group, sourceRow }) => (
              <li key={sourceRow}>{[name, firmText, title, group].filter(Boolean).join(" · ")}</li>
            ))}
          </ul>
          {preview.skipped.length > 0 && (
            <ul aria-label="Skipped rows">
              {preview.skipped.map(({ row, reason }) => <li key={row}>Row {row}: {reason}</li>)}
            </ul>
          )}
          {preview.questions.map((question) => question.options.length === 0 ? (
            <p key={question.id}>{question.prompt}</p>
          ) : (
            <fieldset key={question.id} disabled={busy}>
              <legend>{question.prompt}</legend>
              {question.options.map(({ value, label }) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={`${inputId}-${question.id}`}
                    checked={answers[question.id] === value}
                    onChange={() => setAnswers((previous) => ({ ...previous, [question.id]: value }))}
                  />
                  {label}
                </label>
              ))}
            </fieldset>
          ))}
          <button type="button" disabled={busy || !readyCount} onClick={confirm}>
            Confirm import
          </button>
        </>
      )}
    </section>
  );
}
