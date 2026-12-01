import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { indexablePage, productionOrigin, robotsText, sitemapXml } from "./lib/public-seo";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!body.includes('"unhandled":true') || !body.includes('"message":"HTTPError"')) {
    return response;
  }

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    const { origin, pathname } = new URL(request.url);
    const canonicalOrigin = process.env.APP_BASE_URL?.replace(/\/$/, "") || productionOrigin;
    const production =
      origin === canonicalOrigin &&
      (!process.env.VERCEL_ENV || process.env.VERCEL_ENV === "production");
    try {
      if (request.method === "GET" || request.method === "HEAD") {
        if (pathname === "/robots.txt") {
          return new Response(
            request.method === "HEAD" ? null : robotsText(production ? canonicalOrigin : null),
            {
              headers: { "content-type": "text/plain; charset=utf-8" },
            },
          );
        }
        if (pathname === "/sitemap.xml" && production) {
          return new Response(request.method === "HEAD" ? null : sitemapXml(canonicalOrigin), {
            headers: { "content-type": "application/xml; charset=utf-8" },
          });
        }
      }
      const handler = await getServerEntry();
      const response = await normalizeCatastrophicSsrResponse(
        await handler.fetch(request, env, ctx),
      );
      if (
        (!production || !indexablePage(pathname) || response.status !== 200) &&
        (response.headers.get("content-type")?.includes("text/html") ||
          pathname.startsWith("/api/"))
      ) {
        const headers = new Headers(response.headers);
        headers.set("x-robots-tag", "noindex");
        return new Response(response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      }
      return response;
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex" },
      });
    }
  },
};
