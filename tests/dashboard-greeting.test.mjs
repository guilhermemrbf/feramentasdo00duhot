import assert from "node:assert/strict";
import test from "node:test";
import { accountFirstName, dashboardGreeting } from "../src/lib/dashboard-greeting.ts";

test("Dashboard greets leads by their first name in São Paulo time", () => {
  const lead = { user_metadata: { full_name: " Beatriz Silva " } };
  assert.equal(
    dashboardGreeting(new Date("2026-11-23T14:59:59Z"), lead, false),
    "Bom dia, Beatriz!",
  );
  assert.equal(
    dashboardGreeting(new Date("2026-11-23T15:00:00Z"), lead, false),
    "Boa tarde, Beatriz!",
  );
  assert.equal(
    dashboardGreeting(new Date("2026-11-23T21:00:00Z"), lead, false),
    "Boa noite, Beatriz!",
  );
  assert.equal(dashboardGreeting(new Date("2026-11-24T02:59:59Z"), null, false), "Boa noite!");
  assert.equal(dashboardGreeting(new Date("2026-11-24T03:00:00Z"), null, false), "Bom dia!");
});

test("the named owner greeting checks both the signed-in account and administrative status", () => {
  const now = new Date("2026-11-23T15:00:00Z");
  const owner = { email: "Scaleupperformance@gmail.com", user_metadata: { name: "Scale Up" } };
  assert.equal(dashboardGreeting(now, owner, true), "Boa tarde, Guilherme!");
  assert.equal(dashboardGreeting(now, owner, false), "Boa tarde, Scale!");
  assert.equal(
    dashboardGreeting(now, { user_metadata: { given_name: "Lia" } }, true),
    "Boa tarde, Lia!",
  );
  assert.equal(dashboardGreeting(now, { user_metadata: { name: " " } }, false), "Boa tarde!");
});

test("account names prefer the chosen name and never fall back to email", () => {
  const user = {
    email: "a@example.org",
    user_metadata: { mousehot_display_name: "Ana Maria", name: "Maria" },
  };
  assert.equal(accountFirstName(user, false), "Ana");
  user.user_metadata.mousehot_display_name = user.email;
  assert.equal(accountFirstName(user, false), "Maria");
  user.user_metadata.name = user.email;
  assert.equal(accountFirstName(user, false), undefined);
});
