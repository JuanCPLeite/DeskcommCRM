"use client";
/**
 * As consultas e as ações da tela de Fluxos. A lista e o fluxo aberto reconsultam depois de cada ação; as
 * execuções reconsultam a cada poucos segundos enquanto a tela está aberta (um fluxo anda sozinho).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { showApiError } from "@/components/feedback/ApiErrorToast";
import { apiClient } from "@/lib/api/client";
import type { ResumoDoFluxo } from "@/lib/fluxos/relatorio";

export interface FluxoDaLista {
  id: string;
  nome: string;
  pasta_id: string | null;
  gatilhos: { tipo: string; conta: string | null }[];
  passos: string[];
  ativo: boolean;
  versao: number;
  publicado: boolean;
  publicado_em: string | null;
  atualizado_em: string | null;
  resumo: ResumoDoFluxo;
  alteracoes_nao_publicadas: boolean;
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

export interface PassoDoCaminho {
  no: string;
  tipo: string;
  estado: "feito" | "falhou" | "esperando";
  detalhe?: string;
  em: string;
}

export interface ContadorDoNo {
  /** Todo mundo que tocou o gatilho ou node, esteja em qual situação estiver. */
  entraram: number;
  passaram: number;
  esperando: number;
  falhas: number;
}

export interface PessoaDoRelatorio {
  contact_id: string;
  nome: string | null;
  usuario: string | null;
  /** Quantas vezes passou por ali (execuções distintas). */
  vezes: number;
  ultima_em: string | null;
  estado: string;
  motivo: string | null;
  execucao_id: string;
}

export interface FichaDaPessoa {
  contato: Record<string, unknown>;
  execucoes: {
    id: string;
    estado: ExecucaoDoFluxo["estado"];
    no_atual: string | null;
    motivo: string | null;
    historico: PassoDoCaminho[];
    variaveis: Record<string, unknown>;
    iniciada_em: string | null;
    atualizada_em: string | null;
  }[];
}

export interface ExecucaoDoFluxo {
  id: string;
  estado: "rodando" | "esperando" | "concluida" | "falhou" | "cancelada";
  no_atual: string | null;
  motivo: string | null;
  contact_id: string;
  contato_nome: string | null;
  /** O caminho: cada passo que a pessoa percorreu, na ordem, com o resultado dele. */
  historico: PassoDoCaminho[];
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

export function useDuplicarFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (v: { id: string; nome: string }) => (await apiClient.post<{ data: { id: string } }>(`/api/v1/fluxos/${v.id}/duplicar`, { nome: v.nome })).data.id,
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useRenomearFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (v: { id: string; nome: string }) => apiClient.post(`/api/v1/fluxos/${v.id}/renomear`, { nome: v.nome }),
    onSuccess: (_d, v) => invalidar(v.id),
    onError: showApiError,
  });
}

export interface PastaDeFluxo {
  id: string;
  nome: string;
}

export function usePastasDeFluxos() {
  return useQuery({
    queryKey: ["fluxos", "pastas"],
    queryFn: async () => (await apiClient.get<{ data: { pastas: PastaDeFluxo[] } }>("/api/v1/fluxos/pastas")).data.pastas,
  });
}

export function useCriarPasta() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (nome: string) => (await apiClient.post<{ data: { id: string } }>("/api/v1/fluxos/pastas", { nome })).data.id,
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useRenomearPasta() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (v: { id: string; nome: string }) => apiClient.patch(`/api/v1/fluxos/pastas/${v.id}`, { nome: v.nome }),
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useApagarPasta() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (id: string) => apiClient.delete(`/api/v1/fluxos/pastas/${id}`),
    onSuccess: () => invalidar(),
    onError: showApiError,
  });
}

