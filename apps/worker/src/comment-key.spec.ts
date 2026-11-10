import { describe, it, expect } from "vitest";
import { CommentKeyUnavailableError, commentKeyForWrite, commentKeyVersion, commentKeysForLookup, loadCommentKeyRing, matchesComment } from "@dabi/config";

const K1 = "k1-0123456789abcdef0123456789abcdef", K2 = "k2-0123456789abcdef0123456789abcdef";
const ring = (over: Record<string, string> = {}) => loadCommentKeyRing({ COMMENT_ID_HMAC_KEYS: `v1:${K1}`, COMMENT_ID_HMAC_ACTIVE: "v1", ...over });

describe("HMAC de identificador de comentário (preparação, ainda não ligado a nada)", () => {
  it("vetor de teste fixo (calculado de forma independente em Python): o formato do token é estável", () => {
    expect(commentKeyForWrite(ring(), "17900000000000001")).toBe("v1.woh1BWyxw7nS4xZYPVPN-Q6xNme5pk4qFNu-ASXrs38");
    expect(commentKeyForWrite(ring(), "18012345678901234")).toBe("v1.B9QgberQ8WRxcmB_hK7zRO1IZcPTA9kk8uQNLRhzo90");
  });
  it("é determinístico, não contém o ID em claro e distingue comentários", () => {
    const a = commentKeyForWrite(ring(), "17900000000000001");
    expect(commentKeyForWrite(ring(), "17900000000000001")).toBe(a);
    expect(a).not.toContain("17900000000000001");
    expect(commentKeyForWrite(ring(), "17900000000000002")).not.toBe(a);
    expect(commentKeyVersion(a)).toBe("v1");
  });
  it("chaves diferentes dão tokens diferentes para o mesmo comentário (a chave é o segredo)", () => {
    const r2 = loadCommentKeyRing({ COMMENT_ID_HMAC_KEYS: `v1:${K2}`, COMMENT_ID_HMAC_ACTIVE: "v1" });
    expect(commentKeyForWrite(r2, "17900000000000001")).not.toBe(commentKeyForWrite(ring(), "17900000000000001"));
  });

  describe("rotação", () => {
    const rot = () => loadCommentKeyRing({ COMMENT_ID_HMAC_KEYS: `v1:${K1},v2:${K2}`, COMMENT_ID_HMAC_ACTIVE: "v2" });
    it("grava com a versão ativa e consulta com TODAS: a proteção gravada com v1 continua valendo depois de v2 virar ativa", () => {
      const antigo = commentKeyForWrite(ring(), "c1"); // gravado quando v1 era a ativa
      const r = rot();
      expect(commentKeyVersion(commentKeyForWrite(r, "c1"))).toBe("v2");
      expect(commentKeysForLookup(r, "c1")).toContain(antigo);
      expect(commentKeysForLookup(r, "c1").map(commentKeyVersion)).toEqual(["v2", "v1"]);
      expect(matchesComment(r, antigo, "c1")).toBe(true);
      expect(matchesComment(r, antigo, "c2")).toBe(false);
    });
    it("se a versão antiga for REMOVIDA do chaveiro cedo demais, o token antigo deixa de casar (por isso a v1 fica no chaveiro por todo o TTL do tombstone + margem)", () => {
      const antigo = commentKeyForWrite(ring(), "c1");
      const semV1 = loadCommentKeyRing({ COMMENT_ID_HMAC_KEYS: `v2:${K2}`, COMMENT_ID_HMAC_ACTIVE: "v2" });
      expect(matchesComment(semV1, antigo, "c1")).toBe(false);
    });
  });

  describe("fail-closed: a ausência da chave NUNCA desativa a proteção em silêncio", () => {
    const bad = (src: any, others: string[] = []) => () => loadCommentKeyRing(src, others);
    it("sem chaveiro, vazio, sem versão ativa ou ativa inexistente: lança", () => {
      expect(bad({})).toThrow(CommentKeyUnavailableError);
      expect(bad({ COMMENT_ID_HMAC_KEYS: "  ", COMMENT_ID_HMAC_ACTIVE: "v1" })).toThrow(/ausente/);
      expect(bad({ COMMENT_ID_HMAC_KEYS: `v1:${K1}` })).toThrow(/ACTIVE ausente/);
      expect(bad({ COMMENT_ID_HMAC_KEYS: `v1:${K1}`, COMMENT_ID_HMAC_ACTIVE: "v2" })).toThrow(/não existe/);
    });
    it("chave curta, formato inválido, versão repetida ou chaves idênticas: lança", () => {
      expect(bad({ COMMENT_ID_HMAC_KEYS: "v1:curta", COMMENT_ID_HMAC_ACTIVE: "v1" })).toThrow(/curta/);
      expect(bad({ COMMENT_ID_HMAC_KEYS: `${K1}`, COMMENT_ID_HMAC_ACTIVE: "v1" })).toThrow(/formato/);
      expect(bad({ COMMENT_ID_HMAC_KEYS: `v1:${K1},v1:${K2}`, COMMENT_ID_HMAC_ACTIVE: "v1" })).toThrow(/repetida/);
      expect(bad({ COMMENT_ID_HMAC_KEYS: `v1:${K1},v2:${K1}`, COMMENT_ID_HMAC_ACTIVE: "v1" })).toThrow(/idênticas/);
    });
    it("a chave não pode ser igual a outro segredo da aplicação", () => {
      expect(bad({ COMMENT_ID_HMAC_KEYS: `v1:${K1}`, COMMENT_ID_HMAC_ACTIVE: "v1" }, ["x".repeat(40), K1])).toThrow(/independente/);
    });
    it("comentário vazio não gera token (não existe um token 'neutro')", () => { expect(() => commentKeyForWrite(ring(), "")).toThrow(CommentKeyUnavailableError); });
    it("nenhuma função devolve o ID em claro como alternativa", () => {
      for (const t of [commentKeyForWrite(ring(), "abc"), ...commentKeysForLookup(ring(), "abc")]) expect(commentKeyVersion(t)).toBe("v1");
    });
  });

  it("o erro não vaza a chave", () => {
    try { loadCommentKeyRing({ COMMENT_ID_HMAC_KEYS: `v1:${K1},v1:${K2}`, COMMENT_ID_HMAC_ACTIVE: "v1" }); } catch (e) { expect(String((e as Error).message)).not.toContain(K1); expect(String((e as Error).message)).not.toContain(K2); }
  });
});
