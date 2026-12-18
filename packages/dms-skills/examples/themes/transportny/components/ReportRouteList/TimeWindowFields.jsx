import React, { useEffect, useState } from 'react';
import { snapTimeToEpoch, windowProblem } from './utils';

// From → To time-of-day inputs, shared by QuickControls' "When" popover and AddGraphModal's "When"
// step so both write the identical `{start, end}` shape the presets already write. Keeps its own
// draft so a half-typed time never reaches the graph: it commits on blur or Enter, snapped down to
// the 5-minute epoch, and only a window `windowProblem` accepts (clearing both fields is accepted
// too — that is "all day", same as the All Day preset). Each commit in QuickControls saves the
// section and refetches the graph, which is why this doesn't commit on every keystroke.
//
// `t` is the caller's theme map: timeRow, timeField, timeLabel, timeInput, timeArrow, timeProblem.
export function TimeWindowFields({ start, end, onCommit, disabled, t }) {
  const [draft, setDraft] = useState({ start: start || '', end: end || '' });
  // A preset click (or any other write) replaces the window from outside — follow it.
  useEffect(() => { setDraft({ start: start || '', end: end || '' }); }, [start, end]);

  const problem = windowProblem(draft.start, draft.end);
  const commit = () => {
    const next = { start: snapTimeToEpoch(draft.start), end: snapTimeToEpoch(draft.end) };
    if (windowProblem(next.start, next.end)) return;
    if (next.start === (start || '') && next.end === (end || '')) return;
    onCommit(next);
  };

  const field = (which, label) => (
    <label className={t.timeField}>
      <span className={t.timeLabel}>{label}</span>
      <input
        type="time"
        step={300}
        className={t.timeInput}
        value={draft[which]}
        disabled={disabled}
        onChange={(e) => setDraft((d) => ({ ...d, [which]: e.target.value }))}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
      />
    </label>
  );

  return (
    <>
      <div className={t.timeRow}>
        {field('start', 'From')}
        <span className={t.timeArrow}>→</span>
        {field('end', 'To')}
      </div>
      {problem ? <div className={t.timeProblem}>{problem}</div> : null}
    </>
  );
}
