/**
 * O RELATÓRIO de um fluxo: quantas pessoas passaram por cada gatilho e por cada node, e QUEM são. É PURO — o que
 * lê o banco é `store.ts` — e tem uma regra só, usada pelos números do canvas e pela lista que abre ao clicar
 * neles: se o número diz 7, a lista tem 7 pessoas. Duas contas separadas, uma para o contador e outra para a
 * lista, divergiriam no primeiro caso de canto.
 *
 * COMO UMA EXECUÇÃO É CLASSIFICADA EM UM NODE (pelo ÚLTIMO registro dela naquele node):
 *  - `esperando`: é onde ela está parada agora;
 *  - `sucessos`: o último registro é `feito`, ou é uma espera que já foi respondida (a execução seguiu em frente);
 *  - `erros`: o último registro é `falhou` (se ela tentou de novo e deu certo, o último é `feito`);
 *  - nenhum dos três (`balde: null`): passou por ali mas foi cancelada parada nele.
 * `entraram` é todo mundo que tocou o node, esteja em qual balde estiver.
 *
 * Antes desta regra, o node de uma mensagem com botão nunca contava a pessoa que clicou: o registro dele ficava
 * `esperando` para sempre, e quem seguiu em frente não era contada em lugar nenhum.
 *
 * GATILHO: a execução guarda qual gatilho a abriu (`contexto._gatilhoId`). Execução antiga, de antes disso, só
 * se atribui quando o fluxo tem UM gatilho; com vários, ela entra no total e em nenhum gatilho em particular.
 */
import type { PassoDoHistorico } from "./executor";

/** Identifica "todos os gatilhos juntos": o total de execuções do fluxo. */
export const TODOS_OS_GATILHOS = "*";

export type Aba = "entraram" | "sucessos" | "esperando" | "erros";
export type Balde = "sucessos" | "esperando" | "erros" | null;

export interface ExecucaoLida {
  id: string;
  contactId: string;
  estado: string;
  noAtual: string | null;
  motivo: string | null;
  historico: PassoDoHistorico[];
  contexto: Record<string, unknown> | null;
  criadaEm: string | null;
  atualizadaEm: string | null;
}

export interface ContadorDoNo {
  entraram: number;
  passaram: number;
  esperando: number;
  falhas: number;
}

export function gatilhoDaExecucao(e: ExecucaoLida, gatilhoIds: readonly string[]): string | null {
  const g = e.contexto?._gatilhoId;
  if (typeof g === "string" && gatilhoIds.includes(g)) return g;
  return gatilhoIds.length === 1 ? gatilhoIds[0]! : null;
}

function baldeDoEstado(estado: string): Balde {
  if (estado === "concluida") return "sucessos";
  if (estado === "esperando") return "esperando";
  if (estado === "falhou") return "erros";
  return null;
}

/** Onde esta execução está em relação ao node (ou gatilho) `no`: se tocou nele e em qual balde cai. */
export function situacaoNoNo(e: ExecucaoLida, no: string, gatilhoIds: readonly string[]): { tocou: boolean; balde: Balde } {
  if (no === TODOS_OS_GATILHOS) return { tocou: true, balde: baldeDoEstado(e.estado) };
  if (gatilhoIds.includes(no)) {
    return gatilhoDaExecucao(e, gatilhoIds) === no ? { tocou: true, balde: baldeDoEstado(e.estado) } : { tocou: false, balde: null };
  }
  const historico = Array.isArray(e.historico) ? e.historico : [];
  const registros = historico.filter((p) => p.no === no);
  const paradaAgora = e.estado === "esperando" && e.noAtual === no;
  if (registros.length === 0 && !paradaAgora) return { tocou: false, balde: null };
  if (paradaAgora) return { tocou: true, balde: "esperando" };
  const ultimo = registros[registros.length - 1]!;
  if (ultimo.estado === "falhou") return { tocou: true, balde: "erros" };
  if (ultimo.estado === "feito") return { tocou: true, balde: "sucessos" };
  // `esperando` que já não é a espera de agora: a pessoa respondeu e a execução seguiu (a menos que tenha sido cancelada ali).
  return { tocou: true, balde: e.estado === "cancelada" ? null : "sucessos" };
}

/** A execução pertence a esta aba do node? */
export function entraNaAba(situacao: { tocou: boolean; balde: Balde }, aba: Aba): boolean {
  if (!situacao.tocou) return false;
  return aba === "entraram" ? true : situacao.balde === aba;
}

/** O contador de cada node e de cada gatilho (e o total, em `*`), sobre TODAS as execuções recebidas. */
export function contarPorNo(execucoes: ExecucaoLida[], gatilhoIds: readonly string[] = []): Record<string, ContadorDoNo> {
  const saida: Record<string, ContadorDoNo> = {};
  const de = (no: string) => (saida[no] ??= { entraram: 0, passaram: 0, esperando: 0, falhas: 0 });
  const somar = (no: string, balde: Balde) => {
    const c = de(no);
    c.entraram += 1;
    if (balde === "sucessos") c.passaram += 1;
    else if (balde === "esperando") c.esperando += 1;
    else if (balde === "erros") c.falhas += 1;
  };

  for (const e of execucoes) {
    somar(TODOS_OS_GATILHOS, baldeDoEstado(e.estado));
    const g = gatilhoDaExecucao(e, gatilhoIds);
    if (g) somar(g, baldeDoEstado(e.estado));

    const nos = new Set<string>();
    if (Array.isArray(e.historico)) for (const p of e.historico) nos.add(p.no);
    if (e.estado === "esperando" && e.noAtual) nos.add(e.noAtual);
    for (const no of nos) {
      // O gatilho que respondeu o comentário publicamente aparece no histórico com o id dele: já foi contado acima.
      if (gatilhoIds.includes(no)) continue;
      somar(no, situacaoNoNo(e, no, gatilhoIds).balde);
    }
  }
  return saida;
}

