/**
 * The rules behind the `dms qa` commands (cli/tickets.js): picking the install, matching typed
 * values to a column's options in any case, the ticket page's resolved-date rule, comments in the
 * Comments thread's shape, and the list's filters. The commands themselves (cli/commands.js) are
 * wiring over these, checked against a stack.
 *
 * See planning/shared/tasks/current/qa-cli-ticket-commands.md.
 *
 * Run: npx vitest run src/plugins/qa/tests/qaTicketCli.test.js
 */

import { describe, it, expect } from "vitest";
import {
  qaInstalls, pickInstall, ticketColumns, matchOption, findTicket, ticketNumber, resolvedDatePatch, planTicketEdit,
  parseComments, appendComment, tokenEmail, checkVia, ticketDetail, listTickets,
} from "../cli/tickets.js";
import { QA_DATASETS } from "../datasets";
import { setDateOnValueStamp } from "~/dms/packages/dms/src/patterns/page/components/sections/components/dataWrapper/utils/liveEditSaves.js";
import { CLOSED_STATUSES } from "../pages/helpers";

const NOW = new Date("2026-11-17T12:00:00Z");
const STAMP = "2026-11-17 12:00:00";
// The tickets source's row data as the install writes it.
const sourceData = { config: JSON.stringify({ attributes: QA_DATASETS.find((d) => d.key === "tickets").attributes }) };
const columns = ticketColumns(sourceData);

describe("installs", () => {
  const rows = [
    { id: "1", data: { name: "Pages", pattern_type: "page" } },
    { id: "2", data: { name: "QA", pattern_type: "qa", base_url: "qa", qa: { datasets: { tickets: { slug: "qa_tickets", source_id: 5, view_id: 6 } } } } },
  ];

  it("keeps only qa patterns, with their datasets", () => {
    expect(qaInstalls(rows)).toEqual([{ id: 2, name: "QA", base_url: "qa", subdomain: undefined, datasets: { tickets: { slug: "qa_tickets", source_id: 5, view_id: 6 } } }]);
  });

  it("takes the only install, or the one named by id, name or URL", () => {
    const two = [...qaInstalls(rows), { id: 9, name: "Help desk", base_url: "help", datasets: {} }];
    expect(pickInstall(qaInstalls(rows)).id).toBe(2);
    expect(pickInstall(two, "9").id).toBe(9);
    expect(pickInstall(two, "help desk").id).toBe(9);
    expect(pickInstall(two, "/qa").id).toBe(2);
    expect(() => pickInstall(two)).toThrow(/--install/);
    expect(() => pickInstall([], undefined, "app+site")).toThrow(/app\+site has no Tickets/);
  });
});

