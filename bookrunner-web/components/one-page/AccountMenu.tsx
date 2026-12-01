"use client";

import { DeleteMyDataButton } from "@/components/privacy/DeleteMyDataButton";

// Katie's Delete my data button, wired to the server action. After deleting, sign out the same way
// the Sign out button does (POST, so nothing else can trigger it) and land on the sign-in page.
export function DeleteMyData({ deleteMyData }: { deleteMyData: () => Promise<void> }) {
  return (
    <DeleteMyDataButton
      db={{ deleteMyData }}
      onSignOut={async () => {
        await fetch("/auth/sign-out", { method: "POST" });
        window.location.assign("/sign-in");
      }}
    />
  );
}
