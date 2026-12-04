/**
 * O DISPARO dos fluxos: recebe um evento já resolvido (comentário, DM, resposta a Story, clique de botão) e
 * decide entre INICIAR uma execução, RETOMAR a que está parada esperando essa pessoa, ou NADA. Também é a
 * porta do cron para acordar as esperas (`retomarExecucao`).
 *
 * O que impede o desastre, cada coisa com teste:
 *  - o mesmo comentário entregue duas vezes abre UMA execução (`unique` no banco, capturado como duplicata);
 *  - o comentário da PRÓPRIA conta (a resposta pública que o fluxo deu) não dispara nada: sem laço;
 *  - o clique só acorda a execução do MESMO contato e da MESMA conta, pelo id que vai no payload do botão;
 *  - duas retomadas ao mesmo tempo (duplo toque, cron junto com a resposta): só uma assume a execução;
 *  - fluxo desativado ou republicado sem o nó em que a pessoa parou: cancela ou falha com motivo, sem enviar.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { origemDoEvento, primeiroFluxoQueCasa, type EventoDoFluxo } from "./casar";
import { executar, primeiroNo, type EstadoDaExecucao, type PortasDoFluxo } from "./executor";
import {
  abrirExecucao,
  assumirExecucao,
  contextoDoJson,
  contextoParaJson,
  execucaoEsperando,
  execucaoParadaPorId,
  fixarMidiaDoGatilho,
  gravarEstado,
  jaPassouPorFluxo,
  listarAtivosDaConta,
  publicadoAtual,
  type ExecucaoParada,
  type FluxoAtivo,
  type NovoEstado,
} from "./store";
import { MIDIA_PROXIMA, type Fluxo } from "./schema";
import { atividadesDaRodada, type AtividadeDeFluxo, type FimDaRodada } from "./timeline";

export interface EventoDeEntrada {
  organizationId: string;
  contaId: string;
  participanteId: string;
  /** `postback` é o clique num botão; nunca inicia fluxo, só retoma. */
  tipo: "comentario" | "dm" | "resposta_story" | "postback" | "webhook" | "manual" | "etiqueta_adicionada" | "contato_criado" | "campo_alterado";
  /** Só em "campo_alterado": os campos do contato que acabaram de mudar. */
  campos?: string[];
  /** Só nos gatilhos sem texto (webhook, manual): o fluxo que a URL ou o botão chamou. Vazio = qualquer. */
  fluxoId?: string | null;
  /** Variáveis que o fluxo enxerga como {{chave.campo}} (o webhook entrega o corpo mapeado em `webhook`). */
  vars?: Record<string, unknown>;
  /** Só em "etiqueta_adicionada": as etiquetas que acabaram de entrar. */
  etiquetas?: string[];
  texto: string | null;
  midiaId: string | null;
  produto: string | null;
  aoVivo: boolean;
  comentarioId: string | null;
  /** O id do comentário ou da mensagem: a chave de idempotência. */
  mid: string;
  payload: string | null;
  enviadoEm: Date;
}

export interface ContatoDoDisparo {
  contactId: string;
  nome: string | null;
  usuario: string | null;
  etiquetas: string[];
  /** `contacts.custom_fields` de agora: alimenta `{{campo.chave}}`. */
  campos: Record<string, unknown>;
}

export interface ArgsDasPortas {
  execucaoId: string;
  /** O contato do CRM: é nele que as etiquetas do fluxo são gravadas. */
  contactId: string;
  participanteId: string;
  comentarioId: string | null;
  /** Quando a pessoa escreveu pela última vez (abre a janela de 24 h); `null` = sem registro. */
  ultimaMensagemEm: Date | null;
}

export interface DepsDoDisparo {
  db: SupabaseClient;
  organizationId: string;
  agora(): Date;
  /** Hora local do atendimento (0 a 23), para as condições de horário. */
  hora(): number;
  /** Acha (ou cria) o contato de quem interagiu. Só é chamado quando há o que fazer com ele. */
  contato(e: EventoDeEntrada): Promise<ContatoDoDisparo>;
  /** O contato VIVO, para retomar: o nome e as etiquetas de agora (a execução não os guarda). */
  contatoPorId(contactId: string): Promise<Omit<ContatoDoDisparo, "contactId">>;
  portas(args: ArgsDasPortas): PortasDoFluxo;
  /** Quais fluxos ativos valem para esta conta. Ausente = o padrão (gatilho da conta, ou de todas as contas). O WhatsApp só aceita o gatilho que escolheu o número. */
  listarAtivos?(contaId: string): Promise<FluxoAtivo[]>;
  /**
   * Deixa o rastro da rodada na timeline do contato e do negócio. Opcional: o teste do motor não precisa
   * dela, e uma falha aqui NUNCA muda o resultado do fluxo (a timeline descreve o que já aconteceu).
   */
  registrarTimeline?(contactId: string, execucaoId: string, atividades: AtividadeDeFluxo[]): Promise<void>;
  /** Quando a publicação foi ao ar (Graph). Só é chamada quando um gatilho espera "a próxima publicação". */
  midiaPublicadaEm?(midiaId: string): Promise<Date | null>;
}

