import { describe, expect, it } from "vitest";

import { lerCaminho } from "./mapear";
import { folhasDoCorpo } from "./arvore";

describe("folhasDoCorpo", () => {
  const corpo = { cliente: { nome: "Ana", fones: [{ numero: "11999990000" }] }, total: 10, ativo: true, vazio: null };

  it("lista cada valor com o caminho que lerCaminho entende", () => {
    const folhas = folhasDoCorpo(corpo);
    expect(folhas).toEqual([
      { caminho: "cliente.nome", valor: "Ana" },
      { caminho: "cliente.fones[0].numero", valor: "11999990000" },
      { caminho: "total", valor: "10" },
      { caminho: "ativo", valor: "true" },
    ]);
    for (const f of folhas) expect(String(lerCaminho(corpo, f.caminho))).toBe(f.valor);
  });

  it("limita o tamanho e não lança com corpo estranho", () => {
    const grande = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`k${i}`, "x"]));
    expect(folhasDoCorpo(grande).length).toBe(80);
    expect(folhasDoCorpo("texto")).toEqual([]);
    expect(folhasDoCorpo(null)).toEqual([]);
  });
});
