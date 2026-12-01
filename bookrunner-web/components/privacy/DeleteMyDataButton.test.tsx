import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeleteMyDataButton } from "./DeleteMyDataButton";

afterEach(cleanup);

it("[manual] delete button needs typed confirmation", async () => {
  const deleteMyData = vi.fn().mockResolvedValue(undefined);
  const signOut = vi.fn().mockResolvedValue(undefined);
  render(<DeleteMyDataButton db={{ deleteMyData }} onSignOut={signOut} />);

  fireEvent.click(screen.getByRole("button", { name: "Delete my data" }));
  const confirmation = screen.getByRole("textbox", { name: "Type DELETE to confirm" });
  const confirmDeletion = screen.getByRole<HTMLButtonElement>("button", { name: "Confirm deletion" });

  expect(confirmDeletion.disabled).toBe(true);
  fireEvent.change(confirmation, { target: { value: "delete" } });
  expect(confirmDeletion.disabled).toBe(true);
  expect(deleteMyData).not.toHaveBeenCalled();
  expect(signOut).not.toHaveBeenCalled();

  fireEvent.change(confirmation, { target: { value: "DELETE" } });
  expect(confirmDeletion.disabled).toBe(false);
  expect(deleteMyData).not.toHaveBeenCalled();

  fireEvent.click(confirmDeletion);
  await waitFor(() => {
    expect(deleteMyData).toHaveBeenCalledTimes(1);
    expect(signOut).toHaveBeenCalledTimes(1);
  });
});