export type ResultadoDoDisparo = {
  acao: "nenhum_fluxo" | "duplicado" | "iniciada" | "retomada" | "ignorado";
  execucao?: string;
  fim?: "concluida" | "falhou" | "parada" | "cancelada";
  motivo?: string;
};

/** O que a execução precisa lembrar além do contexto das condições. Mora no mesmo JSON, em chaves próprias. */
interface Extras {
  participanteId: string;
  comentarioId: string | null;
  ultimaMensagemEm: string | null;
  /** O gatilho que abriu a execução: o relatório conta por gatilho. `null` nas execuções de antes disto. */
  gatilhoId: string | null;
}

function extrasDoJson(j: unknown): Extras {
  const o = (j ?? {}) as Record<string, unknown>;
  return {
    participanteId: typeof o._participanteId === "string" ? o._participanteId : "",
    comentarioId: typeof o._comentarioId === "string" ? o._comentarioId : null,
    ultimaMensagemEm: typeof o._ultimaMensagemEm === "string" ? o._ultimaMensagemEm : null,
    gatilhoId: typeof o._gatilhoId === "string" ? o._gatilhoId : null,
  };
}

function extrasParaJson(x: Extras): Record<string, unknown> {
  return { _participanteId: x.participanteId, _comentarioId: x.comentarioId, _ultimaMensagemEm: x.ultimaMensagemEm, _gatilhoId: x.gatilhoId };
}

export function eventoDoFluxo(e: EventoDeEntrada): EventoDoFluxo {
  return {
    tipo: e.tipo === "postback" ? "dm" : e.tipo,
    etiquetas: e.etiquetas,
    campos: e.campos,
    texto: e.texto ?? "",
    midiaId: e.midiaId,
    produto: e.produto,
    aoVivo: e.aoVivo,
  };
}

/** Entrega à timeline o que a rodada fez. Nunca lança: a ficha descreve o fluxo, não o governa. */
async function registrarRodada(
  deps: DepsDoDisparo,
  contactId: string,
  execucaoId: string,
  fluxo: Pick<Fluxo, "nome" | "nos">,
  novos: EstadoDaExecucao["historico"],
  inicio: boolean,
  fim: FimDaRodada,
  motivo?: string | null,
): Promise<void> {
  if (!deps.registrarTimeline) return;
  const atividades = atividadesDaRodada({ fluxo, execucaoId, novos, inicio, fim, motivo });
  if (atividades.length === 0) return;
  try {
    await deps.registrarTimeline(contactId, execucaoId, atividades);
  } catch {
    // A própria `registrarTimeline` já registra a falha; aqui só se garante que ela não sobe.
  }
}

/** Roda o fluxo a partir do estado e grava onde ele parou, terminou ou falhou. */
async function rodarEGravar(
  deps: DepsDoDisparo,
  fluxo: Fluxo,
  execucaoId: string,
  contactId: string,
  estado: EstadoDaExecucao,
  extras: Extras,
  entrada?: { porta: string },
  respostaPublica?: { gatilhoId: string; textos: string[] },
  inicio = false,
): Promise<{ fim: "concluida" | "falhou" | "parada"; motivo?: string }> {
  const jaTinha = estado.historico.length;
  const portas = deps.portas({
    execucaoId,
    contactId,
    participanteId: extras.participanteId,
    comentarioId: extras.comentarioId,
    ultimaMensagemEm: extras.ultimaMensagemEm ? new Date(extras.ultimaMensagemEm) : null,
  });
  const r = await executar(fluxo, estado, portas, entrada, { respostaPublica });
  const contexto = { ...contextoParaJson(r.estado.contexto), ...extrasParaJson(extras) };
  const base: Pick<NovoEstado, "historico" | "contexto"> = { historico: r.estado.historico, contexto };

  if (r.fim === "parada") {
    const p = r.parada;
    const espera: Pick<NovoEstado, "esperaPor" | "acordarEm"> =
      p.tipo === "esperar_tempo"
        ? { esperaPor: "tempo", acordarEm: p.acordarEm }
        : { esperaPor: p.tipo === "esperar_resposta" ? "resposta" : "clique", acordarEm: p.ate };
    await gravarEstado(deps.db, deps.organizationId, execucaoId, { ...base, ...espera, estado: "esperando", noAtual: r.estado.noAtual });
    await registrarRodada(deps, contactId, execucaoId, fluxo, r.estado.historico.slice(jaTinha), inicio, "parada");
    return { fim: "parada" };
  }
  await gravarEstado(deps.db, deps.organizationId, execucaoId, {
    ...base,
    esperaPor: null,
    acordarEm: null,
    estado: r.fim,
    noAtual: r.fim === "concluida" ? null : r.estado.noAtual,
    motivo: r.motivo ?? null,
  });
  await registrarRodada(deps, contactId, execucaoId, fluxo, r.estado.historico.slice(jaTinha), inicio, r.fim, r.motivo);
  return r.fim === "falhou" ? { fim: "falhou", motivo: r.motivo } : { fim: "concluida" };
}

