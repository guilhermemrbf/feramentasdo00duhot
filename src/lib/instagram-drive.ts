export const driveMediaPrefix = "drive/";
export const driveVideoMaxBytes = 50_000_000;
export const driveFileLimit = 1000;

export function driveFolderId(input: string): string | null {
  try {
    const url = new URL(input.trim());
    if (url.origin !== "https://drive.google.com" || url.username || url.password) return null;
    return /^\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,120})\/?$/.exec(url.pathname)?.[1] ?? null;
  } catch {
    return null;
  }
}

export const drivePublishMessages = {
  drive_unavailable:
    "O arquivo do Google Drive está indisponível. Confira a pasta e o acesso de leitura.",
  drive_file_not_found:
    "O Google Drive não encontrou o arquivo ou a integração perdeu acesso a ele. Confira se o arquivo existe e se a pasta continua compartilhada com o e-mail da integração.",
  drive_file_moved:
    "O arquivo não apareceu na pasta vinculada. Confira a localização do arquivo original no Google Drive.",
  drive_folder_access:
    "A integração não conseguiu ler a pasta vinculada. No Google Drive, confira se ela está compartilhada como Leitor com o e-mail da integração.",
  drive_download_denied:
    "O Google Drive bloqueou o download para a integração. Confira as permissões de compartilhamento e download da pasta e do arquivo.",
  drive_rate_limit:
    "O Google Drive atingiu um limite temporário de acesso aos arquivos. Aguarde e verifique o acesso na biblioteca antes de reagendar.",
  drive_changed: "O arquivo mudou no Google Drive. Atualize a biblioteca e refaça o agendamento.",
  drive_transfer:
    "Não foi possível preparar o arquivo do Google Drive para publicar. Revise o arquivo e tente novamente.",
};
export type DrivePublishErrorCode = keyof typeof drivePublishMessages;

export function drivePublishMessage(code: string | null) {
  if (code && Object.hasOwn(drivePublishMessages, code))
    return drivePublishMessages[code as DrivePublishErrorCode];
}

export class DrivePublishError extends Error {
  readonly code: DrivePublishErrorCode;

  constructor(code: DrivePublishErrorCode) {
    super(drivePublishMessages[code]);
    this.code = code;
  }
}
