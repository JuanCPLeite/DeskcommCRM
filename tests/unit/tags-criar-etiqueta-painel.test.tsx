/**
 * O controle "Criar etiqueta" da tela de Tags: abre um campo, envia
 * `{ acao: "criar", tag }`, invalida o que guarda nomes de etiqueta e some para
 * quem não pode escrever o vocabulário.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
const aviso = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: aviso }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { CriarEtiqueta } from "@/app/app/settings/tags/_painel";

let resposta: { status: number; corpo: unknown };

beforeEach(() => {
  refresh.mockReset();
  Object.values(aviso).forEach((f) => f.mockReset());
  resposta = { status: 200, corpo: { data: { criada: true } } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(resposta.corpo), { status: resposta.status })),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function montar(podeEscrever = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(client, "invalidateQueries");
  render(
    <QueryClientProvider client={client}>
      <CriarEtiqueta idioma="pt-BR" podeEscrever={podeEscrever} />
    </QueryClientProvider>,
  );
  return { invalidar };
}

describe("Criar etiqueta", () => {
  it("abre o campo, envia { acao: 'criar', tag } e invalida a lista", async () => {
    const { invalidar } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar etiqueta" }));
    fireEvent.change(screen.getByLabelText("Nome da etiqueta"), { target: { value: "vip" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() => expect(aviso.success).toHaveBeenCalledWith("Etiqueta criada."));
    const [url, init] = vi.mocked(fetch).mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/tags/vocabulario");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ acao: "criar", tag: "vip" });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["conversation-tag-vocabulary"] });
    expect(refresh).toHaveBeenCalled();
  });

  it("etiqueta repetida: mensagem neutra, sem 'criada' e sem recarregar", async () => {
    resposta = { status: 200, corpo: { data: { criada: false } } };
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar etiqueta" }));
    fireEvent.change(screen.getByLabelText("Nome da etiqueta"), { target: { value: "VIP" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar" }));

    await waitFor(() => expect(aviso.info).toHaveBeenCalledWith("Essa etiqueta já existe."));
    expect(aviso.success).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("não envia nome vazio", () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Criar etiqueta" }));
    expect(screen.getByRole("button", { name: "Criar" })).toHaveProperty("disabled", true);
  });

  it("some para quem não pode escrever o vocabulário", () => {
    montar(false);
    expect(screen.queryByRole("button", { name: "Criar etiqueta" })).toBeNull();
  });
});
