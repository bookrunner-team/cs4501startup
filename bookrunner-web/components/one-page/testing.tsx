// Test harness for the one page: renders <OnePage> with actions bound to an in-memory Db, and
// re-renders with fresh data after every change, the way revalidatePath("/") does on the real page.
// Used only by tests.

import { act, render } from "@testing-library/react";
import { vi } from "vitest";
import type { Change, Db, ISODate } from "@/lib/contracts";
import { peopleMissingNotes } from "@/lib/ui/questions";
import { saveQuickLog } from "@/lib/ui/quick-log";
import { loadExcelExportData } from "@/lib/excel/export";
import { OnePage, type OnePageActions, type OnePageProps } from "./OnePage";

export interface Harness {
  db: Db;
  actions: { [K in keyof OnePageActions]: ReturnType<typeof vi.fn> & OnePageActions[K] };
  refresh: () => Promise<void>;
  props: () => OnePageProps;
}

export async function renderOnePage(
  db: Db,
  opts: { today?: ISODate; overrides?: Partial<OnePageActions>; extra?: Partial<OnePageProps> } = {},
): Promise<Harness & ReturnType<typeof render>> {
  const today = opts.today ?? "2026-11-30";
  let current: OnePageProps;
  let utils: ReturnType<typeof render> | null = null;

  const load = async () => {
    const people = await db.listPeople();
    return {
      people,
      tasks: await db.listTasks(),
      firms: await db.listFirms(),
      introLinks: await db.listIntroLinks(),
      missingNotes: await peopleMissingNotes(people, (id) => db.getHistory(id)),
      tips: await db.getPeerTips(),
    };
  };
  const refresh = async () => {
    current = { ...current, ...(await load()) };
    await act(async () => {
      utils!.rerender(<OnePage {...current} />);
    });
  };
  const changed = <A extends unknown[]>(fn: (...args: A) => Promise<Change>) =>
    vi.fn(async (...args: A) => {
      try {
        const change = await fn(...args);
        await refresh();
        return { ok: true as const, change };
      } catch {
        return { ok: false as const, message: "Couldn't save that. Try again." };
      }
    });

  const actions = {
    setTaskStatus: changed((id: string, status: "open" | "done") => db.setTaskStatus(id, status)),
    setPersonArchived: changed((id: string, archived: boolean) => db.setPersonArchived(id, archived)),
    updateField: changed((id: string, field: Parameters<Db["updateField"]>[1], value: unknown) => db.updateField(id, field, value)),
    setIntroducers: changed((id: string, ids: string[]) => db.setIntroducers(id, ids)),
    mergePeople: changed((keep: string, drop: string) => db.mergePeople(keep, drop)),
    importPeople: changed((rows: Parameters<Db["saveImport"]>[0]) => db.saveImport(rows)),
    saveQuickLog: vi.fn(async (input: Parameters<typeof saveQuickLog>[1]) => {
      const result = await saveQuickLog(db, input);
      await refresh();
      return result;
    }),
    saveReview: vi.fn(async () => ({ ok: false as const, message: "Not used in these tests." })),
    loadExportData: vi.fn(() => loadExcelExportData(db)),
    undoChange: vi.fn(async (changeId: string) => {
      try {
        await db.undo(changeId);
        await refresh();
        return { ok: true as const };
      } catch {
        return { ok: false as const, message: "Couldn't undo that." };
      }
    }),
    loadPerson: vi.fn(async (personId: string) => {
      try {
        return { ok: true as const, chain: await db.getChain(personId), history: await db.getHistory(personId) };
      } catch {
        return { ok: false as const, message: "Couldn't open that person." };
      }
    }),
    ...opts.overrides,
  } as Harness["actions"];

  current = { ...(await load()), actions, draftKey: "bookrunner.captureDraft.v1:test", today: () => today, ...opts.extra };
  await act(async () => {
    utils = render(<OnePage {...current} />);
  });
  return { ...utils!, db, actions, refresh, props: () => current };
}
