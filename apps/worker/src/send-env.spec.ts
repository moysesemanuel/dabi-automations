import { describe, it, expect } from "vitest";
import { workerSendEnv } from "./send-env";

const F = (o: Record<string, string> = {}) => ({ INSTAGRAM_SEND_ENABLED: "false", INSTAGRAM_MANUAL_SEND_ENABLED: "false", INSTAGRAM_AUTO_DM_ENABLED: "false", INSTAGRAM_PUBLIC_REPLY_ENABLED: "false", INSTAGRAM_RESUME_PENDING_ENABLED: "false", ...o }) as any;

describe("controles de envio do worker", () => {
  it("sem nenhuma variável, tudo fica desligado", () => {
    const { controls, env } = workerSendEnv({});
    expect(controls).toEqual({ global: false, manual: false, autoDm: false, publicReply: false, resume: false });
    expect(env).toEqual({ sendEnabled: false, resumeEnabled: false, publicReplyEnabled: false });
  });
  it("envio manual ligado NÃO liga DM automática, resposta pública nem retomada", () => {
    const { controls, env } = workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_MANUAL_SEND_ENABLED: "true" }));
    expect(controls.manual).toBe(true);
    expect(env).toEqual({ sendEnabled: false, resumeEnabled: false, publicReplyEnabled: false });
  });
  it("configuração escolhida (geral+manual ligados, automáticos desligados)", () => {
    const { controls } = workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_MANUAL_SEND_ENABLED: "true" }));
    expect(controls).toEqual({ global: true, manual: true, autoDm: false, publicReply: false, resume: false });
  });
  it("trava geral desligada bloqueia tudo, mesmo com os outros controles ligados", () => {
    const { controls, env } = workerSendEnv(F({ INSTAGRAM_MANUAL_SEND_ENABLED: "true", INSTAGRAM_AUTO_DM_ENABLED: "true", INSTAGRAM_PUBLIC_REPLY_ENABLED: "true", INSTAGRAM_RESUME_PENDING_ENABLED: "true" }));
    expect(controls).toEqual({ global: false, manual: false, autoDm: false, publicReply: false, resume: false });
    expect(env.sendEnabled || env.publicReplyEnabled || env.resumeEnabled).toBe(false);
  });
  it("cada automático exige o seu próprio controle", () => {
    expect(workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_AUTO_DM_ENABLED: "true" })).controls).toMatchObject({ autoDm: true, manual: false, publicReply: false });
    expect(workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_PUBLIC_REPLY_ENABLED: "true" })).controls).toMatchObject({ publicReply: true, autoDm: false, manual: false });
  });
  it("retomada exige trava geral, DM automática e o próprio controle", () => {
    expect(workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_RESUME_PENDING_ENABLED: "true" })).controls.resume).toBe(false);
    expect(workerSendEnv(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_AUTO_DM_ENABLED: "true", INSTAGRAM_RESUME_PENDING_ENABLED: "true" })).controls.resume).toBe(true);
  });
});
