import { validateStoryStickers, withStoryBatchLink } from "./instagram-story-layout.ts";

export const storyProgramDailyLimit = 10;

export function storyProgramInput(times: string[], url: string) {
  if (
    !times.length ||
    times.length > storyProgramDailyLimit ||
    times.some((time) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
  )
    throw new Error("Defina um horário válido para cada Story do dia.");
  if (new Set(times).size !== times.length)
    throw new Error("Escolha horários diferentes para os Stories do mesmo dia.");
  const link = validateStoryStickers(withStoryBatchLink({}, url)).link?.value ?? null;
  return { times: [...times].sort(), link, mode: link ? "reminder" : "automatic" };
}
