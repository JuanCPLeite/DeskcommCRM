import { describe, expect, it } from "vitest";

import { nomesDosCamposPersonalizadosAlterados } from "@/app/api/v1/contacts/_handler";

import { gatilhoQueCasa, type EventoDoFluxo } from "./casar";
import { camposDoEvento, ORIGENS_EM_LOTE } from "./contato.handler";
import { algumFluxoEspera } from "./etiqueta";

const fluxo = (gatilhos: object[]) => ({
  publicado: { nome: "F", gatilhos, nos: [{ id: "n", tipo: "agente_ia" }], ligacoes: [{ de: "g1", porta: "saida", para: "n" }] },
});
const g = (tipo: string, extra: object = {}) => ({ id: "g1", tipo, palavras: [], modo: "qualquer", resposta_publica: [], mapeamento: [], ...extra });
const ev = (tipo: EventoDoFluxo["tipo"], campos?: string[]): EventoDoFluxo => ({ tipo, texto: "", midiaId: null, produto: null, aoVivo: false, campos });

describe("gatilho Contato criado", () => {
  it("casa o evento de contato criado e nenhum outro", () => {
    expect(gatilhoQueCasa({ gatilhos: [g("contato_criado") as never] }, ev("contato_criado"))).not.toBeNull();
    expect(gatilhoQueCasa({ gatilhos: [g("contato_criado") as never] }, ev("campo_alterado", ["x"]))).toBeNull();
  });
  it("não vale para quem chega em lote (importação e agenda do celular)", () => {
    expect(ORIGENS_EM_LOTE).toEqual(expect.arrayContaining(["import_csv", "whatsapp_agenda"]));
  });
});

describe("gatilho Campo alterado", () => {
  it("casa o campo escolhido, sem diferença de acento ou maiúscula", () => {
    expect(gatilhoQueCasa({ gatilhos: [g("campo_alterado", { campo: "Situação" }) as never] }, ev("campo_alterado", ["situacao"]))).not.toBeNull();
  });
  it("não casa quando mudou outro campo", () => {
    expect(gatilhoQueCasa({ gatilhos: [g("campo_alterado", { campo: "plano" }) as never] }, ev("campo_alterado", ["email"]))).toBeNull();
  });
  it("sem campo escolhido, casa qualquer alteração", () => {
    expect(gatilhoQueCasa({ gatilhos: [g("campo_alterado") as never] }, ev("campo_alterado", ["email"]))).not.toBeNull();
  });
});

describe("algumFluxoEspera", () => {
  it("é livre: olha o tipo e o campo, nunca a conta", () => {
    expect(algumFluxoEspera([fluxo([g("campo_alterado", { campo: "plano", conta: "s1" })])] as never, ev("campo_alterado", ["plano"]))).toBe(true);
    expect(algumFluxoEspera([fluxo([g("contato_criado")]), { publicado: { lixo: true } }] as never, ev("contato_criado"))).toBe(true);
  });
  it("não acha quando o tipo ou o campo não bate", () => {
    expect(algumFluxoEspera([fluxo([g("contato_criado")])] as never, ev("campo_alterado", ["plano"]))).toBe(false);
    expect(algumFluxoEspera([fluxo([g("campo_alterado", { campo: "plano" })])] as never, ev("campo_alterado", ["email"]))).toBe(false);
  });
});

describe("camposDoEvento", () => {
  it("junta colunas e chaves de campo personalizado, sem repetir, e ignora lixo", () => {
    expect(camposDoEvento({ fields: ["email", "custom_fields"], custom_field_keys: ["plano", "email", 3] })).toEqual(["email", "custom_fields", "plano"]);
    expect(camposDoEvento(null)).toEqual([]);
  });
});

describe("nomesDosCamposPersonalizadosAlterados", () => {
  it("devolve só as chaves cujo valor mudou, nunca os valores", () => {
    expect(nomesDosCamposPersonalizadosAlterados({ a: 1, b: "x" }, { a: 1, b: "y", c: true })).toEqual(["b", "c"]);
  });
  it("conta a chave removida", () => {
    expect(nomesDosCamposPersonalizadosAlterados({ a: 1 }, {})).toEqual(["a"]);
  });
  it("sem custom_fields no PATCH, nada mudou", () => {
    expect(nomesDosCamposPersonalizadosAlterados({ a: 1 }, undefined)).toEqual([]);
  });
});
