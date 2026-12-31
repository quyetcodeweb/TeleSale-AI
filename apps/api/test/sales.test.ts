import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fixtureNumber } from "../src/modules/crm/contacts.js";
import { priority } from "../src/modules/crm/leads.js";
import { period } from "../src/modules/reports.js";
test("only reserved synthetic numbers", () => {
  assert.equal(fixtureNumber("+84 000 123 456"), "0000123456");
  assert.throws(() => fixtureNumber("0123456789"));
});
test("calendar is UTC+7 with an exclusive end", () => {
  const result = period({}, new Date("2026-12-31T17:00:00Z"));
  assert.equal(result.from, "2027-01-01");
  assert.equal(result.start.toISOString(), "2026-12-31T17:00:00.000Z");
  assert.equal(result.end.toISOString(), "2027-01-01T17:00:00.000Z");
  assert.throws(() => period({ from: "2026-03-01", to: "2026-01-01" }));
});
test("priority explains points and excludes refused and lost", () => {
  const lead = {
    urgent: true,
    requested: true,
    stage: "NEW" as const,
    contact: { doNotContact: false },
    followUps: [{ dueAt: new Date(259200000) }],
  };
  assert.equal(priority(lead, 0).score, 90);
  assert.equal(priority(lead, 259200001).score, 70);
  assert.equal(priority({ ...lead, stage: "LOST" }, 0).score, 0);
  assert.equal(
    priority({ ...lead, contact: { doNotContact: true } }, 0).score,
    0,
  );
});
