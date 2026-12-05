import { createStart, createMiddleware, createCsrfMiddleware } from "@tanstack/react-start";

import { allowsRequestOrigin } from "./lib/security-policy";
import { renderErrorPage } from "./lib/error-page";
import { attachSupabaseAuth } from "@/integrations/supabase/auth-attacher";

const errorMiddleware = createMiddleware().server(async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (error != null && typeof error === "object" && "statusCode" in error) {
      throw error;
    }
    console.error("[Mousefy] Request failed", error instanceof Error ? error.name : "UnknownError");
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
});

const browserOrigin = createMiddleware().server(async ({ request, handlerType, next }) => {
  if (handlerType === "serverFn" &&
      !allowsRequestOrigin(request.headers.get("origin"), new URL(request.url).origin))
    return new Response(null, { status: 403, headers: { "cache-control": "no-store" } });
  return next();
});
const csrf = createCsrfMiddleware({ filter: (context) => context.handlerType === "serverFn" });

export const startInstance = createStart(() => ({
  functionMiddleware: [attachSupabaseAuth],
  requestMiddleware: [errorMiddleware, browserOrigin, csrf],
}));
