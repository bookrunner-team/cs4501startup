import { redirect } from "next/navigation";
import { getCurrentUser } from "@/app/(auth)/_lib/supabase-server";
import { OnePage } from "@/components/one-page/OnePage";
import { PageHeader } from "@/components/one-page/PageHeader";
import { pinnedToday } from "@/lib/clock";
import { SAMPLE_PEER_TIPS } from "@/lib/peer/sample-tips";
import { draftKeyFor } from "@/lib/ui/draft-storage";
import { peopleMissingNotes } from "@/lib/ui/questions";
import { deleteMyData, importPeople, loadExportData } from "./actions/account";
import { getDbFor } from "./actions/db";
import { loadPerson, mergePeople, setPersonArchived, setPersonIntroducers, updatePersonField } from "./actions/people";
import { logQuickChat } from "./actions/quick-log";
import { saveReview, undoChange } from "./actions/review";
import { setTaskStatus } from "./actions/tasks";

export const dynamic = "force-dynamic";

// The one scrolling page: capture box and review step (features 1-3), Today (4), quick questions and
// the missing-notes nudge (5), Everyone (6) and the person panel (7), stacking to one column on a
// phone (8), then Excel export and sample peer tips. Every read and write goes through the signed-in
// user's Db.
export default async function Home() {
  const user = await getCurrentUser();
  if (!user) redirect("/sign-in");

  const db = getDbFor(user);
  const [people, tasks, introLinks, firms, tips] = await Promise.all([
    db.listPeople(),
    db.listTasks(),
    db.listIntroLinks(),
    db.listFirms(),
    db.getPeerTips().catch(() => []), // tips are extra; the page works without them
  ]);
  const missingNotes = await peopleMissingNotes(people.filter((person) => !person.archivedAt), (id) => db.getHistory(id));

  return (
    <div className="op">
      <PageHeader name={user.name} email={user.email} avatarUrl={user.avatarUrl} deleteMyData={deleteMyData} />
      <main className="op-main">
        <OnePage
          people={people}
          tasks={tasks}
          firms={firms}
          introLinks={introLinks}
          missingNotes={missingNotes}
          tips={[...tips.filter((tip) => !tip.sample), ...SAMPLE_PEER_TIPS]}
          draftKey={draftKeyFor(user.id)}
          fixedToday={pinnedToday()}
          actions={{
            setTaskStatus,
            setPersonArchived,
            updateField: updatePersonField,
            setIntroducers: setPersonIntroducers,
            mergePeople,
            undoChange,
            loadPerson,
            saveQuickLog: logQuickChat,
            saveReview,
            importPeople,
            loadExportData,
          }}
        />
      </main>
    </div>
  );
}
