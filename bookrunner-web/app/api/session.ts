// Who is calling an API route. Shared by every AI and data route.
//
// TODO(sign-in): until Google sign-in and Supabase sessions exist, everyone is the demo
// visitor (and gets the demo usage cap). Replace with the Supabase session user.

export interface SessionUser {
  id: string;
  demo: boolean;
}

export async function getSessionUser(_request: Request): Promise<SessionUser | null> {
  return { id: "demo-visitor", demo: true };
}
