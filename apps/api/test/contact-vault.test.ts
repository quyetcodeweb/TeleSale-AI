import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { ContactVault } from "../src/modules/crm/contact-vault.js";

test("contact envelope is randomized, scoped and supports wrapping key rotation", () => {
  const master = randomBytes(32),
    index = randomBytes(32);
  const vault = new ContactVault("test1", master, index);
  const scope = { ownerId: randomUUID(), contactId: randomUUID() };
  const person = { name: "Khách mẫu 999", phone: "+999000000000" };
  const a = vault.encrypt(scope, person),
    b = vault.encrypt(scope, person);
  assert.deepEqual(vault.decrypt(scope, a), person);
  assert.equal(a.lookup, b.lookup);
  assert.notEqual(a.ciphertext, b.ciphertext);
  assert.notEqual(a.wrapped, b.wrapped);
  assert.ok(
    !JSON.stringify(a).includes(person.name) &&
      !JSON.stringify(a).includes(person.phone),
  );
  assert.notEqual(vault.lookup(randomUUID(), person.phone), a.lookup);
  assert.throws(() => vault.decrypt({ ...scope, contactId: randomUUID() }, a));
  assert.throws(() => vault.decrypt({ ...scope, ownerId: randomUUID() }, a));
  assert.throws(() => vault.decrypt(scope, { ...a, wrapped: b.wrapped }));
  assert.throws(() => vault.decrypt(scope, { ...a, lookup: "0".repeat(64) }));
  assert.throws(() => vault.decrypt(scope, { ...a, ciphertext: b.ciphertext }));
  const next = new ContactVault("test2", randomBytes(32), index);
  assert.throws(() => next.decrypt(scope, a));
  const rotated = next.encrypt(scope, vault.decrypt(scope, a));
  assert.equal(rotated.lookup, a.lookup);
  assert.deepEqual(next.decrypt(scope, rotated), person);
});
test("vault rejects reused or incomplete keys and unnormalized identifiers", () => {
  const key = randomBytes(32);
  assert.throws(() => new ContactVault("test", key, key));
  assert.throws(() => new ContactVault("test", key, Buffer.alloc(0)));
  const vault = new ContactVault("test", key, randomBytes(32));
  assert.throws(
    () => vault.lookup(randomUUID(), "0000000000"),
    /Canonical E.164 required/,
  );
});
