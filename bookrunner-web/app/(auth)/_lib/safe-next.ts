const BASE = "http://same-site.invalid";

// Where to send someone after sign-in. Only same-site paths are allowed, so a crafted link can't
// bounce a fresh session to another site. String checks alone aren't enough: the URL parser drops
// tabs and newlines, so "/\t/evil.com" would become "//evil.com". So the value is parsed exactly the
// way the redirect will parse it, and only its path, query and hash are kept.
export function safeNext(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith("/") || /[\u0000-\u001F\u007F\\]/.test(raw)) return "/";
  let url: URL;
  try {
    url = new URL(raw, BASE);
  } catch {
    return "/";
  }
  if (url.origin !== BASE) return "/";
  const path = url.pathname + url.search + url.hash;
  if (path.startsWith("//") || url.pathname === "/sign-in" || url.pathname.startsWith("/auth/")) return "/";
  return path;
}
