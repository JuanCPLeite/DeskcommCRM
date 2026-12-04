"use client";
/**
 * O que já existe e pode ser escolhido nos passos do fluxo: as etiquetas da organização e os campos
 * personalizados do contato. É só leitura; criar uma etiqueta nova acontece quando o fluxo roda (o campo aceita
 * um nome que ainda não existe), então nenhuma escrita sai daqui.
 */
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";

export interface CampoDoContato {
  key: string;
  label: string;
}

export function useEtiquetasExistentes() {
  return useQuery({
    queryKey: ["fluxos", "etiquetas-existentes"],
    staleTime: 30_000,
    queryFn: async () => {
      const r = await apiClient.get<{ data: string[] }>("/api/v1/conversation-tags");
      return Array.isArray(r.data) ? r.data : [];
    },
  });
}

export function useCamposExistentes() {
  return useQuery({
    // Sob o prefixo `["contact-fields"]`: a tela de Campos (e o "Criar" daqui) invalidam esse prefixo e esta lista acompanha.
    queryKey: ["contact-fields", "fluxos"],
    staleTime: 30_000,
    queryFn: async () => {
      const r = await apiClient.get<{ data: { definicoes: { key: string; label?: string }[] } }>("/api/v1/contact-fields");
      return (r.data?.definicoes ?? []).map((d): CampoDoContato => ({ key: d.key, label: d.label?.trim() || d.key }));
    },
  });
}
