import assert from "node:assert/strict";
import test from "node:test";
import { instagramPlanCycleLimits } from "../src/lib/instagram-queue-capacity.ts";
import { instagramScheduleError } from "../src/lib/instagram-publish-feedback.ts";
import { planDetails } from "../src/lib/mousefy-plans.ts";

test("paid plans give independent Reel and Story limits per subscription cycle", () => {
  const capacity = Object.fromEntries(
    Object.values(planDetails).map(({ name, instagram }) => [
      name,
      instagramPlanCycleLimits(instagram),
    ]),
  );
  assert.deepEqual(capacity, {
    Essencial: { reels: 20_000, stories: 5_000 },
    Crescimento: { reels: 40_000, stories: 10_000 },
    Pro: { reels: 60_000, stories: 15_000 },
    Escala: { reels: 400_000, stories: 100_000 },
  });
});

test("the database quota failure names the affected cycle limit and offers a next step", () => {
  assert.match(
    instagramScheduleError(
      {
        code: "P0001",
        message: "mousefy_instagram_reels_queue_quota",
      },
      "Reel",
    ),
    /limite de Reels deste ciclo.+cancele um Reel ainda agendado.+renovação confirmada/,
  );
  assert.match(
    instagramScheduleError(
      {
        code: "P0001",
        message: "mousefy_instagram_stories_queue_quota",
      },
      "Story",
    ),
    /limite de Stories deste ciclo.+cancele um Story ainda agendado.+renovação confirmada/,
  );
});
