import { describe, expect, it } from "vitest";

import { gatilhoQueCasa } from "./casar";
import { algumFluxoEsperaEtiqueta } from "./etiqueta";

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

describe("algumFluxoEsperaEtiqueta", () => {
  it("é livre: acha o fluxo pela etiqueta, com ou sem número no gatilho", () => {
    expect(algumFluxoEsperaEtiqueta([fluxo([g({ etiqueta: "vip" })])] as never, ["VIP"])).toBe(true);
    expect(algumFluxoEsperaEtiqueta([fluxo([g({ etiqueta: "vip", conta: "s1" })])] as never, ["vip"])).toBe(true);
  });
  it("não acha quando a etiqueta é outra, e ignora fluxo corrompido", () => {
    expect(algumFluxoEsperaEtiqueta([fluxo([g({ etiqueta: "outra" })]), { publicado: { lixo: true } }] as never, ["vip"])).toBe(false);
  });
});