describe("matching typed values", () => {
  const status = columns.find((c) => c.name === "status");

  it("reads the column options the install writes", () => {
    expect(status.options).toEqual(["Triage", "In progress", "In review", "Needs decision", "Needs data", "Resolved", "Closed"]);
  });

  it("matches in any case, with - and _ as spaces", () => {
    expect(matchOption("resolved", status.options)).toBe("Resolved");
    expect(matchOption("IN-PROGRESS", status.options)).toBe("In progress");
    expect(matchOption(" needs_decision ", status.options)).toBe("Needs decision");
  });

  it("refuses a value that isn't an option, listing them", () => {
    expect(() => matchOption("done", status.options, "Status")).toThrow(/"done" isn't a Status\. Use one of: Triage, /);
  });
});

describe("finding a ticket", () => {
  const rows = [{ id: "288", ticket_id: "102" }, { id: "300", ticket_id: "" }, { id: "102", ticket_id: "140" }];

  it("goes by the number the pages show: ticket_id, else the row id", () => {
    expect(ticketNumber(rows[1])).toBe("300");
    expect(findTicket(rows, "102").id).toBe("288");
    expect(findTicket(rows, "#300").id).toBe("300");
  });

  it("goes by row id with --row", () => {
    expect(findTicket(rows, "102", { byRow: true }).ticket_id).toBe("140");
  });

  it("refuses a number on two rows", () => {
    expect(() => findTicket([...rows, { id: "301", ticket_id: "102" }], "102")).toThrow(/--row/);
  });
});

describe("the resolved date", () => {
  it("is the ticket page's own rule", () => {
    const cases = [
      ["Triage", "Resolved", ""],
      ["Resolved", "Closed", "2026-11-01 09:00:00"],
      ["Resolved", "Closed", ""],
      ["Resolved", "In progress", "2026-11-01 09:00:00"],
      ["Triage", "In review", ""],
    ];
    for (const [from, to, date] of cases) {
      expect(resolvedDatePatch(from, to, date, NOW)).toEqual(
        setDateOnValueStamp({ field: "resolved_date", values: CLOSED_STATUSES }, from, to, date, NOW),
      );
    }
  });
});

describe("planning an edit", () => {
  const ticket = { id: "288", ticket_id: "102", status: "Triage", outcome: "", resolution: "", resolved_date: "" };

  it("closes a ticket: canonical values and the resolved date", () => {
    const { patch, changes } = planTicketEdit({ ticket, columns, changes: { status: "resolved", outcome: "FIXED", resolution: "Fixed in the theme." }, now: NOW });
    expect(patch).toEqual({ status: "Resolved", outcome: "Fixed", resolution: "Fixed in the theme.", resolved_date: STAMP });
    expect(changes).toContainEqual({ field: "status", from: "Triage", to: "Resolved" });
  });

  it("keeps the first date when a closed ticket moves to another closed status", () => {
    const { patch } = planTicketEdit({ ticket: { ...ticket, status: "Resolved", resolved_date: "2026-11-01 09:00:00" }, columns, changes: { status: "closed" }, now: NOW });
    expect(patch).toEqual({ status: "Closed" });
  });

  it("clears the date on reopening, and writes nothing that's unchanged", () => {
    const closed = { ...ticket, status: "Resolved", outcome: "Fixed", resolved_date: "2026-11-01 09:00:00" };
    expect(planTicketEdit({ ticket: closed, columns, changes: { status: "triage", outcome: "fixed" }, now: NOW }).patch).toEqual({ status: "Triage", resolved_date: "" });
    expect(planTicketEdit({ ticket, columns, changes: { status: "triage" }, now: NOW }).changes).toEqual([]);
  });

  it("refuses unknown columns, the comments thread and bad numbers", () => {
    expect(() => planTicketEdit({ ticket, columns, changes: { nope: "x" } })).toThrow(/no column "nope"/);
    expect(() => planTicketEdit({ ticket, columns, changes: { comments: "x" } })).toThrow(/dms qa comment/);
    expect(() => planTicketEdit({ ticket, columns, changes: { ticket_id: "abc" } })).toThrow(/takes a number/);
  });
});

describe("comments", () => {
  it("reads JSON threads and older plain text", () => {
    expect(parseComments("")).toEqual([]);
    expect(parseComments('[{"author":"a","date":"d","text":"t"}]')).toEqual([{ author: "a", date: "d", text: "t" }]);
    expect(parseComments("first · second")).toEqual([{ author: "", date: "", text: "first" }, { author: "", date: "", text: "second" }]);
  });

  it("appends one comment as the JSON array the thread reads, keeping older ones", () => {
    const value = appendComment("first", { author: "me (agent)", text: "Fixed on agent/102.", now: NOW });
    expect(JSON.parse(value)).toEqual([
      { author: "", date: "", text: "first" },
      { author: "me (agent)", date: "2026-11-17T12:00:00Z", text: "Fixed on agent/102." },
    ]);
    expect(() => appendComment("", { text: "  " })).toThrow(/needs some text/);
  });

  it("names the author from the token's email", () => {
    const token = ["x", Buffer.from(JSON.stringify({ email: "someone@example.com" })).toString("base64url"), "sig"].join(".");
    expect(tokenEmail(token)).toBe("someone@example.com");
    expect(tokenEmail("not a token")).toBe("");
  });
});

describe("via", () => {
  it("takes cli or agent, any case, and refuses the rest", () => {
    expect(checkVia()).toBe("cli");
    expect(checkVia("Agent")).toBe("agent");
    expect(() => checkVia("ui")).toThrow(/cli or agent/);
  });
});

describe("output", () => {
  const rows = [
    { id: "1", ticket_id: "101", title: "a", status: "Triage", surface: "home" },
    { id: "2", ticket_id: "102", title: "b", status: "Resolved", surface: "home" },
    { id: "3", ticket_id: "103", title: "c", status: "In review", surface: "county" },
  ];

  it("lists open tickets by default, newest first", () => {
    expect(listTickets(rows).map((t) => t.number)).toEqual(["103", "101"]);
    expect(listTickets(rows, { all: true }).map((t) => t.number)).toEqual(["103", "102", "101"]);
    expect(listTickets(rows, { statuses: ["resolved"] }).map((t) => t.number)).toEqual(["102"]);
    expect(listTickets(rows, { surface: "HOME" }).map((t) => t.number)).toEqual(["101"]);
  });

  it("shows one ticket with parsed env, comments and history in time order", () => {
    const row = { id: "288", ticket_id: "102", title: "t", env: '{"url":"https://x/"}', comments: "", description: "" };
    const history = [
      { at: "2026-11-17 10:00:00", field: "status", old_value: "Triage", new_value: "Resolved", user_email: "a@b", via: "agent", op: "edit" },
      { at: "2026-10-29 15:41:55", field: "status", old_value: "", new_value: "Triage", user_email: "a@b", via: "ui", op: "create" },
    ];
    const detail = ticketDetail(row, columns, history);
    expect(detail).toMatchObject({ number: "102", row_id: 288, title: "t", env: { url: "https://x/" }, comments: [] });
    expect(detail).not.toHaveProperty("description");
    expect(detail.history.map((h) => h.to)).toEqual(["Triage", "Resolved"]);
  });
});
