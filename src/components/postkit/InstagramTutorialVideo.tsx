import { CirclePlay } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const tutorials = {
  "app-meta": {
    title: "Cadastre seu app da Meta",
    description: "Acompanhe a criação do aplicativo, as permissões e o cadastro na Mousefy.",
    duration: "2 min 46 s",
  },
  instagram: {
    title: "Conecte seu Instagram",
    description: "Veja como autorizar o perfil certo e conferir a conexão na Mousefy.",
    duration: "1 min 58 s",
  },
  drive: {
    title: "Importe seus Reels do Google Drive",
    description: "Aprenda a vincular uma pasta e trazer os vídeos para a biblioteca da conta.",
    duration: "1 min 43 s",
  },
};

export function InstagramTutorialVideo({ topic }: { topic: keyof typeof tutorials }) {
  const { title, description, duration } = tutorials[topic];
  const src = `/tutorial-meta/videos/${topic}.mp4`;

  return (
    <Dialog>
      <div className="my-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-primary/30 bg-primary/5 p-4 sm:p-5">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold text-muted-foreground">Vídeo · {duration}</p>
          <h3 className="mt-1 text-base font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{description}</p>
        </div>
        <DialogTrigger asChild>
          <button
            type="button"
            aria-label={`Ver tutorial — ${title}`}
            className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-base font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring sm:w-auto"
          >
            <CirclePlay className="size-6" aria-hidden /> Ver tutorial
          </button>
        </DialogTrigger>
      </div>
      <DialogContent className="max-h-[95dvh] w-[96vw] max-w-5xl gap-3 overflow-y-auto rounded-xl p-3 sm:p-5">
        <DialogTitle className="pr-9 text-left">{title}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        <video
          className="aspect-video max-h-[72dvh] w-full rounded-lg bg-black"
          aria-label={title}
          src={src}
          controls
          autoPlay
          playsInline
        />
        <a href={src} target="_blank" rel="noopener noreferrer" className="justify-self-start text-sm underline underline-offset-4">
          Abrir vídeo em outra aba
        </a>
      </DialogContent>
    </Dialog>
  );
}
