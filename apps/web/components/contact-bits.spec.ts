import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SubscriptionBadge, contactLabel, initials } from "./contact-bits";

describe("contatos: rótulos", () => {
  it("mostra o @ ou um texto neutro, e iniciais seguras", () => {
    expect(contactLabel("maria.silva")).toBe("@maria.silva");
    expect(contactLabel(null)).toBe("Usuário sem @");
    expect(initials("maria.silva")).toBe("MA");
    expect(initials("_")).toBe("?");
    expect(initials(null)).toBe("?");
  });
  it("só mostra Inscrito quando o estado é SUBSCRIBED; o padrão é Não inscrito", () => {
    expect(renderToStaticMarkup(createElement(SubscriptionBadge, { s: "NOT_SUBSCRIBED" }))).toContain("Não inscrito");
    expect(renderToStaticMarkup(createElement(SubscriptionBadge, { s: "NOT_SUBSCRIBED" }))).not.toContain(">Inscrito<");
    expect(renderToStaticMarkup(createElement(SubscriptionBadge, { s: "SUBSCRIBED" }))).toContain(">Inscrito<");
  });
});