/**
 * Acorda uma execução parada: o clique (`botao:<id>`), a resposta em texto (`saida`), o tempo que passou
 * (`saida`) ou o prazo que venceu (`tempo_esgotado`). Quem chama já provou que a execução é desta organização.
 */
export async function retomarExecucao(
  deps: DepsDoDisparo,
  exec: ExecucaoParada,
  entrada: { porta: string },
  ultimaMensagemEm?: Date | null,
): Promise<ResultadoDoDisparo> {
  const org = deps.organizationId;
  if (!(await assumirExecucao(deps.db, org, exec.id))) return { acao: "ignorado", motivo: "ja_assumida" };

  const atual = await publicadoAtual(deps.db, org, exec.fluxoId);
  const extras = { ...extrasDoJson(exec.contexto) };
  if (ultimaMensagemEm) extras.ultimaMensagemEm = ultimaMensagemEm.toISOString();

  if (!atual || !atual.ativo) {
    await gravarEstado(deps.db, org, exec.id, {
      estado: "cancelada",
      noAtual: exec.noAtual,
      esperaPor: null,
      acordarEm: null,
      historico: exec.historico,
      contexto: (exec.contexto ?? {}) as Record<string, unknown>,
      motivo: "fluxo_desativado",
    });
    // Fluxo apagado não tem nome para dizer; o rótulo neutro é honesto e a linha continua existindo.
    await registrarRodada(deps, exec.contactId, exec.id, { nome: atual?.fluxo.nome ?? "removido", nos: [] }, [], false, "cancelada", "fluxo_desativado");
    return { acao: "retomada", execucao: exec.id, fim: "cancelada", motivo: "fluxo_desativado" };
  }

  const vivo = await deps.contatoPorId(exec.contactId);
  const contexto = { ...contextoDoJson(exec.contexto), nome: vivo.nome, usuario: vivo.usuario, etiquetas: new Set(vivo.etiquetas), campos: vivo.campos };
  const estado: EstadoDaExecucao = { noAtual: exec.noAtual, contexto, historico: exec.historico, passos: 0 };
  // `repetir` roda o PRÓPRIO nó em que a execução parou (a que falhou, depois do ajuste); as outras portas saem dele.
  const r = await rodarEGravar(deps, atual.fluxo, exec.id, exec.contactId, estado, extras, entrada.porta === "repetir" ? undefined : entrada);
  return { acao: "retomada", execucao: exec.id, ...r };
}

const PAYLOAD_DE_FLUXO = /^fluxo:([^:]+):([^:]+)$/;

