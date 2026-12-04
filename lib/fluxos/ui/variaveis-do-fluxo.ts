/**
 * O que o fluxo em edição já oferece como variável, para o seletor da tela: os nomes definidos por ações
 * "Definir variável do fluxo" (`{{var.nome}}`) e os passos "Chamar uma URL" (`{{<id>.campo}}`, a resposta). Puro.
 */
import type { NoDoFluxo } from "../schema";

export interface VariaveisDoFluxo {
  /** Nomes de `definir_variavel`, sem repetir, na ordem em que aparecem. */
  variaveis: string[];
  /** Os passos HTTP: `id` entra em `{{<id>.campo}}`; `rotulo` diz de qual chamada se trata. */
  respostasDeUrl: { id: string; rotulo: string }[];
}

export const SEM_VARIAVEIS: VariaveisDoFluxo = { variaveis: [], respostasDeUrl: [] };

export function variaveisDoFluxo(nos: readonly NoDoFluxo[]): VariaveisDoFluxo {
  const variaveis: string[] = [];
  const respostasDeUrl: VariaveisDoFluxo["respostasDeUrl"] = [];
  for (const n of nos) {
    if (n.tipo === "acoes") {
      for (const a of n.lista) {
        if (a.tipo === "definir_variavel" && /^\w+$/.test(a.nome) && !variaveis.includes(a.nome)) variaveis.push(a.nome);
      }
    } else if (n.tipo === "http") {
      respostasDeUrl.push({ id: n.id, rotulo: `${n.metodo} ${n.url}`.slice(0, 60) });
    }
  }
  return { variaveis, respostasDeUrl };
}
