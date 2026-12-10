import { describe, expect, it } from "vitest";

import { contarPorNo, pessoasDoNo, TODOS_OS_GATILHOS, variaveisVisiveis, type ExecucaoLida } from "./relatorio";

const h = (no: string, estado: "feito" | "falhou" | "esperando") => ({ no, tipo: "etiquetar" as const, estado, em: "x" });
let n = 0;
const exec = (p: Partial<ExecucaoLida> & Pick<ExecucaoLida, "contactId" | "estado" | "historico">): ExecucaoLida => ({
  id: `e${++n}`,
  noAtual: null,
  motivo: null,
  contexto: null,
  criadaEm: `2026-11-29T10:0${n % 10}:00.000Z`,
  atualizadaEm: null,
  ...p,
});

describe("contarPorNo: o real, por gatilho e por node", () => {
  const G = ["g1", "g2"];
  const execucoes = [
    exec({ contactId: "a", estado: "concluida", historico: [h("n1", "feito"), h("n2", "feito")], contexto: { _gatilhoId: "g1" } }),
    exec({ contactId: "b", estado: "falhou", noAtual: "n2", historico: [h("n1", "feito"), h("n2", "falhou")], contexto: { _gatilhoId: "g2" } }),
    exec({ contactId: "c", estado: "esperando", noAtual: "n3", historico: [h("n1", "feito"), h("n3", "esperando")], contexto: { _gatilhoId: "g1" } }),
  ];
  const c = contarPorNo(execucoes, G);

  it("cada gatilho conta só as execuções que ele abriu, e o total (*) conta todas", () => {
    expect(c.g1).toEqual({ entraram: 2, passaram: 1, esperando: 1, falhas: 0 });
    expect(c.g2).toEqual({ entraram: 1, passaram: 0, esperando: 0, falhas: 1 });
    expect(c[TODOS_OS_GATILHOS]).toEqual({ entraram: 3, passaram: 1, esperando: 1, falhas: 1 });
  });

  it("cada node: quem passou, quem falhou e quem está parado ali agora", () => {
    expect(c.n1).toEqual({ entraram: 3, passaram: 3, esperando: 0, falhas: 0 });
    expect(c.n2).toEqual({ entraram: 2, passaram: 1, esperando: 0, falhas: 1 });
    expect(c.n3).toEqual({ entraram: 1, passaram: 0, esperando: 1, falhas: 0 });
  });

  it("a mensagem com botão conta como SUCESSO quando a pessoa clicou e a execução seguiu (antes não contava em lugar nenhum)", () => {
    const r = contarPorNo([exec({ contactId: "a", estado: "concluida", historico: [h("dm", "esperando"), h("tag", "feito")] })]);
    expect(r.dm).toEqual({ entraram: 1, passaram: 1, esperando: 0, falhas: 0 });
  });

  it("o nó que falhou e deu certo na segunda tentativa conta como sucesso, não como erro", () => {
    const r = contarPorNo([exec({ contactId: "a", estado: "concluida", historico: [h("n", "falhou"), h("n", "feito")] })]);
    expect(r.n).toEqual({ entraram: 1, passaram: 1, esperando: 0, falhas: 0 });
  });

  it("cancelada parada num node: entrou, mas não é sucesso nem espera", () => {
    const r = contarPorNo([exec({ contactId: "a", estado: "cancelada", noAtual: "n", historico: [h("n", "esperando")] })]);
    expect(r.n).toEqual({ entraram: 1, passaram: 0, esperando: 0, falhas: 0 });
  });

  it("execução antiga (sem gatilho gravado) só se atribui quando o fluxo tem UM gatilho", () => {
    const antiga = exec({ contactId: "a", estado: "concluida", historico: [] });
    expect(contarPorNo([antiga], ["g1"]).g1?.entraram).toBe(1);
    expect(contarPorNo([antiga], ["g1", "g2"]).g1).toBeUndefined();
    expect(contarPorNo([antiga], ["g1", "g2"])[TODOS_OS_GATILHOS]?.entraram).toBe(1);
  });

  it("histórico que não é lista (linha antiga) não quebra", () => {
    expect(contarPorNo([exec({ contactId: "a", estado: "concluida", historico: null as never })])).toEqual({
      [TODOS_OS_GATILHOS]: { entraram: 1, passaram: 1, esperando: 0, falhas: 0 },
    });
  });
});

