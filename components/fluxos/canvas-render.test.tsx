// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { lerFluxo } from "@/lib/fluxos/schema";

vi.mock("@/hooks/fluxos/useFluxos", () => ({
  useContasDoFluxo: () => ({ data: [{ ig_id: "ig-1", username: "loja", canal: "instagram" }] }),
  useContadores: () => ({ data: { contadores: { "*": { entraram: 3, passaram: 2, esperando: 1, falhas: 0 } }, truncado: false } }),
  useExecucoes: () => ({ data: [] }),
  useReiniciarExecucao: () => ({ mutate: () => undefined, isPending: false }),
  useSalvarRascunho: () => ({ mutate: () => undefined, mutateAsync: async () => undefined, isPending: false }),
  usePublicarFluxo: () => ({ mutateAsync: async () => 1, isPending: false }),
  useAtivarFluxo: () => ({ mutate: () => undefined, isPending: false }),
  usePessoasDoNo: () => ({ data: undefined, isLoading: true }),
  useFichaDaPessoa: () => ({ data: undefined, isLoading: true }),
  useMidiasDaConta: () => ({ data: [], isLoading: false }),
}));

class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver = RO;
(globalThis as unknown as { DOMMatrixReadOnly: unknown }).DOMMatrixReadOnly = class {
  m22 = 1;
  constructor() {}
};

import { CanvasDeFluxo } from "./CanvasDeFluxo";

const F = lerFluxo({
  nome: "Teste",
  gatilhos: [
    { id: "g1", tipo: "dm", palavras: ["oi"], modo: "contem", conta: "ig-1" },
    { id: "g2", tipo: "comentario", palavras: ["molde"], modo: "contem", conta: "ig-1", resposta_publica: ["Te mandei!"] },
  ],
  nos: [
    { id: "n1", tipo: "mensagem", envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Oi {{nome}}", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }, { id: "b2", titulo: "Site", acao: "url", url: "https://x.com" }] }] },
    { id: "n2", tipo: "etiquetar", etiqueta: "quer" },
  ],
  ligacoes: [
    { de: "g1", porta: "saida", para: "n1" },
    { de: "n1", porta: "botao:b1", para: "n2" },
  ],
});
if (!F.ok) throw new Error(F.problemas.join("|"));

describe("canvas: monta sem travar", () => {
  it("renderiza o fluxo com gatilhos, botão-saída e ícones de canal", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CanvasDeFluxo id="f1" fluxoInicial={F.fluxo} ativo versao={1} />
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("canvas-de-fluxo")).toBeTruthy();
    expect(document.querySelector("[data-testid=no-n1]"), "nó da mensagem não renderizou").not.toBeNull();
    expect(document.querySelector("[data-testid=botao-b1]"), "botão-saída não renderizou").not.toBeNull();
    expect(document.querySelectorAll("[data-canal]").length, "ícones de canal").toBeGreaterThan(0);
  });

  it("a saída do botão de resposta fica NO botão, uma só vez; o botão de link não tem saída", () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <CanvasDeFluxo id="f1" fluxoInicial={F.fluxo} ativo versao={1} />
      </QueryClientProvider>,
    );
    const resposta = document.querySelector("[data-testid=botao-b1]")!;
    expect(resposta.querySelector('[data-handleid="botao:b1"]'), "saída no botão de resposta").not.toBeNull();
    expect(document.querySelectorAll('[data-handleid="botao:b1"]').length, "sem saída duplicada no rodapé").toBe(1);
    expect(document.querySelector("[data-testid=botao-b2]")!.querySelector("[data-handleid]"), "botão de link sem saída").toBeNull();
  });
});

describe("canvas: respostas rápidas", () => {
  it("cada chip tem a saída na própria linha, uma vez só, e a mensagem mostra o acompanhamento", () => {
    const r = lerFluxo({
      nome: "Rápidas",
      gatilhos: [{ id: "g1", tipo: "dm", palavras: ["oi"], modo: "contem", conta: "ig-1" }],
      nos: [
        {
          id: "n1",
          tipo: "mensagem",
          envio: "dentro_da_janela",
          conteudos: [{ tipo: "texto", texto: "Quer?", respostas_rapidas: [{ id: "r1", titulo: "Sim" }, { id: "r2", titulo: "Não" }] }],
          acompanhamento: { aguardar_segundos: 3600 },
        },
        { id: "n2", tipo: "etiquetar", etiqueta: "quer" },
      ],
      ligacoes: [
        { de: "g1", porta: "saida", para: "n1" },
        { de: "n1", porta: "rapida:r1", para: "n2" },
      ],
    });
    if (!r.ok) throw new Error(r.problemas.join("|"));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <CanvasDeFluxo id="f2" fluxoInicial={r.fluxo} ativo versao={1} />
      </QueryClientProvider>,
    );
    expect(document.querySelector("[data-testid=rapida-r1]")!.querySelector('[data-handleid="rapida:r1"]')).not.toBeNull();
    expect(document.querySelector("[data-testid=rapida-r2]")!.querySelector('[data-handleid="rapida:r2"]')).not.toBeNull();
    expect(document.querySelectorAll('[data-handleid="rapida:r1"]').length).toBe(1);
    // As saídas do rodapé são só as do passo: a "sem engajamento" aparece; as dos chips não se repetem.
    expect(document.body.textContent).toContain("Se não clicar nem responder a tempo");
  });
});
