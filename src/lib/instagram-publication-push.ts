import { drivePublishMessage } from "./instagram-drive.ts";
import {
  formatInstagramRetryTime,
  instagramPublishFailureMessage,
} from "./instagram-publish-feedback.ts";

export type PublicationNoticeType =
  | "publish_done"
  | "publish_failed"
  | "publish_review"
  | "publish_rescheduled";

const labels = { reel: "Reel", story: "Story", image: "Foto", carousel: "Carrossel" };

export type PublicationNoticeDetails = {
  postId?: string;
  contentType?: keyof typeof labels;
  errorCode?: string | null;
  nextAttemptAt?: string;
  timezone?: string;
  retryAttempt?: number;
};

const failureDetails: Record<string, string> = {
  processing_expired:
    "O tempo de processamento expirou. Confira o vídeo na biblioteca antes de reagendar.",
  preparation_failed:
    "A preparação do conteúdo falhou. Confira a mídia e o histórico antes de reagendar.",
  signup_trial_expired: "O período de teste terminou. Confira o plano antes de reagendar.",
};

const reviewDetails: Record<string, string> = {
  container_already_published: "O Instagram informou que o conteúdo já foi publicado.",
  publish_interrupted: "A confirmação da publicação foi interrompida.",
  worker_lease_expired: "A confirmação da publicação foi interrompida.",
};

function failureDetail(code: string) {
  const drive = drivePublishMessage(code);
  if (drive) return drive;
  if (Object.hasOwn(failureDetails, code)) return failureDetails[code];
  return instagramPublishFailureMessage(code)
    ?? "A causa não foi identificada. Confira o histórico no Automatic Post.";
}

function reviewDetail(code: string) {
  if (Object.hasOwn(reviewDetails, code)) return reviewDetails[code];
  return instagramPublishFailureMessage(code) ?? "A publicação ficou sem confirmação.";
}

export function instagramPublicationPush(
  fallbackTag: string,
  account: string,
  type: PublicationNoticeType,
  details: PublicationNoticeDetails,
) {
  const { postId, contentType, errorCode = "" } = details;
  const id =
    postId && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(postId)
      ? postId.toLowerCase()
      : undefined;
  const label =
    contentType && Object.hasOwn(labels, contentType) ? labels[contentType] : "Publicação";
  const reference = id ? `${account} · ${label} #${id.slice(0, 8)}` : account;
  const tag = id ? `mousefy-ig-${id}` : fallbackTag;
  if (type === "publish_done") {
    return {
      title: label === "Reel" ? "Reel publicado" : "Publicação confirmada",
      body: `${reference} · Confirmação do Instagram. Veja no histórico do Automatic Post.`,
      tag,
      kind: "automatic_publication",
    };
  }
  if (type === "publish_rescheduled") {
    const time = formatInstagramRetryTime(details.nextAttemptAt, details.timezone);
    const attempt = Number.isSafeInteger(details.retryAttempt) && (details.retryAttempt ?? 0) > 0
      ? `Tentativa automática ${details.retryAttempt}`
      : "Próxima tentativa automática";
    return {
      title: time ? `${label} reagendado` : "Confira a fila do Automatic Post",
      body: time
        ? `${reference} · Limite temporário da Meta. ${attempt} em ${time}. Acompanhe na fila.`
        : `${reference} · Limite temporário da Meta. Confira a próxima tentativa na fila.`,
      tag,
      kind: "automatic_rescheduled",
    };
  }
  const review = type === "publish_review";
  return {
    title: review
      ? `${label} precisa de revisão`
      : errorCode === "meta_limit_retries_exhausted"
        ? `${label} com falha definitiva`
        : `${label} com falha`,
    body: review
      ? `${reference} · ${reviewDetail(errorCode ?? "")} Confira a conta no Instagram antes de tentar publicar novamente.`
      : `${reference} · ${failureDetail(errorCode ?? "")}`,
    tag,
    kind: id ? "automatic_publication" : "automatic_alert",
  };
}
