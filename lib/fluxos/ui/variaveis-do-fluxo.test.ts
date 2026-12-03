import { describe, expect, it } from "vitest";

import { lerFluxo } from "../schema";
import { variaveisDoFluxo } from "./variaveis-do-fluxo";

describe("variaveisDoFluxo", () => {
  const r = lerFluxo({
    nome: "T",
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem" }],
    nos: [
      {
        id: "n1",
        tipo: "acoes",
        lista: [
          { tipo: "definir_variavel", nome: "total", valor: "1" },
          { tipo: "definir_variavel", nome: "total", valor: "2" },
          { tipo: "definir_campo", campo: "plano", valor: "x" },
        ],
      },
      { id: "n2", tipo: "http", metodo: "POST", url: "https://x.com/a", corpo: "{}", cabecalhos: [] },
    ],
    ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
  });
  if (!r.ok) throw new Error(r.problemas.join("|"));

  it("junta só as variáveis definidas (sem repetir) e os passos HTTP", () => {
    expect(variaveisDoFluxo(r.fluxo.nos)).toEqual({ variaveis: ["total"], respostasDeUrl: [{ id: "n2", rotulo: "POST https://x.com/a" }] });
  });

  it("fluxo sem nada disso: listas vazias", () => {
    expect(variaveisDoFluxo([])).toEqual({ variaveis: [], respostasDeUrl: [] });
  });
});
