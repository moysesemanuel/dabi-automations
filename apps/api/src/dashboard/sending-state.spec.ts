import { describe, it, expect } from "vitest";
import { sendingState } from "./dashboard.controller";

const F = (o: Record<string, string> = {}) => ({ INSTAGRAM_SEND_ENABLED: "false", INSTAGRAM_MANUAL_SEND_ENABLED: "false", INSTAGRAM_AUTO_DM_ENABLED: "false", INSTAGRAM_PUBLIC_REPLY_ENABLED: "false", ...o }) as any;

describe("estado de envio informado pelo endpoint de visão geral", () => {
  it("padrão (nada configurado): tudo desligado", () => {
    expect(sendingState({})).toEqual({ global: false, manualReplies: false, directMessages: false, publicReplies: false });
  });
  it("manual habilitado não habilita DMs automáticas nem respostas públicas", () => {
    expect(sendingState(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_MANUAL_SEND_ENABLED: "true" }))).toEqual({ global: true, manualReplies: true, directMessages: false, publicReplies: false });
  });
  it("trava geral desligada: nada fica efetivo", () => {
    expect(sendingState(F({ INSTAGRAM_MANUAL_SEND_ENABLED: "true", INSTAGRAM_AUTO_DM_ENABLED: "true", INSTAGRAM_PUBLIC_REPLY_ENABLED: "true" }))).toEqual({ global: false, manualReplies: false, directMessages: false, publicReplies: false });
  });
  it("automático ligado não habilita o manual, e vice-versa", () => {
    expect(sendingState(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_AUTO_DM_ENABLED: "true" }))).toMatchObject({ manualReplies: false, directMessages: true, publicReplies: false });
    expect(sendingState(F({ INSTAGRAM_SEND_ENABLED: "true", INSTAGRAM_PUBLIC_REPLY_ENABLED: "true" }))).toMatchObject({ manualReplies: false, directMessages: false, publicReplies: true });
  });
  it("não expõe valores de configuração além dos quatro estados", () => {
    expect(Object.keys(sendingState(F())).sort()).toEqual(["directMessages", "global", "manualReplies", "publicReplies"]);
  });
});
