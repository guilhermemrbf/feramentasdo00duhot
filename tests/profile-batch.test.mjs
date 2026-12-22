import assert from "node:assert/strict";
import test from "node:test";
import { suggestProfiles, validateProfiles } from "../src/components/postkit/profile-batch.ts";

function complete(rows = suggestProfiles(3, "Girassol", "Educação financeira")) {
  return rows.map((row, index) => ({ ...row, email: `marca${index + 1}@example.com` }));
}

test("generates bounded, distinct suggestions with the optional prefix and niche", () => {
  for (const count of [1, 2, 3, 10]) {
    const rows = suggestProfiles(count, " Girassol ", " Educação financeira ");
    assert.equal(rows.length, Math.min(count, 3));
    assert.equal(new Set(rows.map(({ handle }) => handle)).size, rows.length);
    for (const row of rows) {
      assert.match(row.name, /^Girassol /);
      assert.match(row.name, /Educação financeira$/);
      assert.match(row.bio, /Educação financeira/);
      assert.match(row.handle, /^[a-z0-9._]{1,30}$/);
      assert.equal(row.email, "");
      assert.equal(row.photo, null);
    }
    assert.equal(validateProfiles(complete(rows)), null);
  }
});

test("handles long input, whitespace, accents and a niche with no ASCII slug", () => {
  const rows = suggestProfiles(3, "  Recepção\n  ".repeat(25), "漢字🪴".repeat(100));
  assert.equal(new Set(rows.map(({ handle }) => handle)).size, 3);
  assert.equal(validateProfiles(complete(rows)), null);
  assert.equal(validateProfiles(complete(suggestProfiles(3, "", ""))), null);
});

test("reports the first invalid row and requires distinct handles and emails", () => {
  const rows = complete();
  rows[1].handle = " @" + rows[0].handle.toUpperCase() + " ";
  rows[2].email = "";
  assert.match(validateProfiles(rows), /^Ficha 2\..* @ diferente/);
  rows[1].handle = "segundo";
  rows[1].email = " " + rows[0].email.toUpperCase() + " ";
  assert.match(validateProfiles(rows), /^Ficha 2\..*e-mail diferente/);
  rows[1].email = "segundo@example.com";
  assert.match(validateProfiles(rows), /^Ficha 3\..*Informe o e-mail/);
  rows[2].email = "terceiro@example";
  assert.match(validateProfiles(rows), /^Ficha 3\..*e-mail de cadastro válido/);
});

test("follows database character limits and requires one to three profiles", () => {
  const [row] = complete();
  assert.equal(validateProfiles([{ ...row, name: "é".repeat(64), bio: "🌼".repeat(150) }]), null);
  assert.match(validateProfiles([{ ...row, bio: "🌼".repeat(151) }]), /150 caracteres/);
  assert.match(validateProfiles([{ ...row, name: "é".repeat(65) }]), /64 caracteres/);
  assert.match(validateProfiles([{ ...row, handle: "a".repeat(31) }]), /30 letras/);
  assert.match(
    validateProfiles([{ ...row, email: "x".repeat(243) + "@example.com" }]),
    /e-mail.*válido/,
  );
  assert.match(validateProfiles([]), /1 a 3 fichas/);
  assert.match(validateProfiles([row, row, row, row]), /1 a 3 fichas/);
});

test("rotates the full batch on the next variant and keeps each handle within the schema", () => {
  for (const count of [1, 2, 3]) {
    const first = suggestProfiles(count, "z".repeat(25), "y".repeat(40));
    const second = suggestProfiles(count, "z".repeat(25), "y".repeat(40), 1);
    const handles = [...first, ...second].map(({ handle }) => handle);
    assert.equal(new Set(handles).size, count * 2);
    assert.ok(handles.every((handle) => /^[a-z0-9._]{1,30}$/.test(handle)));
    assert.equal(validateProfiles(complete(second)), null);
  }
  assert.deepEqual(suggestProfiles(3, "", "", 2), suggestProfiles(3, "", ""));
  assert.deepEqual(suggestProfiles(3, "", "", -1), suggestProfiles(3, "", "", 1));
});
