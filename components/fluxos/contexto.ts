"use client";

import { createContext } from "react";

import type { ContadorDoNo } from "@/hooks/fluxos/useFluxos";
import type { Canal } from "@/lib/fluxos/canais";
import type { Gatilho, Ligacao, TipoDeNo } from "@/lib/fluxos/schema";

/** As abas do log de um node. */
export type AbaDoLog = "entraram" | "sucessos" | "esperando" | "erros";

/** O que o cartão do canvas precisa saber do canvas, sem prop-drilling pelo React Flow. */
export interface ContextoDoCanvas {
  ligacoes: Ligacao[];
  avisos: Record<string, string[]>;
  /** @ de cada conta conectada, pelo id: o gatilho mostra em qual conta vale. */
  contas: Record<string, string>;
  /** Todos os gatilhos do fluxo: o node de gatilho lista cada um. */
  gatilhos: Gatilho[];
  /** Os canais em que o fluxo vale (pelas contas dos gatilhos): o ícone dos passos e o que o catálogo oferece. */
  canaisDoFluxo: Canal[];
  /** A rede de cada conta conectada, pelo id. */
  canalDaConta: Record<string, Canal>;
  /** O contador de cada node, pelo id. */
  contadores: Record<string, ContadorDoNo>;
  /** Abre o log de quem passou por este node. */
  verLog(no: string, aba?: AbaDoLog): void;
  /** Exclui o passo (a lixeira que aparece acima do node selecionado). */
  remover(id: string): void;
  duplicar(id: string): void;
  /** Cria um passo ligado à porta (`de`, `porta`). */
  adicionar(de: string, porta: string, tipo: TipoDeNo): void;
}

export const ContextoDoCanvasCtx = createContext<ContextoDoCanvas | null>(null);
