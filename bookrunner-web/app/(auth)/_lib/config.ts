export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

// Both values are public (NEXT_PUBLIC_*): the anon key only works together with row-level security.
// They're read with literal names so Next can inline them into the browser bundle.
// Returns null when either is missing, so the app can say how to set it up instead of crashing.
export function readSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}
