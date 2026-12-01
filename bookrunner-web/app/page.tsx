import { redirect } from "next/navigation";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import { CaptureBox } from "@/components/capture/CaptureBox";
import { PageHeader } from "@/components/one-page/PageHeader";
import { pinnedToday } from "@/lib/clock";
import { draftKeyFor } from "@/lib/ui/draft-storage";
import { getDbFor } from "./actions/db";
import { logQuickChat } from "./actions/quick-log";
import { saveReview, undoChange } from "./actions/review";

export const dynamic = "force-dynamic";

// The one scrolling page. So far: the capture box and its review step (features 1-3). Today, quick questions,
// Everyone and the person panel come next.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const db = getDbFor(user.id);
  const [people, tasks, introLinks, firms] = await Promise.all([db.listPeople(), db.listTasks(), db.listIntroLinks(), db.listFirms()]);

  return (
    <div className="op">
      <PageHeader name={user.name} email={user.email} avatarUrl={user.avatarUrl} />
      <main className="op-main">
        <CaptureBox
          people={people}
          tasks={tasks}
          introLinks={introLinks}
          firms={firms}
          draftKey={draftKeyFor(user.id)}
          saveQuickLog={logQuickChat}
          saveReview={saveReview}
          undoChange={undoChange}
          fixedToday={pinnedToday()}
        />
      </main>
    </div>
  );
}
