import { describe, expect, it } from "vitest";
import { timeAgo } from "./format";

const now = Date.parse("2026-11-10T12:00:00Z");
describe("timeAgo", () => {
  it("minutos, horas e dias em pt-BR", () => {
    expect(timeAgo("2026-11-10T11:30:00Z", now)).toBe("há 30 minutos");
    expect(timeAgo("2026-11-10T02:00:00Z", now)).toBe("há 10 horas");
    expect(timeAgo("2026-11-07T12:00:00Z", now)).toBe("há 3 dias");
  });
  it("muito recente vira 'agora há pouco'; futuro e inválido não quebram", () => {
    expect(timeAgo("2026-11-10T11:59:40Z", now)).toBe("agora há pouco");
    expect(timeAgo("2026-12-01T00:00:00Z", now)).toMatch(/2026/);
    expect(() => timeAgo("lixo", now)).not.toThrow();
  });
});
