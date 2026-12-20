import { constants } from "node:fs";
import { access, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function firstExecutable(candidates) {
  for (const candidate of candidates.filter(Boolean)) {
    try {
      await access(candidate, process.platform === "win32" ? constants.F_OK : constants.X_OK);
      if ((await stat(candidate)).isFile()) return candidate;
    } catch {}
  }
  return null;
}

export function androidSdkDirectory() {
  const home = os.homedir();
  const defaultSdk = process.platform === "darwin"
    ? path.join(home, "Library", "Android", "sdk")
    : path.join(process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Android", "Sdk");
  return path.resolve(
    process.env.HOT_PROFILES_ANDROID_SDK ||
    process.env.ANDROID_HOME ||
    process.env.ANDROID_SDK_ROOT ||
    defaultSdk,
  );
}

export function androidSdkExecutable(directory, name) {
  const suffix = process.platform === "win32" ? ".exe" : "";
  return path.join(androidSdkDirectory(), directory, name + suffix);
}
