import { readFile } from "node:fs/promises";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider, useStore } from "@/lib/store";
import BoardPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/board" }));

afterEach(cleanup);

function upload(picker: HTMLElement, contents: BlobPart, filename: string) {
  const file = new File([contents], filename);
  // jsdom's File lacks the Blob methods used by the import component.
  file.arrayBuffer = () => new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(file);
  });
  file.text = async () => new TextDecoder().decode(await file.arrayBuffer());
  fireEvent.change(picker, { target: { files: [file] } });
}

it("imports one Ben Kim at Centerview and skips him on repeat import", async () => {
  const filename = "X01-duplicates.xlsx";
  const workbook = await readFile(`fixtures/excel/${filename}`);
  render(<StoreProvider><BoardPage /></StoreProvider>);

  const picker = screen.getByLabelText("Import contacts from Excel");
  const centerviewCards = () => screen.queryAllByRole("link", { name: /^Centerview (Ben|Benjamin) Kim$/ });
  expect(centerviewCards()).toHaveLength(0);

  for (let attempt = 0; attempt < 2; attempt++) {
    upload(picker, workbook, filename);
    const answer = await screen.findByRole("radio", { name: "Yes, same person" });
    fireEvent.click(answer);
    const confirm = screen.getByRole<HTMLButtonElement>("button", { name: "Confirm import" });
    if (attempt === 1) {
      expect(confirm.disabled).toBe(true);
      expect(centerviewCards()).toHaveLength(1);
      break;
    }
    fireEvent.click(confirm);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Confirm import" })).toBeNull();
      const cards = centerviewCards();
      expect(cards).toHaveLength(1);
      expect(within(cards[0]).getByText("Centerview")).toBeTruthy();
      expect(within(cards[0]).getByText("Ben Kim")).toBeTruthy();
    });
  }
});

it("[manual] reports zero new contacts in the repeat-import preview", async () => {
  const filename = "X01-duplicates.xlsx";
  const workbook = await readFile(`fixtures/excel/${filename}`);
  render(<StoreProvider><BoardPage /></StoreProvider>);

  const picker = screen.getByLabelText("Import contacts from Excel");
  upload(picker, workbook, filename);
  fireEvent.click(await screen.findByRole("radio", { name: "Yes, same person" }));
  expect(screen.getByText("1 person to add")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));
  await screen.findByRole("link", { name: "Centerview Ben Kim" });

  upload(picker, workbook, filename);
  await screen.findByText(/^(?:\d+ (?:person|people) to add|\d+ contacts to review)$/);
  const duplicate = screen.queryByRole("radio", { name: "Yes, same person" });
  if (duplicate) fireEvent.click(duplicate);
  expect(screen.getByText(/^\d+ (?:person|people) to add$/).textContent).toBe("0 people to add");
});

it("[manual] preserves the introducer and last-touch date on board import", async () => {
  const lastTouch = "2026-10-21";
  const csv = [
    "Name,Firm,Introducer,Last Touch",
    `Mira Finch,Evercore,Toby Wren,${lastTouch}`,
    "Toby Wren,Evercore,,",
  ].join("\n");

  function ImportedContact() {
    const { state } = useStore();
    const contact = state.contacts.find(({ name }) => name === "Mira Finch");
    const introducer = state.contacts.find(({ name }) => name === "Toby Wren");

    if (!contact || !introducer) return null;
    return (
      <div aria-label="Imported contact details">
        <span>{contact.referredBy === introducer.id ? introducer.name : "No matching introducer"}</span>
        <span>{contact.timeline.some(({ date }) => date === lastTouch) ? lastTouch : "No matching last-touch date"}</span>
      </div>
    );
  }

  render(<StoreProvider><BoardPage /><ImportedContact /></StoreProvider>);
  upload(screen.getByLabelText("Import contacts from Excel"), csv, "contact-history.csv");
  fireEvent.click(await screen.findByRole("button", { name: "Confirm import" }));

  const details = within(await screen.findByLabelText("Imported contact details"));
  expect.soft(details.getByText(/^(?:Toby Wren|No matching introducer)$/).textContent).toBe("Toby Wren");
  expect.soft(details.getByText(/^(?:\d{4}-\d{2}-\d{2}|No matching last-touch date)$/).textContent).toBe(lastTouch);
});
