/**
 * O QUE UM FLUXO DEIXA NA FICHA. Dado o que a rodada fez (os passos novos do histórico e como terminou),
 * decide as linhas da timeline do contato e do negócio. É PURO: quem grava é `registrarAtividadeDoContato`.
 *
 * Só entra o que a pessoa do outro lado SENTIU ou o que muda a ficha: mensagem enviada, resposta pública,
 * etiqueta e falha. Condição, sorteio e espera são o caminho interno do grafo e ficam no relatório da
 * execução (`/app/fluxos`), não na ficha: viravam ruído que esconde o que importa.
 *
 * NUNCA leva o texto da mensagem nem o do comentário: a linha aparece na tela, em captura e na exportação
 * da LGPD. Só o que foi feito e por qual fluxo.
 */
import type { PassoDoHistorico } from "./executor";
import type { Fluxo } from "./schema";

export type TipoDeAtividadeDeFluxo = "flow_started" | "flow_action" | "flow_finished" | "tag_added" | "tag_removed";

export interface AtividadeDeFluxo {
  type: TipoDeAtividadeDeFluxo;
  reason: string;
  payload: Record<string, unknown>;
}

export type FimDaRodada = "concluida" | "falhou" | "cancelada" | "parada";

export interface EntradaDaRodada {
  fluxo: Pick<Fluxo, "nome" | "nos">;
  execucaoId: string;
  /** Só os passos desta rodada: o chamador corta o histórico que a execução já tinha. */
  novos: PassoDoHistorico[];
  /** Verdadeiro na primeira rodada da execução. */
  inicio?: boolean;
  fim: FimDaRodada;
  motivo?: string | null;
}

const MOTIVOS_DE_CANCELAMENTO: Record<string, string> = {
  fluxo_desativado: "o fluxo foi desativado",
};

function cortar(texto: string, max = 160): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

export function atividadesDaRodada(e: EntradaDaRodada): AtividadeDeFluxo[] {
  const nome = e.fluxo.nome;
  const base = { execucao_id: e.execucaoId, fluxo: nome };
  const saida: AtividadeDeFluxo[] = [];

  if (e.inicio) saida.push({ type: "flow_started", reason: `Entrou no fluxo "${nome}"`, payload: base });

  for (const p of e.novos) {
    if (p.estado === "falhou") {
      saida.push({
        type: "flow_action",
        reason: cortar(`O fluxo "${nome}" falhou num passo (${p.tipo})${p.detalhe ? `: ${p.detalhe}` : ""}`),
        payload: { ...base, no: p.no, acao: p.tipo, resultado: "falhou" },
      });
      continue;
    }
    // Mensagem com botão PARA esperando o clique (`esperando`): a DM já saiu, e é isso que a ficha conta.
    if (p.estado !== "feito" && !(p.estado === "esperando" && p.tipo === "mensagem")) continue;

    if (p.tipo === "mensagem") {
      saida.push({ type: "flow_action", reason: `Mensagem enviada pelo fluxo "${nome}"`, payload: { ...base, no: p.no, acao: "mensagem", resultado: "feito" } });
    } else if (p.tipo === "responder_comentario") {
      saida.push({ type: "flow_action", reason: `Resposta pública ao comentário, pelo fluxo "${nome}"`, payload: { ...base, no: p.no, acao: "resposta_publica", resultado: "feito" } });
    } else if (p.tipo === "acoes") {
      const no = e.fluxo.nos.find((n) => n.id === p.no);
      if (no?.tipo !== "acoes") continue;
      for (const a of no.lista) {
        if (a.tipo !== "adicionar_etiqueta" && a.tipo !== "remover_etiqueta") continue;
        const adicionou = a.tipo === "adicionar_etiqueta";
        saida.push({ type: adicionou ? "tag_added" : "tag_removed", reason: `Etiqueta "${a.etiqueta}" ${adicionou ? "adicionada" : "removida"} pelo fluxo "${nome}"`, payload: { ...base, no: p.no, etiqueta: a.etiqueta } });
      }
    } else if (p.tipo === "agente_ia") {
      saida.push({ type: "flow_action", reason: `Conversa passada ao agente de IA pelo fluxo "${nome}"`, payload: { ...base, no: p.no, acao: "agente_ia", resultado: "feito" } });
    } else if (p.tipo === "etiquetar") {
      const no = e.fluxo.nos.find((n) => n.id === p.no);
      if (no?.tipo !== "etiquetar") continue;
      const adicionou = no.acao !== "remover";
      saida.push({
        type: adicionou ? "tag_added" : "tag_removed",
        reason: `Etiqueta "${no.etiqueta}" ${adicionou ? "adicionada" : "removida"} pelo fluxo "${nome}"`,
        payload: { ...base, no: p.no, etiqueta: no.etiqueta },
      });
    }
  }

  if (e.fim === "concluida") {
    saida.push({ type: "flow_finished", reason: `O fluxo "${nome}" terminou`, payload: { ...base, resultado: "concluida" } });
  } else if (e.fim === "falhou") {
    saida.push({
      type: "flow_finished",
      reason: cortar(`O fluxo "${nome}" parou com erro${e.motivo ? `: ${e.motivo}` : ""}`),
      payload: { ...base, resultado: "falhou" },
    });
  } else if (e.fim === "cancelada") {
    const porque = e.motivo ? (MOTIVOS_DE_CANCELAMENTO[e.motivo] ?? e.motivo) : null;
    saida.push({
      type: "flow_finished",
      reason: cortar(`O fluxo "${nome}" foi cancelado${porque ? `: ${porque}` : ""}`),
      payload: { ...base, resultado: "cancelada" },
    });
  }
  return saida;
}
