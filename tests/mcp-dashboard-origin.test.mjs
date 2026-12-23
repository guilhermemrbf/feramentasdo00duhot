import test from "node:test";
import assert from "node:assert/strict";
import { validMcpDashboardOrigin } from "../src/lib/mcp-dashboard-origin.ts";
test("Painel MCP aceita apenas os domínios da operação com requisição de mesma origem", () => {
  const old = "https://mausehot.vercel.app", site = "https://mousefy.online";
  const valid = (host, origin) => validMcpDashboardOrigin(new Request(host + "/oauth/decision", {
    headers: origin ? { origin } : {},
  }), old);
  assert.ok(valid(old,old));
  assert.ok(valid(site,site));
  assert.equal(valid(site,old),false);
  assert.equal(valid(site,null),false);
  assert.equal(valid(site+".invalid",site+".invalid"),false);
});
