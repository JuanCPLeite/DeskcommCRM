/**
 * A leitura única dos campos do contato (fonte: `GET /api/v1/contact-fields`).
 * Falha de leitura devolve lista vazia: a ficha e o cadastro abrem sem a seção,
 * nunca com erro na tela.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { apiClient } from "@/lib/api/client";

import { useCamposDoContato } from "./useCamposDoContato";

vi.mock("@/lib/api/client", () => ({ apiClient: { get: vi.fn() } }));

function montar(enabled?: boolean) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return renderHook(() => useCamposDoContato(enabled), { wrapper });
}

beforeEach(() => vi.mocked(apiClient.get).mockReset());

describe("useCamposDoContato", () => {
  it("devolve a lista que a rota entrega", async () => {
    const definicoes = [{ key: "convenio", label: "Convênio", type: "text", escopo: "contato" }];
    vi.mocked(apiClient.get).mockResolvedValueOnce({ data: { definicoes } });
    const { result } = montar();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(definicoes);
    expect(apiClient.get).toHaveBeenCalledWith("/api/v1/contact-fields");
  });

  it("erro de rede vira lista vazia, sem lançar", async () => {
    vi.mocked(apiClient.get).mockRejectedValueOnce(new Error("rede"));
    const { result } = montar();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([]);
  });

  it("desabilitado, não lê", () => {
    const { result } = montar(false);
    expect(result.current.fetchStatus).toBe("idle");
    expect(apiClient.get).not.toHaveBeenCalled();
  });
});
