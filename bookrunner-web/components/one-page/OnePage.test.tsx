import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { createMemoryDb } from "@/lib/fakes/memory-db";
import { renderOnePage } from "./testing";

// A browser at the given width, as far as matchMedia is concerned.
function screenWidth(px: number) {
  vi.stubGlobal(
    "matchMedia",
    vi.fn((query: string) => {
      const max = Number(/max-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      return { matches: px <= max, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn() };
    }),
  );
}

const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => vi.unstubAllGlobals());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("layout", () => {
  it("[ai] phone width stacks to one column and panel has Back", async () => {
    screenWidth(375);
    const { container } = await renderOnePage(createMemoryDb({ userId: "u1" }));

    expect(container.querySelector(".op-layout")!.getAttribute("data-layout")).toBe("phone");
    // One column, in this order: capture, Today, quick questions, Everyone.
    const capture = screen.getByRole("heading", { name: "Hi there. How did your last chat go?" });
    const today = screen.getByRole("heading", { name: "Today" });
    const questions = screen.getByRole("complementary", { name: "Quick questions" });
    const everyone = screen.getByRole("heading", { name: "Everyone" });
    expect(before(capture, today) && before(today, questions) && before(questions, everyone)).toBe(true);

    // The panel is full screen with Back instead of X.
    fireEvent.click(screen.getByRole("button", { name: "Open Ben Kim" }));
    const panel = await screen.findByRole("dialog", { name: "Ben Kim" });
    expect(panel.className).toContain("is-phone");
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("[ai] wide screens keep the side panel with its X", async () => {
    screenWidth(1280);
    const { container } = await renderOnePage(createMemoryDb({ userId: "u1" }));

    expect(container.querySelector(".op-layout")!.getAttribute("data-layout")).toBe("wide");
    fireEvent.click(screen.getByRole("button", { name: "Open Ben Kim" }));
    const panel = await screen.findByRole("dialog", { name: "Ben Kim" });
    expect(panel.className).not.toContain("is-phone");
    expect(screen.getByRole("button", { name: "Close" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("everyone", () => {
  it("[ai] Download everything as Excel exports this account's own data", async () => {
    const createObjectURL = vi.fn(() => "blob:bookrunner");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() }));
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const { actions } = await renderOnePage(createMemoryDb({ userId: "u1" }));

    const everyone = screen.getByRole("heading", { name: "Everyone" }).closest("section")!;
    fireEvent.click(within(everyone).getByRole("button", { name: "Download everything as Excel" }));

    // Building the workbook (exceljs) can take a moment when the whole suite runs at once.
    await waitFor(() => expect(click).toHaveBeenCalled(), { timeout: 5000 });
    expect(actions.loadExportData).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    click.mockRestore();
  });
});

describe("tips", () => {
  it("[ai] the sample tips come last on the page, after Everyone", async () => {
    await renderOnePage(createMemoryDb({ userId: "u1" }));
    const everyone = screen.getByRole("heading", { name: "Everyone" });
    const tips = screen.getByRole("region", { name: "Tips from other students" });
    expect(before(everyone, tips)).toBe(true);
    expect(within(tips).getAllByText("Sample tip")).toHaveLength(2);
  });
});