describe("pessoasDoNo: a lista tem exatamente as pessoas que o número promete", () => {
  const G = ["g1"];
  const execucoes = [
    exec({ contactId: "a", estado: "concluida", historico: [h("n1", "feito")], contexto: { _gatilhoId: "g1" } }),
    exec({ contactId: "b", estado: "falhou", noAtual: "n1", historico: [h("n1", "falhou")], contexto: { _gatilhoId: "g1" } }),
    exec({ contactId: "a", estado: "esperando", noAtual: "n2", historico: [h("n1", "feito"), h("n2", "esperando")], contexto: { _gatilhoId: "g1" } }),
  ];

  it("uma linha por pessoa, com quantas vezes passou, e a abas batem com o contador", () => {
    const c = contarPorNo(execucoes, G);
    const entraram = pessoasDoNo(execucoes, "n1", "entraram", G);
    expect(entraram.map((p) => [p.contactId, p.vezes])).toEqual([
      ["a", 2],
      ["b", 1],
    ]);
    // O contador conta PASSAGENS (3 execuções tocaram n1); a lista conta PESSOAS (2). Cada uma cobre o seu.
    expect(c.n1!.entraram).toBe(3);
    expect(pessoasDoNo(execucoes, "n1", "erros", G).map((p) => p.contactId)).toEqual(["b"]);
    expect(pessoasDoNo(execucoes, "n2", "esperando", G).map((p) => p.contactId)).toEqual(["a"]);
  });

  it("o gatilho lista quem ele abriu e o total (*) lista todo mundo", () => {
    expect(pessoasDoNo(execucoes, "g1", "entraram", G)).toHaveLength(2);
    expect(pessoasDoNo(execucoes, TODOS_OS_GATILHOS, "sucessos", G).map((p) => p.contactId)).toEqual(["a"]);
  });
});

describe("variaveisVisiveis", () => {
  it("tira as chaves internas do motor e deixa o que a pessoa entende", () => {
    expect(variaveisVisiveis({ nome: "Maria", _participanteId: "123", _gatilhoId: "g1", origem: "dm" })).toEqual({ nome: "Maria", origem: "dm" });
    expect(variaveisVisiveis(null)).toEqual({});
  });
});

import { resumirExecucoes } from "./relatorio";

describe("resumirExecucoes: o que a lista de fluxos mostra", () => {
  it("sem execução: zeros e taxa nula (não 0%)", () => {
    const r = resumirExecucoes([]);
    expect(r).toMatchObject({ entraram: 0, aguardaram: 0, continuaram: 0, taxa_continuaram: null });
  });

  it("conta quem entrou, onde está, e a taxa de quem esperou e seguiu", () => {
    const r = resumirExecucoes([
      // esperou e seguiu até o fim
      exec({ contactId: "a", estado: "concluida", historico: [h("dm", "esperando"), h("tag", "feito")] }),
      // parada na espera agora
      exec({ contactId: "b", estado: "esperando", noAtual: "dm", historico: [h("dm", "esperando")] }),
      // nunca chegou a uma espera
      exec({ contactId: "c", estado: "concluida", historico: [h("tag", "feito")] }),
      // esperou, seguiu e falhou depois
      exec({ contactId: "d", estado: "falhou", noAtual: "x", historico: [h("dm", "esperando"), h("x", "falhou")] }),
      // cancelada parada na espera: não seguiu
      exec({ contactId: "e", estado: "cancelada", historico: [h("dm", "esperando")] }),
    ]);
    expect(r).toEqual({ entraram: 5, concluidas: 2, esperando: 1, falhas: 1, aguardaram: 4, continuaram: 2, taxa_continuaram: 0.5 });
  });

  it("espera que terminou sem nó seguinte (concluída com a espera por último) conta como seguiu", () => {
    const r = resumirExecucoes([exec({ contactId: "a", estado: "concluida", historico: [h("dm", "esperando")] })]);
    expect(r.continuaram).toBe(1);
  });
});
