import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ConversationPreview, type PreviewData } from "./conversation-preview";

const base: PreviewData = { username: "dabi", keyword: "LINK", dmEnabled: true, replyFormat: "TEXT", replyMessage: "Aqui está", linkUrl: "https://x.com/a", buttonTitle: "", publicReplyEnabled: false, publicReplyMessage: "" };
const html = (p: Partial<PreviewData>) => renderToStaticMarkup(ConversationPreview({ d: { ...base, ...p } }));

describe("ConversationPreview (fiel ao worker)", () => {
  it("DM em texto = mensagem + espaço + link, sem botão", () => {
    const h = html({});
    expect(h).toContain("Aqui está https://x.com/a");
    expect(h).not.toContain("pv-card");
  });
  it("formato botão: título = mensagem, botão com texto padrão quando vazio", () => {
    const h = html({ replyFormat: "BUTTON" });
    expect(h).toContain("pv-card"); expect(h).toContain("Acessar"); expect(h).toContain("https://x.com/a");
  });
  it("resposta pública só aparece se ligada; com DM ligada avisa que espera a confirmação da DM", () => {
    expect(html({})).not.toContain("pv-reply");
    const h = html({ publicReplyEnabled: true, publicReplyMessage: "Te enviei!" });
    expect(h).toContain("Te enviei!"); expect(h).toContain("depois que a mensagem privada");
    expect(html({ publicReplyEnabled: true, publicReplyMessage: "Oi", dmEnabled: false })).not.toContain("depois que a mensagem privada");
  });
  it("sem DM não mostra o bloco do direct; sem nenhuma ação orienta ativar", () => {
    expect(html({ dmEnabled: false, publicReplyEnabled: true, publicReplyMessage: "Oi" })).not.toContain("No direct");
    expect(html({ dmEnabled: false })).toContain("Ative a mensagem privada");
  });
  it("não simula respostas da pessoa nem vários passos", () => {
    const h = html({ publicReplyEnabled: true, publicReplyMessage: "ok" });
    expect((h.match(/pv-bubble/g) ?? []).length).toBe(1);
  });
  it("escapa HTML digitado", () => { expect(html({ replyMessage: "<script>x</script>" })).not.toContain("<script>"); });
});
