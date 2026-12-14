import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/telegram-downloader")({
  beforeLoad: () => {
    throw redirect({ to: "/telegram-sync", statusCode: 308 });
  },
});
