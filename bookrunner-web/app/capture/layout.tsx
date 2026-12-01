import type { ReactNode } from "react";
import { StoreProvider } from "@/lib/store";

// The old capture screen still runs on the old in-browser store. It stays only because Katie's
// eval/benchmark/B25.capture.tsx imports it; the one page at / doesn't use the store or mock data.
export default function CaptureLayout({ children }: { children: ReactNode }) {
  return <StoreProvider>{children}</StoreProvider>;
}
