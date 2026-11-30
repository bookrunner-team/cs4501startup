import { readFile } from "node:fs/promises";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StoreProvider } from "@/lib/store";
import BoardPage from "./page";

vi.mock("next/navigation", () => ({ usePathname: () => "/board" }));

afterEach(cleanup);

it("imports one Ben Kim at Centerview and skips him on repeat import", async () => {
  const filename = "X01-duplicates.xlsx";
  const workbook = await readFile(`fixtures/excel/${filename}`);
  render(<StoreProvider><BoardPage /></StoreProvider>);

  const picker = screen.getByLabelText("Import contacts from Excel");
  const centerviewCards = () => screen.queryAllByRole("link", { name: /^Centerview (Ben|Benjamin) Kim$/ });
  expect(centerviewCards()).toHaveLength(0);

  for (let attempt = 0; attempt < 2; attempt++) {
    const file = new File([workbook], filename);
    // jsdom's File lacks arrayBuffer(), so read the uploaded bytes with FileReader.
    file.arrayBuffer = () => new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
    fireEvent.change(picker, { target: { files: [file] } });
    const answer = await screen.findByRole("radio", { name: "Yes, same person" });
    fireEvent.click(answer);
    fireEvent.click(screen.getByRole("button", { name: "Confirm import" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Confirm import" })).toBeNull();
      const cards = centerviewCards();
      expect(cards).toHaveLength(1);
      expect(within(cards[0]).getByText("Centerview")).toBeTruthy();
      expect(within(cards[0]).getByText("Ben Kim")).toBeTruthy();
    });
  }
});
