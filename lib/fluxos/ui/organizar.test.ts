import { describe, expect, it } from "vitest";

import { lerFluxo, type Fluxo } from "../schema";

import { adicionarPasso, adicionarPassoSolto, ligar, organizar, posicoes } from "./editar";

function base(): Fluxo {
  const r = lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem" }], nos: [], ligacoes: [] });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}

describe("organizar: a lógica do fluxo, da esquerda para a direita e de cima para baixo", () => {
  it("'sim' fica ACIMA de 'não', mesmo que o 'não' tenha sido criado primeiro", () => {
    const a = adicionarPasso(base(), "g1", "saida", "condicao");
    const nao = adicionarPasso(a.fluxo, a.id, "nao", "mensagem");
    const sim = adicionarPasso(nao.fluxo, a.id, "sim", "etiquetar");
    const pos = posicoes(organizar(sim.fluxo));
    expect(pos[sim.id]!.y).toBeLessThan(pos[nao.id]!.y);
  });

  it("o desvio de erro fica ABAIXO do caminho principal, não acima", () => {
    const a = adicionarPasso(base(), "g1", "saida", "mensagem");
    const erro = adicionarPasso(a.fluxo, a.id, "erro", "etiquetar");
    const ok = adicionarPasso(erro.fluxo, a.id, "saida", "etiquetar");
    const pos = posicoes(organizar(ok.fluxo));
    expect(pos[ok.id]!.y).toBeLessThan(pos[erro.id]!.y);
  });

  it("toda seta vai para a direita: quem junta dois caminhos fica depois do mais comprido", () => {
    // g1 → c (condição) → sim: e1 → e2 → junta ; não: ──────────→ junta
    const c = adicionarPasso(base(), "g1", "saida", "condicao");
    const e1 = adicionarPasso(c.fluxo, c.id, "sim", "etiquetar");
    const e2 = adicionarPasso(e1.fluxo, e1.id, "saida", "etiquetar");
    const junta = adicionarPasso(e2.fluxo, e2.id, "saida", "etiquetar");
    const f = ligar(junta.fluxo, c.id, "nao", junta.id);
    const pos = posicoes(organizar(f));
    for (const l of f.ligacoes) if (l.para) expect(pos[l.para]!.x).toBeGreaterThan(pos[l.de]!.x);
  });

  it("um laço (ligação que volta) não empurra o começo do fluxo", () => {
    const a = adicionarPasso(base(), "g1", "saida", "etiquetar");
    const b = adicionarPasso(a.fluxo, a.id, "saida", "etiquetar");
    const f = ligar(b.fluxo, b.id, "saida", a.id);
    const pos = posicoes(organizar(f));
    expect(pos.g1!.x).toBe(0);
    expect(pos[a.id]!.x).toBeGreaterThan(pos.g1!.x);
  });
});

describe("adicionarPassoSolto", () => {
  it("cria o passo sem ligação, no ponto pedido, e mantém o resto", () => {
    const antes = adicionarPasso(base(), "g1", "saida", "etiquetar").fluxo;
    const { fluxo, id } = adicionarPassoSolto(antes, "condicao", { x: 123.4, y: 55.6 });
    expect(fluxo.nos).toHaveLength(2);
    expect(fluxo.ligacoes).toEqual(antes.ligacoes);
    expect(posicoes(fluxo)[id]).toEqual({ x: 123, y: 56 });
  });
});
