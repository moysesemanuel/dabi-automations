import { sendControls, type Env } from "@dabi/config";

type Src = Parameters<typeof sendControls>[0];

/** Flags de envio do worker. DM automática e resposta pública dependem da trava geral e do controle próprio; o envio manual da caixa de entrada não entra aqui. */
export function workerSendEnv(e: Src) {
  const c = sendControls(e);
  return { controls: c, env: { sendEnabled: c.autoDm, resumeEnabled: c.resume, publicReplyEnabled: c.publicReply } };
}
export type { Env };
