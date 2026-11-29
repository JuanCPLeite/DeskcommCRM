import { describe, expect, it } from "vitest";

import { lerFluxo, type Fluxo } from "../schema";
import { adicionarPasso } from "./editar";
import { fluxoParaCanvas } from "./grafo-para-canvas";

function fluxoComDoisPassos(): Fluxo {
  const r = lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem" }], nos: [], ligacoes: [] });
  if (!r.ok) throw new Error("inválido");
  const a = adicionarPasso(r.fluxo, "g1", "saida", "mensagem");
  return adicionarPasso(a.fluxo, a.id, "erro", "etiquetar").fluxo;
}

describe("fluxoParaCanvas", () => {
  it("um canvas-nó por gatilho e por nó, com a posição do layout", () => {
    const f = fluxoComDoisPassos();
    const { nodes } = fluxoParaCanvas(f);
    expect(nodes.map((n) => n.id).sort()).toEqual(["g1", "n1", "n2"]);
    expect(nodes.find((n) => n.id === "n1")!.position.x).toBeGreaterThan(nodes.find((n) => n.id === "g1")!.position.x);
    expect(nodes.find((n) => n.id === "g1")!.data.tipoDoNo).toBe("gatilho");
  });

  it("uma aresta por ligação com destino; a ligação para o fim (null) não vira aresta", () => {
    const f = fluxoComDoisPassos();
    const comFim = { ...f, ligacoes: [...f.ligacoes, { de: "n1", porta: "saida", para: null }] };
    const { edges } = fluxoParaCanvas(comFim);
    expect(edges.map((e) => `${e.source}:${e.sourceHandle}>${e.target}`).sort()).toEqual(["g1:saida>n1", "n1:erro>n2"]);
  });

  it("a aresta de erro é marcada para ficar vermelha e tracejada", () => {
    const { edges } = fluxoParaCanvas(fluxoComDoisPassos());
    const erro = edges.find((e) => e.sourceHandle === "erro")!;
    expect(erro.data?.erro).toBe(true);
    expect(edges.find((e) => e.sourceHandle === "saida")!.data?.erro).toBe(false);
  });
});
