import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PhonePreview, type PreviewData, type PreviewTab } from "./phone-preview";

const base: PreviewData = { username: "dabi", mediaType: "Foto", caption: "Legenda do post", keyword: "LINK", dmEnabled: true, replyFormat: "TEXT", replyMessage: "Aqui está", linkUrl: "https://x.com/a", buttonTitle: "", publicReplyEnabled: false, publicReplyMessage: "" };
const html = (tab: PreviewTab, p: Partial<PreviewData> = {}) => renderToStaticMarkup(PhonePreview({ d: { ...base, ...p }, tab }));

describe("PhonePreview (fiel ao worker)", () => {
  it("DM em texto = mensagem + espaço + link, sem cartão", () => {
    const h = html("dm");
    expect(h).toContain("Aqui está https://x.com/a");
    expect(h).not.toContain("ph-card");
  });
  it("formato botão: título = mensagem e botão com texto padrão quando vazio", () => {
    const h = html("dm", { replyFormat: "BUTTON" });
    expect(h).toContain("ph-card"); expect(h).toContain("Acessar"); expect(h).toContain("https://x.com/a");
  });
  it("comentário contém a palavra-chave; resposta pública só se ligada e avisa que espera a DM", () => {
    expect(html("comments")).toContain("Quero! LINK");
    expect(html("comments")).not.toContain("ph-comment reply");
    const h = html("comments", { publicReplyEnabled: true, publicReplyMessage: "Te enviei!" });
    expect(h).toContain("Te enviei!"); expect(h).toContain("depois que a mensagem privada");
    expect(html("comments", { publicReplyEnabled: true, publicReplyMessage: "Oi", dmEnabled: false })).not.toContain("depois que a mensagem privada");
  });
  it("DM desligada é informada; a publicação mostra legenda e avisa que a imagem não aparece", () => {
    expect(html("dm", { dmEnabled: false })).toContain("desligada");
    const h = html("post");
    expect(h).toContain("Legenda do post"); expect(h).toContain("A imagem não aparece na prévia");
  });
  it("não simula respostas da pessoa nem vários passos: exatamente uma mensagem do direct", () => {
    expect((html("dm", { publicReplyEnabled: true, publicReplyMessage: "ok" }).match(/ph-bubble/g) ?? []).length).toBe(1);
  });
  it("abas acessíveis: a aba ativa tem aria-selected", () => {
    const h = html("comments");
    expect(h).toMatch(/id="ph-tab-comments"[^>]*aria-selected="true"/); expect(h).toMatch(/id="ph-tab-dm"[^>]*aria-selected="false"/);
  });
  it("escapa HTML digitado", () => { expect(html("dm", { replyMessage: "<script>x</script>" })).not.toContain("<script>"); });
});
