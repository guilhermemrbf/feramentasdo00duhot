import { createFileRoute } from "@tanstack/react-router";
import { LaunchPage } from "@/components/access/LaunchPage";
import { publicPageHead } from "@/lib/public-seo";
import { siteOrigin } from "@/lib/site-origin";

export const Route = createFileRoute("/")({
  head: () => publicPageHead("/", siteOrigin),
  component: LaunchPage,
});