export interface PessoaDoRelatorio {
  contactId: string;
  /** Quantas vezes passou (execuções distintas). */
  vezes: number;
  ultimaEm: string | null;
  /** O balde da passagem mais recente. */
  balde: Balde;
  estadoDaUltima: string;
  motivoDaUltima: string | null;
  execucaoDaUltima: string;
}

/**
 * As pessoas de uma aba de um node: UMA linha por contato (a passagem mais recente manda), da mais nova para a
 * mais antiga. `execucoes` já vem da mais nova para a mais antiga.
 */
export function pessoasDoNo(execucoes: ExecucaoLida[], no: string, aba: Aba, gatilhoIds: readonly string[] = []): PessoaDoRelatorio[] {
  const porContato = new Map<string, PessoaDoRelatorio>();
  for (const e of execucoes) {
    const s = situacaoNoNo(e, no, gatilhoIds);
    if (!entraNaAba(s, aba)) continue;
    const ja = porContato.get(e.contactId);
    if (ja) {
      ja.vezes += 1;
      continue;
    }
    porContato.set(e.contactId, {
      contactId: e.contactId,
      vezes: 1,
      ultimaEm: e.criadaEm,
      balde: s.balde,
      estadoDaUltima: e.estado,
      motivoDaUltima: e.motivo,
      execucaoDaUltima: e.id,
    });
  }
  return [...porContato.values()];
}

/** As variáveis da execução que cabem numa tela: sem as chaves internas (`_...`), que são do motor. */
export function variaveisVisiveis(contexto: Record<string, unknown> | null): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(contexto ?? {})) if (!k.startsWith("_")) saida[k] = v;
  return saida;
}

/**
 * O RESUMO de um fluxo para a lista: um punhado de números que cabem num card, sobre as execuções dele.
 *
 *  - `entraram`: toda passagem de uma pessoa pelo fluxo;
 *  - `concluidas` / `esperando` / `falhas`: onde cada uma está agora;
 *  - `aguardaram`: as que chegaram a uma espera (resposta, clique, tempo) — o universo da taxa;
 *  - `continuaram`: as que, depois da espera, seguiram em frente (clicaram, responderam ou o prazo venceu e o
 *    fluxo tomou o desvio dele). O histórico não distingue "clicou" de "prazo venceu", então o número não
 *    promete clique: o detalhe por botão está no canvas (`RelatorioDoNo`).
 *
 * `taxa_continuaram` é `continuaram / aguardaram` em 0..1, ou `null` quando ninguém chegou a uma espera
 * (dividir por zero viraria "0%", que mente: não houve a quem perguntar).
 */
export interface ResumoDoFluxo {
  entraram: number;
  concluidas: number;
  esperando: number;
  falhas: number;
  aguardaram: number;
  continuaram: number;
  taxa_continuaram: number | null;
}

export const RESUMO_VAZIO: ResumoDoFluxo = { entraram: 0, concluidas: 0, esperando: 0, falhas: 0, aguardaram: 0, continuaram: 0, taxa_continuaram: null };

type ParaResumir = Pick<ExecucaoLida, "estado" | "noAtual" | "historico">;

/** Esta execução passou por uma espera e já saiu dela? */
function continuouDepoisDeEsperar(e: ParaResumir): { aguardou: boolean; continuou: boolean } {
  const historico = Array.isArray(e.historico) ? e.historico : [];
  let ultimaEspera = -1;
  historico.forEach((p, i) => {
    if (p.estado === "esperando") ultimaEspera = i;
  });
  if (ultimaEspera === -1) return { aguardou: e.estado === "esperando", continuou: false };
  // Parada agora naquela mesma espera: ainda não saiu.
  const paradaNela = e.estado === "esperando" && historico[ultimaEspera]!.no === e.noAtual && ultimaEspera === historico.length - 1;
  if (paradaNela) return { aguardou: true, continuou: false };
  // Cancelada parada na espera (fluxo republicado sem o nó, por exemplo): não seguiu.
  if (e.estado === "cancelada" && ultimaEspera === historico.length - 1) return { aguardou: true, continuou: false };
  return { aguardou: true, continuou: true };
}

export function resumirExecucoes(execucoes: readonly ParaResumir[]): ResumoDoFluxo {
  const r: ResumoDoFluxo = { ...RESUMO_VAZIO };
  for (const e of execucoes) {
    r.entraram += 1;
    if (e.estado === "concluida") r.concluidas += 1;
    else if (e.estado === "esperando") r.esperando += 1;
    else if (e.estado === "falhou") r.falhas += 1;
    const { aguardou, continuou } = continuouDepoisDeEsperar(e);
    if (aguardou) r.aguardaram += 1;
    if (continuou) r.continuaram += 1;
  }
  r.taxa_continuaram = r.aguardaram > 0 ? r.continuaram / r.aguardaram : null;
  return r;
}
