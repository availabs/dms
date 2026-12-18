/**
 * Report an issue's form settings (reportIssue/reportForm.js): today's text as the default, what an
 * install stores (`qa.report_form`), the form a reporter sees, and the Configure card's checks.
 *
 * See src/dms/planning/tasks/current/qa-pattern-type.md, Open work §10.
 *
 * Run: npx vitest run src/plugins/qa/tests/qaReportForm.test.js
 */

import { describe, it, expect } from "vitest";
import {
  REPORT_TEXT, KIND_SEVERITIES, ANSWER_SEVERITIES, REPORT_CATEGORIES, DEFAULT_KINDS, DEFAULT_SEVERITIES, DEFAULT_ICON,
  reportForm, settledReportForm, reportFormErrors, hasReportFormErrors, describeReportFormEdits, kindRows, newKind,
} from "../reportIssue/reportForm";

describe("the default form", () => {
  it("is the form as it was before it was configurable, less the words beside the icon", () => {
    const f = reportForm();
    expect(f.text).toMatchObject({
      button: '', title: 'Report an issue', kind_question: 'What is it?', choose: 'Choose one…',
      severity_question: 'How much does it get in the way?', summary_label: 'Short summary',
      summary_placeholder: 'What is it, in a few words?', send: 'Send report', sent_title: 'Report sent',
      note: "Automatically sent with your report: this page's address and your browser details.",
    });
    expect(f.icon).toBe('Alert');
    expect(f.kinds.map((k) => [k.label, k.ask_severity, k.severity, k.category, k.description_label])).toEqual([
      ["Something's wrong", true, '', 'bug', 'What happened?'],
      ['An idea', false, 'Feature', 'enhancement', 'What would help?'],
    ]);
    // no default answer: both questions start unanswered
    expect(f.severities).toEqual([
      { label: "I can't use the page", severity: 'Blocker' },
      { label: 'Something important is wrong', severity: 'Major' },
      { label: 'A small problem', severity: 'Minor' },
      { label: 'It looks off', severity: 'Polish' },
    ]);
  });

  it("files only into values the tickets dataset takes", () => {
    expect(KIND_SEVERITIES).toEqual(['Blocker', 'Major', 'Minor', 'Polish', 'Feature']);
    expect(ANSWER_SEVERITIES).toEqual(['Blocker', 'Major', 'Minor', 'Polish']);
    expect(REPORT_CATEGORIES).toEqual(['bug', 'style', 'data', 'content', 'enhancement']);
  });
});

describe("settledReportForm (what a Save stores)", () => {
  it("stores nothing for an untouched form, blank boxes, or text typed back to the default", () => {
    expect(settledReportForm(undefined)).toBeUndefined();
    expect(settledReportForm({})).toBeUndefined();
    expect(settledReportForm({ text: { title: '', send: '  ', note: REPORT_TEXT.find((t) => t.key === 'note').text } })).toBeUndefined();
    expect(settledReportForm({ kinds: DEFAULT_KINDS.map((k) => ({ ...k })), severities: DEFAULT_SEVERITIES })).toBeUndefined();
  });

  it("keeps a picked icon, but not the default one or a cleared one", () => {
    expect(settledReportForm({ icon: 'Bug' })).toEqual({ icon: 'Bug' });
    expect(settledReportForm({ icon: DEFAULT_ICON })).toBeUndefined();
    expect(settledReportForm({ icon: '' })).toBeUndefined();
    expect(reportForm({ icon: 'Bug' }).icon).toBe('Bug');
  });

  it("keeps words beside the icon, and a blank box is the icon alone", () => {
    expect(settledReportForm({ text: { button: 'Report a problem' } })).toEqual({ text: { button: 'Report a problem' } });
    expect(settledReportForm({ text: { button: '' } })).toBeUndefined();
    expect(reportForm({ text: { button: '' } }).text.button).toBe('');
  });

  it("drops a stored severity option's old default mark", () => {
    const [o] = settledReportForm({ severities: [{ label: 'a', severity: 'Major', is_default: true }] }).severities;
    expect(o).toEqual({ label: 'a', severity: 'Major' });
  });

  it("keeps changed text trimmed, drops unknown keys, and keeps a list that differs whole", () => {
    const kinds = [...DEFAULT_KINDS, { ...newKind(), label: ' A question ', ask_severity: false, severity: 'Polish' }];
    expect(settledReportForm({ text: { title: ' Tell us ', bogus: 'x' }, kinds })).toEqual({
      text: { title: 'Tell us' },
      kinds: [
        ...DEFAULT_KINDS,
        { label: 'A question', ask_severity: false, severity: 'Polish', category: '', description_label: 'What happened?', description_placeholder: '' },
      ],
    });
  });

  it("reads a kind with no usable severity as one that asks, and drops an unknown category", () => {
    const [k] = settledReportForm({ kinds: [{ label: 'Odd', ask_severity: false, severity: 'Nope', category: 'nope' }] }).kinds;
    expect(k).toMatchObject({ ask_severity: true, severity: '', category: '' });
  });
});

describe("reportForm (what the reporter sees)", () => {
  it("fills blank text from the default and gives a kind without a description label the default one", () => {
    const f = reportForm({ text: { title: 'Tell us', send: '' }, kinds: [{ label: 'Data looks wrong', ask_severity: true, category: 'data' }] });
    expect([f.text.title, f.text.send]).toEqual(['Tell us', 'Send report']);
    expect(f.kinds).toEqual([{
      label: 'Data looks wrong', ask_severity: true, severity: '', category: 'data', description_label: 'What happened?', description_placeholder: '',
    }]);
  });

  it("falls back to the default list when a stored one has no usable option", () => {
    expect(reportForm({ kinds: [{ label: ' ' }] }).kinds.map((k) => k.label)).toEqual(["Something's wrong", 'An idea']);
    expect(reportForm({ severities: [{ label: 'x', severity: 'Feature' }] }).severities).toHaveLength(4);
  });

});

describe("the card's checks", () => {
  it("passes the default form", () => {
    expect(hasReportFormErrors(reportFormErrors({}))).toBe(false);
  });

  it("flags an option with no wording and a repeated one", () => {
    const e = reportFormErrors({ kinds: [{ label: 'Same' }, { label: ' same ' }, { label: '' }] });
    expect(e.kinds).toEqual(['', 'Another option already says "same".', 'Give the option its wording.']);
    expect(hasReportFormErrors(e)).toBe(true);
  });

  it("needs a kind, and a severity option only while some kind asks", () => {
    expect(reportFormErrors({ kinds: [] }).kindsList).toBeTruthy();
    expect(reportFormErrors({ severities: [] }).severitiesList).toBeTruthy();
    const noneAsk = { kinds: [{ label: 'Idea', ask_severity: false, severity: 'Feature' }], severities: [] };
    expect(hasReportFormErrors(reportFormErrors(noneAsk))).toBe(false);
  });

  it("edits the default lists until the draft has its own", () => {
    expect(kindRows({})).toBe(DEFAULT_KINDS);
    expect(kindRows({ kinds: [] })).toEqual([]);
  });
});

describe("describeReportFormEdits (the save bar)", () => {
  it("names what changed", () => {
    expect(describeReportFormEdits(undefined, undefined)).toEqual([]);
    expect(describeReportFormEdits({ text: { title: 'x' } }, undefined)).toEqual(["the report form's wording"]);
    expect(describeReportFormEdits({ icon: 'Bug' }, {})).toEqual(["the report form's icon"]);
    expect(describeReportFormEdits({ severities: [] }, { text: { title: 'x' } }))
      .toEqual(["the report form's wording", "the severity options"]);
  });
});
