import connector from "./tool-packages/hot-profiles-connector.zip?url&inline";
import downloader from "./tool-packages/Mousefy-Downloader-3.0.8.zip?url&inline";

const packages = {
  connector: { archive: connector, filename: "hot-profiles-connector.zip" },
  downloader: { archive: downloader, filename: "Mousefy-Downloader-3.0.8.zip" },
};

export function toolPackageResponse(tool: keyof typeof packages) {
  const { archive, filename } = packages[tool];
  const body = Buffer.from(archive.slice(archive.indexOf(",") + 1), "base64");
  return new Response(body, {
    headers: {
      "Cache-Control": "private, no-store",
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
