import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseConfig } from "./config";

export type Access = "allow" | "to_sign_in" | "to_app";

// /demo/start signs the visitor in; /demo/reset is for the cron job and checks its own secret.
const OPEN_PATHS = ["/sign-in", "/auth/", "/demo/"];

// API routes answer 401 themselves (Ausdin's routes), so they are never redirected here.
export function routeAccess(pathname: string, signedIn: boolean): Access {
  if (pathname.startsWith("/api/")) return "allow";
  const open = OPEN_PATHS.some((p) => pathname === p || pathname.startsWith(p.endsWith("/") ? p : `${p}/`));
  if (pathname === "/sign-in" && signedIn) return "to_app";
  if (open) return "allow";
  return signedIn ? "allow" : "to_sign_in";
}

// Runs on every page request: refreshes the Supabase session cookie and sends signed-out
// visitors to /sign-in. This follows the @supabase/ssr middleware pattern.
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const config = readSupabaseConfig();
  if (!config) return NextResponse.next({ request });

  // If /auth/callback isn't on Supabase's redirect allowlist, Supabase sends the code to the
  // Site URL instead ("/?code=..."). Pass it on to the callback so sign-in still finishes.
  const stray = request.nextUrl.pathname === "/" ? request.nextUrl.searchParams.get("code") : null;
  if (stray) {
    const callback = request.nextUrl.clone();
    callback.pathname = "/auth/callback";
    callback.search = "";
    callback.searchParams.set("code", stray);
    return NextResponse.redirect(callback);
  }

  let response = NextResponse.next({ request });
  // @supabase/ssr hands over no-store headers with refreshed cookies, so a CDN never caches them.
  let noStore: Record<string, string> = {};
  const supabase = createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (list, headers) => {
        for (const { name, value } of list) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of list) response.cookies.set(name, value, options);
        noStore = headers ?? {};
        for (const [key, value] of Object.entries(noStore)) response.headers.set(key, value);
      },
    },
  });

  let signedIn = false;
  try {
    const { data } = await supabase.auth.getUser();
    signedIn = Boolean(data.user);
  } catch {
    signedIn = false;
  }

  const access = routeAccess(request.nextUrl.pathname, signedIn);
  if (access === "allow") return response;

  const url = request.nextUrl.clone();
  url.search = "";
  if (access === "to_sign_in") {
    url.pathname = "/sign-in";
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  } else {
    url.pathname = "/";
  }
  const redirect = NextResponse.redirect(url);
  // Keep any refreshed session cookies on the redirect too, and never let it be cached.
  for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
  redirect.headers.set("Cache-Control", "private, no-cache, no-store, must-revalidate, max-age=0");
  for (const [key, value] of Object.entries(noStore)) redirect.headers.set(key, value);
  return redirect;
}
