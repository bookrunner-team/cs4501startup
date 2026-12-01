import type { ReactNode } from "react";
import { StoreProvider } from "@/lib/store";

// The old board still runs on the old in-browser store. It stays because Katie's board import tests
// (two of them [manual]) and the e2e Excel import still use it; the one page at / doesn't.
export default function BoardLayout({ children }: { children: ReactNode }) {
  return <StoreProvider>{children}</StoreProvider>;
}
