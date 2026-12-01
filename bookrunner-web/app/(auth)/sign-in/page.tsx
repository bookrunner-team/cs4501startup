import { redirect } from "next/navigation";
import { readDemoConfig } from "@/lib/demo/reset";
import { readSupabaseConfig } from "../_lib/config";
import { safeNext } from "../_lib/safe-next";
import { getCurrentUser } from "../_lib/supabase-server";
import { SignInCard } from "./SignInCard";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function SignInPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const next = safeNext(one(params.next));
  if (await getCurrentUser()) redirect(next);

  return (
    <main className="op op-signin">
      <SignInCard configured={readSupabaseConfig() !== null} demoAvailable={readDemoConfig() !== null} next={next} error={one(params.error) ?? null} />
    </main>
  );
}
