"use client";

import { createContext } from "react";

import type { Gatilho, Ligacao, TipoDeNo } from "@/lib/fluxos/schema";

/** O que o cartão do canvas precisa saber do canvas, sem prop-drilling pelo React Flow. */
export interface ContextoDoCanvas {
  ligacoes: Ligacao[];
  avisos: Record<string, string[]>;
  /** @ de cada conta conectada, pelo id: o gatilho mostra em qual conta vale. */
  contas: Record<string, string>;
  /** Todos os gatilhos do fluxo: o node de gatilho lista cada um. */
  gatilhos: Gatilho[];
  /** Cria um passo ligado à porta (`de`, `porta`). */
  adicionar(de: string, porta: string, tipo: TipoDeNo): void;
}

export const ContextoDoCanvasCtx = createContext<ContextoDoCanvas | null>(null);
