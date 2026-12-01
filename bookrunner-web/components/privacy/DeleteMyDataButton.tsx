"use client";

import { useId, useState } from "react";
import type { Db } from "@/lib/contracts";

type DeleteMyDataButtonProps = {
  db: Pick<Db, "deleteMyData">;
  onSignOut: () => void | Promise<void>;
};

export function DeleteMyDataButton({ db, onSignOut }: DeleteMyDataButtonProps) {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [pending, setPending] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const [error, setError] = useState("");
  const canDelete = confirmation === "DELETE" && !pending && !deleted;

  async function confirmDeletion() {
    if (!canDelete) return;

    setPending(true);
    setError("");
    try {
      await db.deleteMyData();
    } catch {
      setError("Could not delete your data. Try again.");
      setPending(false);
      return;
    }

    setDeleted(true);
    try {
      await onSignOut();
    } catch {
      setError("Your data was deleted, but sign-out failed. Please sign out again.");
    } finally {
      setPending(false);
    }
  }

  if (!open) {
    return <button className="btn" type="button" onClick={() => setOpen(true)}>Delete my data</button>;
  }

  return (
    <div>
      <p>This deletes every person, note and task you’ve saved. Type DELETE</p>
      <label htmlFor={inputId}>Type DELETE to confirm</label>
      <input
        className="input"
        id={inputId}
        value={confirmation}
        onChange={(event) => setConfirmation(event.target.value)}
        disabled={pending || deleted}
      />
      <button className="btn btn-primary" type="button" onClick={confirmDeletion} disabled={!canDelete}>
        Confirm deletion
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
