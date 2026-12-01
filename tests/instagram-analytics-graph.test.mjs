import assert from "node:assert/strict";
import test from "node:test";
import {
  AnalyticsGraphError,
  analyticsGraphBaseUrl,
  analyticsProblem,
  readAccountInsights,
  readMediaInsights,
} from "../src/lib/instagram-analytics-graph.ts";

test("usa a versão configurada e o host da modalidade sem misturar tokens", () => {
  assert.equal(
    analyticsGraphBaseUrl("instagram_login", "v27.0"),
    "https://graph.instagram.com/v27.0",
  );
  assert.equal(
    analyticsGraphBaseUrl("facebook_login", "v27.0"),
    "https://graph.facebook.com/v27.0",
  );
  assert.equal(
    analyticsGraphBaseUrl("instagram_unified_login", "v27.0"),
    "https://graph.facebook.com/v27.0",
  );
  assert.throws(() => analyticsGraphBaseUrl("instagram_login", "evil.example/v1.0"));
});

test("separa expiração, limite e falha genérica sem inferir suspensão", () => {
  assert.equal(analyticsProblem(new AnalyticsGraphError(400, 190, 463)).health, "expired");
  assert.equal(analyticsProblem(new AnalyticsGraphError(400, 190, 467)).health, "reconnect");
  assert.equal(analyticsProblem(new AnalyticsGraphError(400, 80002)).health, "rate_limited");
  assert.equal(
    analyticsProblem(new AnalyticsGraphError(400, 803), "profile").health,
    "account_unavailable",
  );
  assert.equal(analyticsProblem(new AnalyticsGraphError(400, 803), "insights").health, "temporary");
  assert.equal(analyticsProblem(new Error()).health, "temporary");
});

test("faz fallback por métrica, preserva zero real e não usa alcance como views", async () => {
  const calls = [];
  const query = async (path, params) => {
    assert.equal(path, "123/insights");
    calls.push(params.metric);
    if (params.metric.includes(",") || !["views", "reach", "likes"].includes(params.metric)) {
      throw new AnalyticsGraphError(400, 100);
    }
    const values = { views: [], reach: [{ value: 12 }], likes: [{ value: 0 }] };
    return { data: [{ name: params.metric, values: values[params.metric] }] };
  };
  assert.deepEqual(await readMediaInsights(query, "123", "reel"), { reach: 12, likes: 0 });
  assert.ok(calls.includes("views"));
  assert.ok(calls.length <= 12);
});

test("Stories nunca solicitam curtidas, comentários, salvamentos ou duração de Reels", async () => {
  const metrics = await readMediaInsights(
    async (_, { metric }) => {
      assert.equal(metric, "views,reach,total_interactions,replies,shares");
      return {
        data: [
          { name: "views", total_value: { value: 45 } },
          { name: "replies", values: [{ value: 1 }] },
        ],
      };
    },
    "123",
    "story",
  );
  assert.deepEqual(metrics, { views: 45, replies: 1 });
  assert.deepEqual(
    await readMediaInsights(
      async () => {
        throw new AnalyticsGraphError(400, 10, undefined, true);
      },
      "123",
      "story",
    ),
    {},
  );
});

test("relata o intervalo exato de Insights da conta e mantém cada ausência explícita", async () => {
  const queries = [];
  const result = await readAccountInsights(
    async (path, params) => {
      assert.equal(path, "123/insights");
      assert.equal(params.period, "day");
      assert.equal(params.metric_type, "total_value");
      queries.push(params);
      if (params.breakdown)
        return {
          data: [
            {
              name: "follows_and_unfollows",
              total_value: {
                breakdowns: [
                  {
                    dimension_keys: ["follow_type"],
                    results: [
                      { dimension_values: ["FOLLOWER"], value: 4 },
                      { dimension_values: ["NON_FOLLOWER"], value: 3 },
                      { dimension_values: ["UNKNOWN"], value: 100 },
                    ],
                  },
                ],
              },
            },
          ],
        };
      return {
        data: [
          { name: "reach", total_value: { value: 75 } },
          { name: "views", values: [{ value: 8 }, { value: 12 }] },
          { name: "total_interactions", total_value: { value: 0 } },
        ],
      };
    },
    "123",
    new Date("2026-11-30T19:13:00Z"),
  );
  assert.deepEqual(result.account_metrics, {
    reach: 75,
    total_interactions: 0,
    followers_gained: 4,
    followers_lost: 3,
  });
  assert.equal(result.account_metrics_since, "2026-11-23T00:00:00.000Z");
  assert.equal(result.account_metrics_until, "2026-11-30T00:00:00.000Z");
  assert.equal(queries[0].until, String(Date.parse("2026-11-29T23:59:59Z") / 1000));
});

test("não abandona métricas válidas quando a separação de seguidores é indisponível", async () => {
  const result = await readAccountInsights(
    async (_, params) => {
      if (params.breakdown) throw new AnalyticsGraphError(400, 3006);
      return { data: [{ name: "views", total_value: { value: 13 } }] };
    },
    "123",
    new Date("2026-11-30T19:13:00Z"),
  );
  assert.deepEqual(result.account_metrics, { views: 13 });
});

test("não repete chamadas quando a Meta aplica limite", async () => {
  let calls = 0;
  await assert.rejects(
    readMediaInsights(
      async () => {
        calls++;
        throw new AnalyticsGraphError(429, 80002);
      },
      "123",
      "reel",
    ),
    { code: 80002 },
  );
  assert.equal(calls, 1);
});

test("a Meta pode bloquear uma consulta sem confirmar suspensão da conta", () => {
  assert.deepEqual(analyticsProblem(new AnalyticsGraphError(403, 368), "insights"), {
    issue: "temporary",
    health: "request_blocked",
  });
});
