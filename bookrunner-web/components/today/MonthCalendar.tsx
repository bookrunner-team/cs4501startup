"use client";

import type { ISODate, Task } from "@/lib/contracts";
import { formatDay } from "@/lib/clock";
import { addMonths, monthGrid, monthTitle, tasksByDay } from "@/lib/ui/today";

export interface MonthCalendarProps {
  month: string; // "2026-12"
  today: ISODate;
  selected: ISODate;
  tasks: Task[];
  onMonth: (month: string) => void;
  onSelect: (day: ISODate) => void;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SHOWN = 2;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// A month of follow-ups. Each day shows up to two tasks (by the person's name) and "+N more";
// clicking a day lists its tasks under the grid. Open tasks in the past show in red.
export function MonthCalendar({ month, today, selected, tasks, onMonth, onSelect }: MonthCalendarProps) {
  const byDay = tasksByDay(tasks);
  const go = (n: number) => {
    const next = addMonths(month, n);
    onMonth(next);
    onSelect(next === today.slice(0, 7) ? today : `${next}-01`);
  };

  return (
    <div className="op-calendar">
      <div className="op-calendar-head">
        <button type="button" className="op-icon-btn op-calendar-nav" aria-label="Previous month" onClick={() => go(-1)}>
          ‹
        </button>
        <h3 className="op-calendar-title">{monthTitle(month)}</h3>
        <button type="button" className="op-icon-btn op-calendar-nav" aria-label="Next month" onClick={() => go(1)}>
          ›
        </button>
        {month !== today.slice(0, 7) ? (
          <button type="button" className="op-link-btn" onClick={() => { onMonth(today.slice(0, 7)); onSelect(today); }}>
            This month
          </button>
        ) : null}
      </div>
      <div className="op-calendar-grid" role="grid" aria-label={monthTitle(month)}>
        <div className="op-calendar-row" role="row">
          {WEEKDAYS.map((d) => (
            <div key={d} className="op-calendar-weekday" role="columnheader">
              {d}
            </div>
          ))}
        </div>
        {monthGrid(month).map((week) => (
          <div key={week[0]} className="op-calendar-row" role="row">
            {week.map((day) => {
              const list = byDay.get(day) ?? [];
              const open = list.filter((t) => t.status === "open");
              const overdue = day < today && open.length > 0;
              const classes = [
                "op-calendar-day",
                day.slice(0, 7) !== month ? "is-outside" : "",
                day === today ? "is-today" : "",
                day === selected ? "is-selected" : "",
                overdue ? "is-overdue" : "",
              ].filter(Boolean).join(" ");
              return (
                <button
                  key={day}
                  type="button"
                  role="gridcell"
                  className={classes}
                  aria-selected={day === selected}
                  aria-label={`${formatDay(day)}${day === today ? " (today)" : ""}: ${list.length ? plural(list.length, "task") : "nothing due"}`}
                  onClick={() => onSelect(day)}
                >
                  <span className="op-calendar-num">{Number(day.slice(8))}</span>
                  {list.length ? <span className="op-calendar-dot" aria-hidden="true">{list.length}</span> : null}
                  <span className="op-calendar-items" aria-hidden="true">
                    {list.slice(0, SHOWN).map((t) => (
                      <span key={t.id} className={`op-calendar-item${t.status === "done" ? " is-done" : ""}`}>
                        {t.label}
                      </span>
                    ))}
                    {list.length > SHOWN ? <span className="op-calendar-more">+{list.length - SHOWN} more</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
