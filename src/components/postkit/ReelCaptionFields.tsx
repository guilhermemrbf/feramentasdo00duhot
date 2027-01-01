import { FileText, Hash } from "lucide-react";
import { captionWithHashtags, reelHashtags } from "@/lib/postkit-reel-batch";

export function ReelCaptionFields({
  network = "Instagram",
  caption,
  hashtags,
  onCaptionChange,
  onHashtagsChange,
}: {
  network?: string;
  caption: string;
  hashtags: string;
  onCaptionChange: (value: string) => void;
  onHashtagsChange: (value: string) => void;
}) {
  const tags = reelHashtags(hashtags);
  const limit = network === "YouTube" ? 5000 : 2200;
  const publishedText = captionWithHashtags(caption, hashtags);

  return (
    <>
      <div className="grid gap-3 lg:grid-cols-2">
        <label className="min-w-0 rounded-xl border border-border bg-card p-3">
          <span className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="size-4 text-brand-red" aria-hidden /> Legenda (opcional)
          </span>
          <span className="mt-1 block text-xs text-muted-foreground">
            Esta legenda será adicionada a todos os {network === "Instagram" ? "Reels" : "vídeos"}{" "}
            desta programação.
          </span>
          <textarea
            className="field mt-2 min-h-24"
            value={caption}
            maxLength={limit}
            placeholder="Ex.: Veja como montar um look para o dia a dia."
            onChange={(event) => onCaptionChange(event.target.value)}
          />
        </label>
        <div className="min-w-0 rounded-xl border border-border bg-card p-3">
          <label className="block">
            <span className="flex items-center gap-2 text-sm font-semibold">
              <Hash className="size-4 text-brand-red" aria-hidden /> Hashtags (opcional)
            </span>
            <span className="mt-1 block text-xs text-muted-foreground">
              As mesmas hashtags entram no fim da legenda de todos os{" "}
              {network === "Instagram" ? "Reels" : "vídeos"}.
            </span>
            <textarea
              className="field mt-2 min-h-24"
              value={hashtags}
              maxLength={limit}
              placeholder="Ex.: #moda, #lookdodia"
              onChange={(event) => onHashtagsChange(event.target.value)}
            />
          </label>
          {tags.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Hashtags incluídas">
              {tags.map((tag, index) => (
                <li
                  key={index}
                  className="max-w-full break-all rounded-full bg-primary/15 px-2.5 py-1 text-xs text-foreground"
                >
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {publishedText && (
        <div className="rounded-xl border border-border bg-background/70 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold">Como aparece no {network}</p>
            <p
              className={`text-xs tabular-nums ${publishedText.length > limit ? "text-amber-200" : "text-muted-foreground"}`}
            >
              {publishedText.length.toLocaleString("pt-BR")} de {limit.toLocaleString("pt-BR")} caracteres
            </p>
          </div>
          <p className="mt-2 whitespace-pre-wrap break-words text-sm text-muted-foreground">
            {publishedText}
          </p>
        </div>
      )}
    </>
  );
}
