export const INSTAGRAM_PROFESSIONAL_SETUP_URL =
  "https://www.instagram.com/accounts/convert_to_professional_account/";

const login = new URL("https://www.instagram.com/accounts/login/");
login.searchParams.set("next", new URL(INSTAGRAM_PROFESSIONAL_SETUP_URL).pathname);
export const INSTAGRAM_PREPARATION_LOGIN_URL = login.href;

export type InstagramConnectStep = 0 | 1 | 2 | 3 | 4;

const storageKey = (workspaceId: string) => `mousefy:instagram-connect-step:v2:${workspaceId}`;

export function readInstagramConnectStep(
  storage: Pick<Storage, "getItem"> | undefined,
  workspaceId: string,
): InstagramConnectStep {
  try {
    const value = (storage ?? window.localStorage).getItem(storageKey(workspaceId));
    switch (value) {
      case "1": return 1;
      case "2": return 2;
      case "3": return 3;
      case "4": return 4;
      default: return 0;
    }
  } catch {
    return 0;
  }
}

export function writeInstagramConnectStep(
  storage: Pick<Storage, "setItem"> | undefined,
  workspaceId: string,
  step: InstagramConnectStep,
) {
  try {
    (storage ?? window.localStorage).setItem(storageKey(workspaceId), String(step));
  } catch {
    // O progresso desta sessão continua no assistente.
  }
}
