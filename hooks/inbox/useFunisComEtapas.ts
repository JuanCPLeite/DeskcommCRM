"use client";
import { useQuery } from "@tanstack/react-query";

import { apiClient } from "@/lib/api/client";

export interface FunilComEtapas {
  id: string;
  name: string;
  stages: { id: string; name: string }[];
}

/** Funis e etapas para o filtro "Negócio na etapa" do Inbox (`enabled` = só quando o painel já abriu). */
export function useFunisComEtapas(enabled: boolean) {
  return useQuery({
    queryKey: ["pipelines", "etapas"],
    queryFn: async () => (await apiClient.get<{ data: FunilComEtapas[] }>("/api/v1/pipelines/etapas")).data,
    enabled,
    staleTime: 60_000,
  });
}
