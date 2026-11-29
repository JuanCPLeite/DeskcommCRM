/**
 * O `Fluxo` visto como nós e arestas do React Flow. É só uma LEITURA: o canvas nunca guarda grafo próprio, e
 * cada gesto volta ao `Fluxo` por `editar.ts`. Por isso não há `canvasParaFluxo`: o que o React Flow avisa
 * (mover, ligar, apagar) é traduzido gesto a gesto, sem reconstruir o grafo a partir de pedaços.
 */
import type { Edge, Node } from "@xyflow/react";

import type { Fluxo, Gatilho, NoDoFluxo } from "../schema";
import { posicoes } from "./editar";

export interface DadosDoNo extends Record<string, unknown> {
  tipoDoNo: "gatilho" | NoDoFluxo["tipo"];
  ref: Gatilho | NoDoFluxo;
}

export type NoDoCanvas = Node<DadosDoNo, "fluxo">;
export type ArestaDoCanvas = Edge<{ erro: boolean }>;

export function fluxoParaCanvas(f: Fluxo): { nodes: NoDoCanvas[]; edges: ArestaDoCanvas[] } {
  const pos = posicoes(f);
  const nodes: NoDoCanvas[] = [
    // Os gatilhos vivem num node só (o primeiro): cada um é uma linha dentro dele, e todos seguem o mesmo caminho.
    ...f.gatilhos.slice(0, 1).map((g) => ({ id: g.id, type: "fluxo" as const, position: pos[g.id]!, data: { tipoDoNo: "gatilho" as const, ref: g } })),
    ...f.nos.map((n) => ({ id: n.id, type: "fluxo" as const, position: pos[n.id]!, data: { tipoDoNo: n.tipo, ref: n } })),
  ];
  const secundarios = new Set(f.gatilhos.slice(1).map((g) => g.id));
  const edges: ArestaDoCanvas[] = f.ligacoes
    .filter((l): l is typeof l & { para: string } => l.para !== null && !secundarios.has(l.de))
    .map((l) => ({
      id: `${l.de}:${l.porta}`,
      source: l.de,
      sourceHandle: l.porta,
      target: l.para,
      targetHandle: "entrada",
      type: "smoothstep",
      data: { erro: l.porta === "erro" },
    }));
  return { nodes, edges };
}
