import { useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import "./hero-video.css";

export function HeroVideo() {
  const ref = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  async function watch() {
    const video = ref.current;
    if (!video) return;
    setFailed(false);
    setStarted(true);
    if (video.error) video.load();
    video.muted = false;
    try {
      await video.play();
    } catch {
      if (video.paused && !video.ended) {
        setStarted(false);
        setFailed(true);
      }
    }
  }

  return (
    <div className="mf-vsl">
      <video
        ref={ref}
        aria-label="Conheça a Mousefy em 1 minuto e 50 segundos"
        playsInline
        preload="none"
        controls={started}
        poster="/brand/mousefy-v8.webp"
        src="/brand/mousefy-v8.mp4"
        onEnded={() => setStarted(false)}
        onError={() => {
          setStarted(false);
          setFailed(true);
        }}
      />
      {!started && (
        <button type="button" onClick={watch}>
          <span>
            <Volume2 size={19} aria-hidden="true" />
            {failed ? "Tentar novamente" : "Assistir com som"}
          </span>
          <small>{failed ? "Não foi possível abrir o vídeo" : "1 min 50 s"}</small>
        </button>
      )}
    </div>
  );
}
