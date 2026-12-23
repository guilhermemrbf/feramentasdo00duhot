export function validMcpDashboardOrigin(request: Request, issuer: string) {
  const origin = request.headers.get("origin");
  if (!origin || new URL(request.url).origin !== origin) return false;
  return origin === issuer ||
    (issuer === "https://mausehot.vercel.app" && origin === "https://mousefy.online");
}
