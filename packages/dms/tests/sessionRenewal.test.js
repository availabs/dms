/**
 * Session renewal on the client (patterns/auth/api.js renewSession; auth-sessions-renew-on-use.md).
 * POST /auth answers with a fresh token; the client keeps it once the stored one is an hour old, forgets a token
 * the server refused (code invalid_token), and leaves the session alone when the server can't be reached.
 *
 * Run: npx vitest run src/dms/packages/dms/tests/sessionRenewal.test.js
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renewSession } from "../src/patterns/auth/api.js";

// a JWT-shaped token issued `ageS` seconds ago (only the payload is read on the client)
const tokenAged = (ageS, tag = "") => {
    const payload = Buffer.from(JSON.stringify({ email: "a@b.c", iat: Math.floor(Date.now() / 1000) - ageS, tag })).toString("base64url");
    return `h.${payload}.s`;
};

let store, calls;
const answer = (body) => { globalThis.fetch = vi.fn(async (url, opts) => { calls.push({ url, body: opts?.body }); return { ok: true, json: async () => body }; }); };
const unreachable = () => { globalThis.fetch = vi.fn(async () => { throw new TypeError("Failed to fetch"); }); };

beforeEach(() => {
    store = {};
    calls = [];
    globalThis.window = {
        localStorage: {
            getItem: k => (k in store ? store[k] : null),
            setItem: (k, v) => { store[k] = String(v); },
            removeItem: k => { delete store[k]; },
        },
        // a page dms-server rendered, so the session cookie is synced too
        __dmsSSRData: {},
    };
});

const cfg = { AUTH_HOST: "http://auth", PROJECT_NAME: "p" };
const sessionCalls = () => calls.filter(c => c.url === "/_session").map(c => JSON.parse(c.body));

describe("renewSession", () => {
    it("keeps the renewed token once the stored one is over an hour old, and re-syncs the cookie", async () => {
        const old = tokenAged(2 * 3600), fresh = tokenAged(0, "new");
        store.userToken = old;
        answer({ user: { email: "a@b.c", token: fresh, groups: [] } });
        const r = await renewSession(cfg);
        expect(r.state).toBe("user");
        expect(r.user.token).toBe(fresh);
        expect(store.userToken).toBe(fresh);
        expect(sessionCalls()).toEqual([{ token: fresh }]);
    });

    it("keeps the stored token while it is under an hour old (no churn on every page load)", async () => {
        const recent = tokenAged(60), fresh = tokenAged(0, "new");
        store.userToken = recent;
        answer({ user: { email: "a@b.c", token: fresh } });
        const r = await renewSession(cfg);
        expect(r.user.token).toBe(recent);
        expect(store.userToken).toBe(recent);
        expect(sessionCalls()).toEqual([]);
    });

    it("forgets a token the server refused, and signs the cookie out", async () => {
        store.userToken = tokenAged(40 * 86400);
        answer({ error: "Token could not be verified.", code: "invalid_token" });
        expect((await renewSession(cfg)).state).toBe("refused");
        expect(store.userToken).toBeUndefined();
        expect(sessionCalls()).toEqual([{}]);
    });

    it("keeps the token on an error that is not about the token (no project access, older server)", async () => {
        const t = tokenAged(2 * 3600);
        store.userToken = t;
        answer({ error: "You do not have access to project p." });
        expect((await renewSession(cfg)).state).toBe("error");
        expect(store.userToken).toBe(t);
    });

    it("keeps the token when the server can't be reached", async () => {
        const t = tokenAged(2 * 3600);
        store.userToken = t;
        unreachable();
        expect((await renewSession(cfg)).state).toBe("error");
        expect(store.userToken).toBe(t);
    });

    it("doesn't overwrite a token another tab stored meanwhile", async () => {
        const old = tokenAged(2 * 3600), other = tokenAged(0, "other-tab"), fresh = tokenAged(0, "new");
        store.userToken = old;
        globalThis.fetch = vi.fn(async (url) => {
            if (url === "/_session") return { ok: true, json: async () => ({}) };
            store.userToken = other; // another tab signs in while /auth is in flight
            return { ok: true, json: async () => ({ user: { token: fresh } }) };
        });
        await renewSession(cfg);
        expect(store.userToken).toBe(other);
    });

    it("does nothing without a stored token", async () => {
        answer({});
        expect((await renewSession(cfg)).state).toBe("none");
        expect(globalThis.fetch).not.toHaveBeenCalled();
    });
});
