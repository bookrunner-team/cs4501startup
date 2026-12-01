import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PersonPanel } from "./PersonPanel";

afterEach(cleanup);

describe("panel", () => {
  it("[ai] Esc closes the panel", () => {
    const onClose = vi.fn();
    render(
      <PersonPanel title="Ben Kim" onClose={onClose}>
        <p>Panel body</p>
      </PersonPanel>,
    );

    const panel = screen.getByRole("dialog", { name: "Ben Kim" });
    expect(panel.textContent).toContain("Panel body");

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    // The X button closes it too.
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    // Other keys do nothing.
    fireEvent.keyDown(document, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
