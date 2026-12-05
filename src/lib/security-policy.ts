export function allowsRequestOrigin(origin: string | null, expected: string) {
  return origin === null || origin === expected;
}

export function isPublicSupabaseKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
    return payload.role === "anon";
  } catch {
    return false;
  }
}

export function isSensitivePath(pathname: string) {
  let path = pathname;
  for (let round = 0; round < 3; round++) {
    if (!path.includes("%")) break;
    try {
      const decoded = decodeURIComponent(path);
      if (decoded === path) break;
      path = decoded;
    } catch {
      return true;
    }
  }
  return path.split(/[\\/]/).some((part) =>
    /^(?:\.env(?:[.-].*)?|\.git|\.npmrc|\.netrc|\.htpasswd|\.ssh)$/i.test(part),
  );
}
