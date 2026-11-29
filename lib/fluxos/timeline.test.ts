import { describe, expect, it } from "vitest";

import { atividadesDaRodada } from "./timeline";

const fluxo = {
  nome: "Molde",
  nos: [
    { id: "n3", tipo: "etiquetar" as const, etiqueta: "quer-molde", acao: "adicionar" as const },
    { id: "n4", tipo: "etiquetar" as const, etiqueta: "frio", acao: "remover" as const },
  ],
} as unknown as Parameters<typeof atividadesDaRodada>[0]["fluxo"];

const em = "2026-11-29T10:00:00.000Z";
const passo = (no: string, tipo: string, estado: "feito" | "falhou" | "esperando", detalhe?: string) =>
  ({ no, tipo, estado, detalhe, em }) as Parameters<typeof atividadesDaRodada>[0]["novos"][number];

describe("atividadesDaRodada: o que o fluxo deixa na ficha", () => {
  it("a primeira rodada abre com 'entrou', registra cada efeito e, parada, não diz que terminou", () => {
    const r = atividadesDaRodada({
      fluxo,
      execucaoId: "e1",
      inicio: true,
      fim: "parada",
      novos: [passo("g1", "responder_comentario", "feito"), passo("n2", "mensagem", "esperando")],
    });
    expect(r.map((a) => a.type)).toEqual(["flow_started", "flow_action", "flow_action"]);
    expect(r[1]!.reason).toContain("Resposta pública");
    expect(r[2]!.reason).toContain("Mensagem enviada");
  });

  it("etiqueta posta e tirada viram tag_added e tag_removed com o nome no porquê", () => {
    const r = atividadesDaRodada({
      fluxo,
      execucaoId: "e1",
      fim: "concluida",
      novos: [passo("n3", "etiquetar", "feito"), passo("n4", "etiquetar", "feito")],
    });
    expect(r.map((a) => a.type)).toEqual(["tag_added", "tag_removed", "flow_finished"]);
    expect(r[0]!.reason).toBe('Etiqueta "quer-molde" adicionada pelo fluxo "Molde"');
    expect(r[1]!.reason).toBe('Etiqueta "frio" removida pelo fluxo "Molde"');
  });

  it("passo que falhou e fim com erro dizem o motivo, cortado", () => {
    const r = atividadesDaRodada({
      fluxo,
      execucaoId: "e1",
      fim: "falhou",
      motivo: "fora_da_janela",
      novos: [passo("n2", "mensagem", "falhou", "fora_da_janela")],
    });
    expect(r[0]).toMatchObject({ type: "flow_action", payload: { resultado: "falhou" } });
    expect(r[1]!.reason).toBe('O fluxo "Molde" parou com erro: fora_da_janela');
  });

  it("condição, sorteio e espera ficam no relatório da execução, não na ficha", () => {
    const r = atividadesDaRodada({
      fluxo,
      execucaoId: "e1",
      fim: "parada",
      novos: [passo("c", "condicao", "feito"), passo("r", "randomizador", "feito"), passo("w", "esperar", "esperando")],
    });
    expect(r).toEqual([]);
  });

  it("cancelada por fluxo desativado fala em português", () => {
    const r = atividadesDaRodada({ fluxo, execucaoId: "e1", fim: "cancelada", motivo: "fluxo_desativado", novos: [] });
    expect(r[0]!.reason).toBe('O fluxo "Molde" foi cancelado: o fluxo foi desativado');
  });

  it("nenhuma linha leva o texto da mensagem (a ficha aparece em tela e na exportação da LGPD)", () => {
    const r = atividadesDaRodada({ fluxo, execucaoId: "e1", fim: "concluida", novos: [passo("n2", "mensagem", "feito")] });
    expect(JSON.stringify(r)).not.toMatch(/Oi |texto/);
  });
});
