import { createHmac } from "node:crypto";

import { describe, expect, it } from "vitest";

import { credencialValida, gerarCredenciais, lerCorpo, REGRAS_PADRAO } from "./entrega";
import { mapearCorpo } from "./mapear";

describe("credencialValida", () => {
  const segredo = "whsec_abc";
  const corpo = '{"a":1}';
  const assinar = (s: string, c: string) => createHmac("sha256", s).update(c).digest("hex");

  it("aceita a assinatura HMAC do corpo bruto, com ou sem o prefixo sha256=", () => {
    expect(credencialValida(corpo, { assinatura: assinar(segredo, corpo), autorizacao: null }, segredo)).toBe(true);
    expect(credencialValida(corpo, { assinatura: `sha256=${assinar(segredo, corpo)}`, autorizacao: null }, segredo)).toBe(true);
  });
  it("aceita o segredo como Bearer", () => {
    expect(credencialValida(corpo, { assinatura: null, autorizacao: `Bearer ${segredo}` }, segredo)).toBe(true);
  });
  it("recusa assinatura de outro corpo, segredo errado, ausência e segredo desconhecido", () => {
    expect(credencialValida(corpo, { assinatura: assinar(segredo, "{}"), autorizacao: null }, segredo)).toBe(false);
    expect(credencialValida(corpo, { assinatura: null, autorizacao: "Bearer errado" }, segredo)).toBe(false);
    expect(credencialValida(corpo, { assinatura: null, autorizacao: null }, segredo)).toBe(false);
    expect(credencialValida(corpo, { assinatura: assinar("x", corpo), autorizacao: null }, null)).toBe(false);
  });
});

describe("lerCorpo", () => {
  it("lê JSON e formulário; recusa vazio e JSON quebrado", () => {
    expect(lerCorpo('{"a":1}', "application/json")).toEqual({ ok: true, corpo: { a: 1 } });
    expect(lerCorpo("a=1&b=dois", "application/x-www-form-urlencoded; charset=utf-8")).toEqual({ ok: true, corpo: { a: "1", b: "dois" } });
    expect(lerCorpo("  ", null)).toEqual({ ok: false, motivo: "corpo_vazio" });
    expect(lerCorpo("{", "application/json")).toEqual({ ok: false, motivo: "json_invalido" });
  });
});

describe("gerarCredenciais", () => {
  it("gera token e segredo diferentes a cada vez, com o prefixo do segredo", () => {
    const a = gerarCredenciais();
    const b = gerarCredenciais();
    expect(a.token).not.toBe(b.token);
    expect(a.segredo.startsWith("whsec_")).toBe(true);
    expect(a.token.length).toBeGreaterThanOrEqual(30);
  });
});

describe("REGRAS_PADRAO", () => {
  it("acha o telefone, o nome e o e-mail em formatos diferentes, padronizando o telefone", () => {
    const a = mapearCorpo({ cliente: { nome: "Ana", telefone: "(65) 99241-0490" }, email: "ANA@X.COM" }, REGRAS_PADRAO);
    expect(a.valores).toEqual({ telefone: "65992410490", nome: "Ana", email: "ana@x.com" });
    const b = mapearCorpo({ buyer: { phone: "+55 65 99241-0490", name: "Bia" } }, REGRAS_PADRAO);
    expect(b.valores).toMatchObject({ telefone: "5565992410490", nome: "Bia" });
  });
});
