import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import type { PeerTip } from "@/lib/contracts";
import { PeerTips } from "./PeerTips";

afterEach(cleanup);

const tip = (over: Partial<PeerTip>): PeerTip => ({ id: "t1", topic: "Lazard RX", text: "Most students got in through an introduction, not a cold email.", contributors: 12, sample: false, ...over });

describe("tips", () => {
  it("[ai] shows each tip with its topic and how many students it comes from", () => {
    render(<PeerTips tips={[tip({}), tip({ id: "t2", topic: "Timing", text: "Bankers replied fastest Tuesday to Thursday mornings.", contributors: 9 })]} />);

    const card = screen.getByRole("region", { name: "Tips from other students" });
    const items = within(card).getAllByRole("listitem");
    expect(items.map((i) => within(i).getByTestId("tip-topic").textContent)).toEqual(["Lazard RX", "Timing"]);
    expect(within(items[0]).getByText("Most students got in through an introduction, not a cold email.")).toBeTruthy();
    expect(within(items[0]).getByText("From 12 students")).toBeTruthy();
    expect(within(card).queryByText(/sample/i)).toBeNull();
  });

  it("[ai] labels sample tips as samples", () => {
    render(<PeerTips tips={[tip({ sample: true })]} />);
    const card = screen.getByRole("region", { name: "Tips from other students" });
    expect(within(card).getByText("Sample tip")).toBeTruthy();
    expect(within(card).getByText(/These are made-up examples/)).toBeTruthy();
  });

  it("[ai] hides tips with fewer than 5 contributors, and the card when none are left", () => {
    const { rerender } = render(<PeerTips tips={[tip({}), tip({ id: "t2", topic: "Moelis TMT", contributors: 4 })]} />);
    expect(screen.queryByText("Moelis TMT")).toBeNull();
    expect(screen.getByText("Lazard RX")).toBeTruthy();

    rerender(<PeerTips tips={[tip({ contributors: 4 })]} />);
    expect(screen.queryByRole("region", { name: "Tips from other students" })).toBeNull();
  });
});