export async function dispararFluxos(deps: DepsDoDisparo, e: EventoDeEntrada): Promise<ResultadoDoDisparo> {
  const org = deps.organizationId;
  // O comentário da própria conta é a resposta pública que o fluxo deu: tratá-lo como evento faria um laço.
  if (e.participanteId === e.contaId) return { acao: "ignorado", motivo: "proprio_perfil" };

  let contato: ContatoDoDisparo | null = null;
  const contatoDe = async () => (contato ??= await deps.contato(e));

  if (e.tipo === "postback") {
    const m = PAYLOAD_DE_FLUXO.exec(e.payload ?? "");
    // Botão de outro uso (menu antigo, outro app): não é nosso, não inicia nem retoma nada.
    if (!m) return { acao: "ignorado", motivo: "payload_de_outro_uso" };
    const c = await contatoDe();
    const parada = await execucaoParadaPorId(deps.db, org, m[1]!, c.contactId, e.contaId);
    if (!parada) return { acao: "ignorado", motivo: "clique_sem_execucao" };
    return retomarExecucao(deps, parada, { porta: `botao:${m[2]}` }, e.enviadoEm);
  }

  // Uma resposta em texto a quem está esperando (botão ou pergunta) é dessa conversa: não começa outro fluxo.
  if (e.tipo === "dm" || e.tipo === "resposta_story") {
    const c = await contatoDe();
    // O toque numa resposta rápida chega como DM com o payload do chip: sai pela porta daquele chip. Se a execução
    // já não espera (o chip velho de uma conversa encerrada), cai no caminho comum: é só uma mensagem.
    const rapida = PAYLOAD_DE_FLUXO.exec(e.payload ?? "");
    if (rapida) {
      const parada = await execucaoParadaPorId(deps.db, org, rapida[1]!, c.contactId, e.contaId);
      if (parada) return retomarExecucao(deps, parada, { porta: `rapida:${rapida[2]}` }, e.enviadoEm);
    }
    const esperando = await execucaoEsperando(deps.db, org, c.contactId, e.contaId);
    if (esperando) return retomarExecucao(deps, esperando, { porta: "saida" }, e.enviadoEm);
  }

  const evento = eventoDoFluxo(e);
  const todos = deps.listarAtivos ? await deps.listarAtivos(e.contaId) : await listarAtivosDaConta(deps.db, org, e.contaId);
  const ativos = e.fluxoId ? todos.filter((a) => a.id === e.fluxoId) : todos;
  // "A próxima publicação" precisa saber QUANDO a publicação deste comentário foi ao ar; sem gatilho assim, nem pergunta.
  const esperaProxima = e.tipo === "comentario" && e.midiaId && ativos.some((a) => a.fluxo.gatilhos.some((g) => g.midia === MIDIA_PROXIMA));
  if (esperaProxima && deps.midiaPublicadaEm) {
    try {
      evento.midiaEm = await deps.midiaPublicadaEm(e.midiaId!);
    } catch {
      // Sem a data não dá para provar que a publicação é nova: o gatilho "próxima" não casa, e os outros seguem.
      evento.midiaEm = null;
    }
  }
  const achou = primeiroFluxoQueCasa(ativos.map((a) => ({ fluxo: a.fluxo, id: a.id, versao: a.versao })), evento);
  if (!achou) return { acao: "nenhum_fluxo" };
  const gatilhoQueCasou = achou.item.fluxo.gatilhos.find((g) => g.id === achou.gatilhoId);
  if (gatilhoQueCasou?.midia === MIDIA_PROXIMA && e.midiaId) {
    // A próxima chegou: dali em diante o gatilho vale só para ela. Falhar em fixar não impede esta execução.
    try {
      await fixarMidiaDoGatilho(deps.db, org, achou.item.id, achou.gatilhoId, e.midiaId);
    } catch {
      // O comentário seguinte tenta de novo.
    }
  }

  const c = await contatoDe();
  const primeiraVez = !(await jaPassouPorFluxo(deps.db, org, c.contactId));
  const ctx = {
    origem: origemDoEvento(evento),
    palavra: achou.palavra,
    primeiraVez,
    etiquetas: new Set(c.etiquetas),
    campos: c.campos,
    nome: c.nome,
    usuario: c.usuario,
    hora: deps.hora(),
    texto: e.texto ?? "",
    vars: e.vars ?? {},
  };
  const extras: Extras = {
    participanteId: e.participanteId,
    comentarioId: e.comentarioId,
    // Comentário não abre a janela de DM (só a resposta privada, que é a exceção); DM e Story respondida abrem.
    ultimaMensagemEm: e.tipo === "comentario" ? null : e.enviadoEm.toISOString(),
    gatilhoId: achou.gatilhoId,
  };
  const noInicial = primeiroNo(achou.item.fluxo, achou.gatilhoId);
  const aberta = await abrirExecucao(deps.db, org, {
    fluxoId: achou.item.id,
    fluxoVersao: achou.item.versao,
    contactId: c.contactId,
    contaId: e.contaId,
    eventoChave: e.tipo === "comentario" ? `comment:${e.mid}` : `mid:${e.mid}`,
    noAtual: noInicial,
    contexto: { ...contextoParaJson(ctx), ...extrasParaJson(extras) },
  });
  if (!aberta.criada) return { acao: "duplicado" };

  const estado: EstadoDaExecucao = { noAtual: noInicial, contexto: ctx, historico: [], passos: 0 };
  // A resposta pública é do GATILHO que casou, e só vale para comentário (em post, Reel ou Live).
  const gatilho = achou.item.fluxo.gatilhos.find((g) => g.id === achou.gatilhoId);
  const respostaPublica =
    e.tipo === "comentario" && gatilho && gatilho.resposta_publica.length > 0 ? { gatilhoId: gatilho.id, textos: gatilho.resposta_publica } : undefined;
  const r = await rodarEGravar(deps, achou.item.fluxo, aberta.id, c.contactId, estado, extras, undefined, respostaPublica, true);
  return { acao: "iniciada", execucao: aberta.id, ...r };
}
