"use client";
import { useQuery } from "@tanstack/react-query";

import type { CustomFieldDef } from "@/components/contacts/CustomFieldsEditor";
import { apiClient } from "@/lib/api/client";

/**
 * As definições de campo do CONTATO da organização — a fonte única
 * (`GET /api/v1/contact-fields`, tabela global), que a ficha, o cadastro, o
 * PATCH e a ferramenta de diagnóstico do MCP (`crm_save_lead_diagnosis`) leem.
 * O funil padrão deixou de ser o lugar dessa definição.
 *
 * Falha de leitura devolve lista vazia: a tela abre sem a seção, nunca com erro.
 * Quem decide mostrar a dica de onde criar campo espera `isSuccess`, para não
 * piscar enquanto a leitura corre (a lista também é `[]` nesse intervalo).
 */
export function useCamposDoContato(enabled = true) {
  return useQuery({
    queryKey: ["contact-fields"],
    enabled,
    staleTime: 30_000,
    queryFn: async (): Promise<CustomFieldDef[]> => {
      try {
        const r = await apiClient.get<{ data: { definicoes: CustomFieldDef[] } }>("/api/v1/contact-fields");
        return r.data?.definicoes ?? [];
      } catch {
        return [];
      }
    },
  });
}
