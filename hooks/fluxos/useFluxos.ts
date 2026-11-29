"use client";
/**
 * As consultas e as ações da tela de Fluxos. A lista e o fluxo aberto reconsultam depois de cada ação; as
 * execuções reconsultam a cada poucos segundos enquanto a tela está aberta (um fluxo anda sozinho).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";

export interface FluxoDaLista {
  id: string;
  nome: string;
  ativo: boolean;
  versao: number;
  publicado: boolean;
  publicado_em: string | null;
  atualizado_em: string | null;
}

export interface FluxoAberto {
  id: string;
  nome: string;
  ativo: boolean;
  versao: number;
  rascunho: unknown;
  publicado: unknown | null;
  publicado_em: string | null;
}

export interface ExecucaoDoFluxo {
  id: string;
  estado: "rodando" | "esperando" | "concluida" | "falhou" | "cancelada";
  no_atual: string | null;
  motivo: string | null;
  contact_id: string;
  iniciada_em: string | null;
  atualizada_em: string | null;
}

export function useFluxos() {
  return useQuery({
    queryKey: ["fluxos"],
    queryFn: async () => (await apiClient.get<{ data: { fluxos: FluxoDaLista[] } }>("/api/v1/fluxos")).data.fluxos,
  });
}

export function useFluxo(id: string) {
  return useQuery({
    queryKey: ["fluxo", id],
    queryFn: async () => (await apiClient.get<{ data: FluxoAberto }>(`/api/v1/fluxos/${id}`)).data,
  });
}

export function useExecucoes(id: string) {
  return useQuery({
    queryKey: ["fluxo", id, "execucoes"],
    queryFn: async () => (await apiClient.get<{ data: { execucoes: ExecucaoDoFluxo[] } }>(`/api/v1/fluxos/${id}/execucoes`)).data.execucoes,
    refetchInterval: 5000,
  });
}

function useInvalidar() {
  const qc = useQueryClient();
  return (id?: string) => {
    void qc.invalidateQueries({ queryKey: ["fluxos"] });
    if (id) void qc.invalidateQueries({ queryKey: ["fluxo", id] });
  };
}

export function useCriarFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (nome: string) => (await apiClient.post<{ data: { id: string } }>("/api/v1/fluxos", { nome })).data.id,
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useImportarFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (fluxo: unknown) => (await apiClient.post<{ data: { id: string } }>("/api/v1/fluxos/importar", { fluxo })).data.id,
    onSuccess: () => invalidar(),
    // O erro de importação é mostrado pela própria tela, com o caminho de cada problema.
  });
}

export function useAtivarFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (v: { id: string; ativo: boolean }) => apiClient.post(`/api/v1/fluxos/${v.id}/ativar`, { ativo: v.ativo }),
    onSuccess: (_d, v) => invalidar(v.id),
    onError: showApiError,
  });
}

export function useArquivarFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/api/v1/fluxos/${id}`),
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useSalvarRascunho(id: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (fluxo: unknown) => apiClient.patch(`/api/v1/fluxos/${id}`, { fluxo }),
    onSuccess: () => invalidar(id),
    // 422 do rascunho é mostrado pelo canvas; erro de rede também.
  });
}

export function usePublicarFluxo(id: string) {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async () => (await apiClient.post<{ data: { versao: number } }>(`/api/v1/fluxos/${id}/publicar`, {})).data.versao,
    onSuccess: () => invalidar(id),
  });
}

export interface ContaDoFluxo {
  ig_id: string;
  username: string;
}

/** As contas do Instagram conectadas: o gatilho escolhe em qual delas vale. */
export function useContasDoFluxo() {
  return useQuery({
    queryKey: ["fluxos", "contas"],
    queryFn: async () => (await apiClient.get<{ data: { contas: ContaDoFluxo[] } }>("/api/v1/fluxos/contas")).data.contas,
    staleTime: 60_000,
  });
}
