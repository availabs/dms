/**
 * The route check over a matched chain (dms-manager/auth/routeGuard.js defaultCheck): requirements add up down the chain,
 * and the grants are the nearest route's that has any. A child that doesn't repeat its pattern's grants used to
 * replace them with `{}`, so a signed-out visitor was sent to login on every datasets page whatever the pattern
 * granted `public` (defect A, auth-permission-chain-and-unguarded-writes.md; opdgig, 2026-12-02).
 *
 * Run: npx vitest run src/dms/packages/dms/tests/routeAuthChain.test.js
 */
import { describe, it, expect } from "vitest";
import { defaultCheck, defaultCheckAuth } from "../src/dms-manager/auth/routeGuard.js";

const grants = { groups: { public: ["view-sources", "view-pattern"], "opdgig Admin": ["*"] }, users: {} };
const pattern = { authPermissions: grants, reqPermissions: ["view-sources"] };
const anon = { authed: false, groups: ["public"] };
const member = { authed: true, id: 9, groups: ["public", "Readers"] };
const admin = { authed: true, id: 1, groups: ["public", "opdgig Admin"] };

// where the check sends the user for this chain: null (stays), '/auth/login' or '/'
const run = (chain, user, path = "/datasets/x") => {
    let to = null;
    defaultCheck(defaultCheckAuth, { user }, chain, (p) => { to = p; }, path);
    return to;
};

describe("route check over a matched chain", () => {
    it("a child without grants keeps its pattern's: signed out with public view-sources stays", () => {
        expect(run([pattern, { path: "" }], anon)).toBe(null);
        expect(run([pattern, { path: "source/:id", authPermissions: {} }], anon)).toBe(null);
    });
    it("a child's own requirement still sends a signed-out visitor to login", () => {
        expect(run([pattern, { path: "create", reqPermissions: ["create-source"] }], anon)).toBe("/auth/login");
    });
    it("a signed-in user holding one of the chain's permissions stays (the page's own gate decides)", () => {
        expect(run([pattern, { path: "create", reqPermissions: ["create-source"] }], member)).toBe(null);
    });
    it("a signed-in user with none of them goes home, once the pattern's grants are seen", () => {
        const closed = { authPermissions: { groups: { "opdgig Admin": ["*"] }, users: {} }, reqPermissions: ["view-sources"] };
        expect(run([closed, { path: "" }], member)).toBe("/");
        expect(run([closed, { path: "" }], admin)).toBe(null);
        expect(run([closed, { path: "" }], anon)).toBe("/auth/login");
    });
    it("a child's own grants win over its pattern's", () => {
        const own = { path: "x", authPermissions: { groups: { Readers: ["view-sources"] }, users: {} } };
        expect(run([{ ...pattern, authPermissions: { groups: { "opdgig Admin": ["*"] }, users: {} } }, own], member)).toBe(null);
    });
});
