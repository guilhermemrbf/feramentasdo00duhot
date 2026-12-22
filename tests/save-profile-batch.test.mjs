import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const workspace = "00000000-0000-4000-8000-000000000001";
const ids = ["00000000-0000-4000-8000-000000000002", "00000000-0000-4000-8000-000000000003"];
const photoPath = workspace + "/" + ids[0] + "/profile.png";
const rows = [
  {
    name: " Trilha ",
    handle: " @Trilha ",
    bio: " Ideias criativas. ",
    email: " exemplo@example.test ",
    photo: new File(["photo"], "photo.png", { type: "image/png" }),
  },
  { name: "Oficina", handle: "oficina", bio: "", email: "oficina@example.test", photo: null },
];

const mockKey = Symbol.for("save-profile-batch.test");
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "../../integrations/supabase/client.ts") {
      const source = 'export const supabase = globalThis[Symbol.for("save-profile-batch.test")];';
      return { url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true };
    }
    return next(specifier, context);
  },
});

let client;
globalThis[mockKey] = {
  from(...args) {
    return client.from(...args);
  },
  storage: {
    from(...args) {
      return client.storage.from(...args);
    },
  },
};
const { saveProfileBatch } = await import("../src/components/postkit/save-profile-batch.ts");
hooks.deregister();
delete globalThis[mockKey];

function setup({ uploadErrorAt, insertError, lostWrite } = {}) {
  const calls = { reads: [], uploads: [], writes: [], removals: [] };
  const saved = new Map();
  client = {
    from(table) {
      assert.equal(table, "instagram_profile_drafts");
      return {
        select() {
          return {
            eq(column, value) {
              assert.equal(column, "workspace_id");
              assert.equal(value, workspace);
              return {
                async in(column, keys) {
                  assert.equal(column, "id");
                  calls.reads.push(keys);
                  return {
                    data: keys.map((key) => saved.get(key)).filter(Boolean),
                    error: null,
                  };
                },
              };
            },
          };
        },
        upsert(drafts, options) {
          assert.deepEqual(options, { onConflict: "id", ignoreDuplicates: true });
          calls.writes.push(drafts);
          return {
            async select() {
              if (insertError) return { data: null, error: insertError };
              if (lostWrite === "before commit" && calls.writes.length === 1) {
                throw new Error("Network disconnected");
              }
              const data = [];
              for (const draft of drafts) {
                if (!saved.has(draft.id)) {
                  saved.set(draft.id, draft);
                  data.push({ id: draft.id });
                }
              }
              if (lostWrite === "after commit") throw new Error("Network disconnected");
              return { data, error: null };
            },
          };
        },
      };
    },
    storage: {
      from(bucket) {
        assert.equal(bucket, "postkit-media");
        return {
          async upload(path, file, options) {
            calls.uploads.push(path);
            assert.deepEqual(options, { contentType: file.type, upsert: false });
            return {
              error: calls.uploads.length === uploadErrorAt ? new Error("Upload failed") : null,
            };
          },
          async remove(paths) {
            calls.removals.push(paths);
            return { error: null };
          },
        };
      },
    },
  };
  return { calls, saved };
}

test("saves one batch with a private optional photo and reuses stable IDs on retry", async () => {
  const { calls, saved } = setup();
  await saveProfileBatch(workspace, rows, ids);
  await saveProfileBatch(workspace, rows, ids);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(calls.uploads, [photoPath]);
  assert.equal(saved.size, 2);
  assert.deepEqual(saved.get(ids[0]), {
    id: ids[0],
    workspace_id: workspace,
    display_name: "Trilha",
    handle: "trilha",
    registration_email: "exemplo@example.test",
    bio: "Ideias criativas.",
    photo_path: photoPath,
  });
  assert.equal(saved.get(ids[1]).photo_path, null);
});

test("validates all rows and IDs before contacting Supabase", async () => {
  const { calls } = setup();
  await assert.rejects(saveProfileBatch(workspace, rows, [ids[0], ids[0]]), /identificar o lote/);
  await assert.rejects(
    saveProfileBatch(workspace, [{ ...rows[0], email: "" }], [ids[0]]),
    /Informe o e-mail/,
  );
  await assert.rejects(
    saveProfileBatch(
      workspace,
      [{ ...rows[0], photo: new File(["data"], "file.svg", { type: "image/svg+xml" }) }],
      [ids[0]],
    ),
    /foto JPG ou PNG/,
  );
  assert.deepEqual(calls, { reads: [], uploads: [], writes: [], removals: [] });
});

test("cleans only successful uploads when a subsequent photo fails", async () => {
  const { calls } = setup({ uploadErrorAt: 2 });
  await assert.rejects(
    saveProfileBatch(workspace, [rows[0], { ...rows[1], photo: rows[0].photo }], ids),
    /enviar uma das fotos/,
  );
  assert.equal(calls.writes.length, 0);
  assert.deepEqual(calls.removals, [[photoPath]]);
});

test("cleans uploads and reports a friendly workspace email conflict", async () => {
  const { calls, saved } = setup({
    insertError: { code: "23505", message: "instagram_profile_drafts_workspace_email" },
  });
  await assert.rejects(saveProfileBatch(workspace, rows, ids), /e-mails já está em outra ficha/);
  assert.equal(saved.size, 0);
  assert.deepEqual(calls.removals, [[photoPath]]);
});

test("preserves photos after an ambiguous response and confirms the committed batch on retry", async () => {
  const { calls, saved } = setup({ lostWrite: "after commit" });
  await assert.rejects(saveProfileBatch(workspace, rows, ids), /não foi confirmado/);
  assert.equal(saved.size, 2);
  assert.deepEqual(calls.removals, []);
  await saveProfileBatch(workspace, rows, ids);
  assert.equal(calls.writes.length, 1);
  assert.deepEqual(calls.uploads, [photoPath]);
});

test("reuses the known upload when the same form retries a lost write before commit", async () => {
  const { calls, saved } = setup({ lostWrite: "before commit" });
  await assert.rejects(saveProfileBatch(workspace, rows, ids), /não foi confirmado/);
  assert.equal(saved.size, 0);
  await saveProfileBatch(workspace, rows, ids);
  assert.equal(saved.size, 2);
  assert.deepEqual(calls.uploads, [photoPath]);
  assert.deepEqual(calls.removals, []);
});