export function useMoverFluxo() {
  const invalidar = useInvalidar();
  return useMutation({
    mutationFn: async (v: { id: string; pasta_id: string | null }) => apiClient.post(`/api/v1/fluxos/${v.id}/mover`, { pasta_id: v.pasta_id }),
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
  /** A rede da conta: dela vem o ícone e o que o fluxo pode fazer. */
  canal: "instagram" | "facebook" | "whatsapp";
}

/** As contas do Instagram conectadas: o gatilho escolhe em qual delas vale. */
export interface FunilDoEditor {
  id: string;
  nome: string;
  etapas: { id: string; nome: string; tipo: "aberta" | "ganho" | "perdido" }[];
}

/** Os funis e as etapas, para o passo "Negócio" escolher onde levar o card. */
export function useFunisDoFluxo() {
  return useQuery({
    queryKey: ["fluxos", "funis"],
    queryFn: async () => (await apiClient.get<{ data: { funis: FunilDoEditor[] } }>("/api/v1/fluxos/funis")).data.funis,
    staleTime: 60_000,
  });
}

export function useContasDoFluxo() {
  return useQuery({
    queryKey: ["fluxos", "contas"],
    queryFn: async () => (await apiClient.get<{ data: { contas: ContaDoFluxo[] } }>("/api/v1/fluxos/contas")).data.contas,
    staleTime: 60_000,
  });
}

/** O contador de cada node (quem passou, quem está parado ali, quem falhou), atualizado enquanto a tela está aberta. */
export function useContadores(id: string) {
  return useQuery({
    queryKey: ["fluxo", id, "contadores"],
    queryFn: async () => (await apiClient.get<{ data: { contadores: Record<string, ContadorDoNo>; truncado: boolean } }>(`/api/v1/fluxos/${id}/contadores`)).data,
    refetchInterval: 5000,
  });
}

/** Quem passou por um gatilho ou node (`*` = todos os gatilhos juntos), a mesma conta dos números do canvas. */
export function usePessoasDoNo(id: string, no: string, aba: string, busca: string) {
  return useQuery({
    queryKey: ["fluxo", id, "pessoas", no, aba, busca],
    queryFn: async () => {
      const qs = new URLSearchParams({ no, aba });
      if (busca.trim()) qs.set("q", busca.trim());
      return (await apiClient.get<{ data: { pessoas: PessoaDoRelatorio[]; total: number; truncado: boolean } }>(`/api/v1/fluxos/${id}/pessoas?${qs.toString()}`)).data;
    },
    refetchInterval: 5000,
    placeholderData: (anterior) => anterior,
  });
}

/** A ficha de quem passou: todos os campos do contato e cada passagem dele por este fluxo. */
export function useFichaDaPessoa(id: string, contactId: string | null) {
  return useQuery({
    queryKey: ["fluxo", id, "ficha", contactId],
    enabled: Boolean(contactId),
    queryFn: async () => (await apiClient.get<{ data: FichaDaPessoa }>(`/api/v1/fluxos/${id}/pessoas/${contactId}`)).data,
  });
}

/** Tenta de novo uma execução que falhou, depois do ajuste no fluxo. */
export function useReiniciarExecucao(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (execucaoId: string) => apiClient.post(`/api/v1/fluxos/${id}/execucoes/${execucaoId}/reiniciar`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fluxo", id] }),
    onError: showApiError,
  });
}

export interface MidiaDaConta {
  id: string;
  legenda: string | null;
  produto: string | null;
  link: string | null;
  miniatura: string | null;
  publicadaEm: string | null;
  comentarios: number | null;
}

/** As publicações e Reels mais recentes de uma conta, para o gatilho escolher em qual vale. */
export function useMidiasDaConta(igId: string | null) {
  return useQuery({
    queryKey: ["fluxos", "midias", igId],
    enabled: Boolean(igId),
    queryFn: async () => (await apiClient.get<{ data: { midias: MidiaDaConta[] } }>(`/api/v1/fluxos/contas/${igId}/midias`)).data.midias,
    staleTime: 60_000,
  });
}

export interface EntregaDoWebhook {
  id: string;
  estado: "executada" | "ouvida" | "duplicada" | "recusada";
  motivo: string | null;
  tamanho_bytes: number;
  corpo: unknown;
  mapeamento: { valores: Record<string, unknown>; resolvidos: { destino: string; caminho: string; bruto: string }[]; recusados: { destino: string; caminho: string; motivo: string }[]; faltando: string[] } | null;
  contact_id: string | null;
  execucao_id: string | null;
  created_at: string;
}

export interface WebhookDoFluxo {
  url: string | null;
  ouvindo: boolean;
  ouvindo_ate: string | null;
  entregas: EntregaDoWebhook[];
}

/** A URL do gatilho Webhook, se está ouvindo e as últimas entregas; enquanto ouve, a lista se atualiza sozinha. */
export function useWebhookDoFluxo(id: string) {
  return useQuery({
    queryKey: ["fluxo", id, "webhook"],
    queryFn: async () => (await apiClient.get<{ data: WebhookDoFluxo }>(`/api/v1/fluxos/${id}/webhook`)).data,
    refetchInterval: (q) => (q.state.data?.ouvindo ? 3000 : false),
  });
}

export function useAcaoDoWebhook(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (acao: "gerar" | "ouvir" | "parar") => (await apiClient.post<{ data: { url?: string; segredo?: string; ouvindo?: boolean } }>(`/api/v1/fluxos/${id}/webhook`, { acao })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["fluxo", id, "webhook"] }),
  });
}

/** Roda o fluxo (gatilho "Execução manual") para um contato, agora. */
export function useExecutarManual(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (contactId: string) => (await apiClient.post<{ data: { execucao: string | null; fim: string | null } }>(`/api/v1/fluxos/${id}/executar`, { contact_id: contactId })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["fluxo", id] }),
    onError: (e) => showApiError(e),
  });
}

/** Encerra uma execução que está esperando, sem mandar mais nada. */
export function useCancelarExecucao(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (execucaoId: string) => apiClient.post(`/api/v1/fluxos/${id}/execucoes/${execucaoId}/cancelar`, {}),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["fluxo", id] }),
    onError: showApiError,
  });
}
