import type { NextRequest } from "next/server";
import { updateSession } from "@/app/(auth)/_lib/session";

export function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // Skip Next's own files and static assets.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
