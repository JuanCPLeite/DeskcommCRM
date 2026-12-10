import { describe, expect, it } from "vitest";

import { filtrarFluxos, indiceDoFluxo, normalizar, SEM_FILTROS, type FluxoBuscavel, type Rotulos } from "./busca-da-lista";

const rotulos: Rotulos = {
  gatilho: (t) => ({ comentario: "Comentário", dm: "Mensagem direta", manual: "Execução manual" })[t] ?? t,
  passo: (t) => ({ mensagem: "Enviar mensagem", agente_ia: "Passar ao agente de IA", esperar: "Esperar" })[t] ?? t,
};
const contas = [
  { ig_id: "ig1", username: "loja_do_ze", canal: "instagram" as const },
  { ig_id: "wa1", username: "5511999", canal: "whatsapp" as const },
];
const f = (p: Partial<FluxoBuscavel> & { nome: string }): FluxoBuscavel => ({
  ativo: false,
  publicado: false,
  alteracoes_nao_publicadas: false,
  gatilhos: [{ tipo: "comentario", conta: "ig1" }],
  passos: ["mensagem"],
  ...p,
});
const lista = [
  f({ nome: "Molde de Natal", ativo: true, publicado: true }),
  f({ nome: "Boas-vindas", gatilhos: [{ tipo: "dm", conta: "wa1" }], passos: ["mensagem", "agente_ia"], publicado: true, alteracoes_nao_publicadas: true }),
  f({ nome: "Rascunho solto", gatilhos: [{ tipo: "manual", conta: null }], passos: [] }),
];
const nomes = (r: FluxoBuscavel[]) => r.map((x) => x.nome);

describe("indiceDoFluxo", () => {
  it("lê gatilhos e passos de um rascunho incompleto e ignora lixo", () => {
    expect(indiceDoFluxo({ gatilhos: [{ tipo: "dm", conta: "x" }, { tipo: "comentario" }, 3], nos: [{ tipo: "mensagem" }, { tipo: "mensagem" }, { tipo: "esperar" }, null] })).toEqual({
      gatilhos: [{ tipo: "dm", conta: "x" }, { tipo: "comentario", conta: null }],
      passos: ["mensagem", "esperar"],
    });
    expect(indiceDoFluxo({})).toEqual({ gatilhos: [], passos: [] });
    expect(indiceDoFluxo(null)).toEqual({ gatilhos: [], passos: [] });
  });
});

describe("filtrarFluxos", () => {
  it("sem filtro devolve tudo", () => {
    expect(filtrarFluxos(lista, SEM_FILTROS, contas, rotulos)).toHaveLength(3);
  });
  it("texto ignora acento e caixa, e acha por nome, gatilho, passo, rede e @ da conta", () => {
    const busca = (texto: string) => nomes(filtrarFluxos(lista, { ...SEM_FILTROS, texto }, contas, rotulos));
    expect(busca("NATAL")).toEqual(["Molde de Natal"]);
    expect(busca("comentario")).toEqual(["Molde de Natal"]);
    expect(busca("mensagem direta")).toEqual(["Boas-vindas"]);
    expect(busca("agente")).toEqual(["Boas-vindas"]);
    expect(busca("whatsapp")).toEqual(["Boas-vindas", "Rascunho solto"]);
    expect(busca("loja_do_ze")).toEqual(["Molde de Natal"]);
  });
  it("várias palavras são E: todas precisam aparecer", () => {
    expect(nomes(filtrarFluxos(lista, { ...SEM_FILTROS, texto: "natal comentário" }, contas, rotulos))).toEqual(["Molde de Natal"]);
    expect(filtrarFluxos(lista, { ...SEM_FILTROS, texto: "natal agente" }, contas, rotulos)).toEqual([]);
  });
  it("estado: no ar, desligado, rascunho e alterações não publicadas (que atravessa os outros)", () => {
    const por = (estado: "no_ar" | "desligado" | "rascunho" | "nao_publicado") => nomes(filtrarFluxos(lista, { ...SEM_FILTROS, estado }, contas, rotulos));
    expect(por("no_ar")).toEqual(["Molde de Natal"]);
    expect(por("desligado")).toEqual(["Boas-vindas"]);
    expect(por("rascunho")).toEqual(["Rascunho solto"]);
    expect(por("nao_publicado")).toEqual(["Boas-vindas"]);
  });
  it("gatilho, passo e canal filtram; gatilho sem conta vale em todas as contas (por isso o manual aparece no Instagram)", () => {
    expect(nomes(filtrarFluxos(lista, { ...SEM_FILTROS, gatilho: "dm" }, contas, rotulos))).toEqual(["Boas-vindas"]);
    expect(nomes(filtrarFluxos(lista, { ...SEM_FILTROS, passo: "agente_ia" }, contas, rotulos))).toEqual(["Boas-vindas"]);
    expect(nomes(filtrarFluxos(lista, { ...SEM_FILTROS, canal: "instagram" }, contas, rotulos))).toEqual(["Molde de Natal", "Rascunho solto"]);
  });
  it("normalizar tira acento", () => {
    expect(normalizar("  Ação Única ")).toBe("acao unica");
  });
});
