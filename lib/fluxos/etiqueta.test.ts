import { describe, expect, it } from "vitest";

import { gatilhoQueCasa } from "./casar";
import { contasQueEsperamEtiqueta } from "./etiqueta";

const fluxo = (gatilhos: object[]) => ({
  publicado: { nome: "F", gatilhos, nos: [{ id: "n", tipo: "agente_ia" }], ligacoes: [{ de: "g1", porta: "saida", para: "n" }] },
});
const g = (extra: object) => ({ id: "g1", tipo: "etiqueta_adicionada", palavras: [], modo: "qualquer", resposta_publica: [], mapeamento: [], ...extra });
const ev = (etiquetas: string[]) => ({ tipo: "etiqueta_adicionada" as const, texto: "", midiaId: null, produto: null, aoVivo: false, etiquetas });

describe("gatilho Etiqueta adicionada", () => {
  it("casa a etiqueta escolhida sem diferença de acento ou maiúscula", () => {
    expect(gatilhoQueCasa({ gatilhos: [g({ etiqueta: "Cliente VIP" }) as never] }, ev(["cliente vip"]))).not.toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [g({ etiqueta: "Pagão" }) as never] }, ev(["pagao"]))).not.toBeNull();
  });
  it("não casa outra etiqueta", () => {
    expect(gatilhoQueCasa({ gatilhos: [g({ etiqueta: "vip" }) as never] }, ev(["lead"]))).toBeNull();
  });
  it("sem etiqueta escolhida, casa qualquer uma", () => {
    expect(gatilhoQueCasa({ gatilhos: [g({}) as never] }, ev(["lead"]))).not.toBeNull();
  });
  it("não casa um evento de outro tipo", () => {
    expect(gatilhoQueCasa({ gatilhos: [g({}) as never] }, { tipo: "dm", texto: "oi", midiaId: null, produto: null, aoVivo: false })).toBeNull();
  });
});

describe("contasQueEsperamEtiqueta", () => {
  it("devolve só os números cujo gatilho espera a etiqueta, sem repetir", () => {
    const fluxos = [fluxo([g({ etiqueta: "vip", conta: "s1" })]), fluxo([g({ etiqueta: "vip", conta: "s1" })]), fluxo([g({ etiqueta: "outra", conta: "s2" })])];
    expect(contasQueEsperamEtiqueta(fluxos as never, ["VIP"])).toEqual(["s1"]);
  });
  it("ignora gatilho sem número e fluxo corrompido", () => {
    expect(contasQueEsperamEtiqueta([fluxo([g({ etiqueta: "vip" })]), { publicado: { lixo: true } }] as never, ["vip"])).toEqual([]);
  });
});
