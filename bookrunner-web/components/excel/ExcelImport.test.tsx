import { readFile } from "node:fs/promises";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ExcelImport } from "./ExcelImport";

afterEach(cleanup);

async function workbookFile(name: string) {
  const file = new File([await readFile(`fixtures/excel/${name}`)], name);
  file.arrayBuffer = () => new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
  return file;
}

it("accepts a CSV from the file picker and confirms its contacts", async () => {
  const onImport = vi.fn();
  render(<ExcelImport onImport={onImport} />);
  const picker = screen.getByLabelText<HTMLInputElement>("Import contacts from Excel");
  const csv = "Name,Firm,Title\r\nAlex Rivera,Centerview,Analyst\r\n";
  const file = new File([csv], "contacts.csv", { type: "text/csv" });
  file.text = async () => csv;

  fireEvent.change(picker, { target: { files: [file] } });
  expect(await screen.findByText("1 person to add")).toBeTruthy();
  expect(picker.accept.split(",")).toEqual(expect.arrayContaining([".xlsx", ".csv"]));
  fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));
  expect(onImport).toHaveBeenCalledWith([expect.objectContaining({
    name: "Alex Rivera", firmText: "Centerview", title: "Analyst",
  })]);
});

it("reviews a dropped workbook and displays skipped row numbers and reasons", async () => {
  render(<ExcelImport onImport={vi.fn()} />);
  const file = await workbookFile("X03-blank-rows.xlsx");
  const target = screen.getByRole("region", { name: "Excel import" });
  const dataTransfer = { files: [file], types: ["Files"] };

  expect(fireEvent.dragOver(target, { dataTransfer })).toBe(false);
  fireEvent.drop(target, { dataTransfer });
  expect(await screen.findByText("2 people to add")).toBeTruthy();
  const skipped = screen.getByRole("list", { name: "Skipped rows" });
  expect(within(skipped).getByText("Row 3: Blank row")).toBeTruthy();
  expect(within(skipped).getByText("Row 7: Missing name")).toBeTruthy();
});

it("updates the people-to-add count when the duplicate review answer changes", async () => {
  render(<ExcelImport onImport={vi.fn()} />);
  const file = await workbookFile("X01-duplicates.xlsx");
  fireEvent.change(screen.getByLabelText("Import contacts from Excel"), { target: { files: [file] } });

  fireEvent.click(await screen.findByRole("radio", { name: "Yes, same person" }));
  expect(screen.getByText("1 person to add")).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "No, different people" }));
  expect(screen.getByText("2 people to add")).toBeTruthy();
});

it("shows the inferred mappings, original spellings, and cleanup choice for X06", async () => {
  render(<ExcelImport onImport={vi.fn()} />);
  const file = await workbookFile("X06-wrong-columns.xlsx");
  fireEvent.change(screen.getByLabelText("Import contacts from Excel"), { target: { files: [file] } });
  const mappings = await screen.findByRole("list", { name: "Inferred column mappings" });

  expect(within(mappings).getByText("Contact Name → Name (inferred)")).toBeTruthy();
  expect(within(mappings).getByText("Co. → Firm (inferred)")).toBeTruthy();
  expect(within(mappings).getByText("Team → Group (inferred)")).toBeTruthy();
  expect(screen.getByText(/Cannacord → Canaccord Genuity/)).toBeTruthy();
  expect(screen.getByText(/Evercor → Evercore/)).toBeTruthy();
  expect(screen.getByRole("radio", { name: "Move to Firm" })).toBeTruthy();
});

it("shows the unresolved introducer before X02 confirmation", async () => {
  const onImport = vi.fn();
  render(<ExcelImport onImport={onImport} />);
  const file = await workbookFile("X02-first-name-introducers.xlsx");
  fireEvent.change(screen.getByLabelText("Import contacts from Excel"), { target: { files: [file] } });

  expect(await screen.findByText(/Alex Rivera.*Dana.*unresolved/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));
  expect(onImport).toHaveBeenCalledWith(expect.arrayContaining([
    expect.objectContaining({ name: "Alex Rivera", introducedByName: null }),
  ]));
});
