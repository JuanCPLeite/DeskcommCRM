/**
 * A PONTE entre a mensagem que chega no WhatsApp e os Fluxos. É o irmão de `meta-social/fluxos-ligacao.ts` para o canal
 * em que o contato é um telefone: a mesma `dispararFluxos`, outras dependências.
 *
 *  - "conta" do gatilho = a conexão de WhatsApp (`channel_sessions.id`). Um gatilho SEM conta nunca dispara aqui: o
 *    fluxo do WhatsApp escolhe o número de propósito, para um fluxo pensado no Instagram não responder no WhatsApp;
 *  - o contato já existe (a ingestão o criou), então `contato()` só o relê;
 *  - o envio passa por `sendMessageHandler`, a porta de saída única do sistema: a cadência, o bloqueio por opt-out e a
 *    janela do canal valem aqui sem o fluxo repetir regra nenhuma;
 *  - botão não existe na conversa comum de WhatsApp: o título vira uma linha de texto e a pessoa responde escrevendo
 *    (o passo "Esperar resposta" a recolhe). Link continua link.
 *
 * NUNCA lança: a mensagem do cliente já está gravada, e uma falha aqui não pode virar 500 nem impedir o agente.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { sendMessageHandler } from "@/app/api/v1/messages/_handler";
import { primeiroFluxoQueCasa } from "@/lib/fluxos/casar";
import { dispararFluxos, eventoDoFluxo, type DepsDoDisparo, type EventoDeEntrada, type ResultadoDoDisparo } from "@/lib/fluxos/disparar";
import type { MensagemParaEnviar, PortasDoFluxo } from "@/lib/fluxos/executor";
import { portasDoCrm } from "@/lib/fluxos/portas-do-crm";
import { gatilhoELivre } from "@/lib/fluxos/canais";
import { listarAtivosDaConta, type FluxoAtivo } from "@/lib/fluxos/store";
import { registrarAtividadeDoContato } from "@/lib/leads/atividade-do-contato";
import { logger } from "@/lib/logger";

import { despacharUltimaDm, etiquetarContato, horaLocal, lerContato } from "./meta-social/fluxos-ligacao";

/** O que o pós-entrada sabe da mensagem que acabou de chegar. */
export interface MensagemDoWhatsapp {
  organizationId: string;
  contactId: string;
  conversationId: string;
  /** A conexão de WhatsApp que recebeu (`channel_sessions.id`): é a "conta" do gatilho. */
  channelSessionId: string;
  messageId: string | null;
  texto: string | null;
  /** Quando a mensagem chegou; padrão: agora. */
  enviadoEm?: Date;
}

/** Os botões viram linhas de texto: o WhatsApp comum não tem botão, a pessoa responde escrevendo. */
export function textoComBotoes(
  texto: string,
  botoes: MensagemParaEnviar["conteudos"][number]["botoes"],
  respostasRapidas: { titulo: string }[] = [],
): string {
  const linhas = [
    ...botoes.map((b) => (b.acao === "url" && b.url ? `• ${b.titulo}: ${b.url}` : `• ${b.titulo}`)),
    ...respostasRapidas.map((r) => `• ${r.titulo}`),
  ];
  if (linhas.length === 0) return texto;
  return `${texto}\n\n${linhas.join("\n")}`;
}

function entradaDoWhatsapp(m: MensagemDoWhatsapp): EventoDeEntrada | null {
  // Sem id da mensagem não há chave de idempotência: reentrega abriria uma segunda execução.
  if (!m.messageId) return null;
  return {
    organizationId: m.organizationId,
    contaId: m.channelSessionId,
    participanteId: m.contactId,
    tipo: "dm",
    texto: m.texto,
    midiaId: null,
    produto: null,
    aoVivo: false,
    comentarioId: null,
    mid: m.messageId,
    payload: null,
    enviadoEm: m.enviadoEm ?? new Date(),
  };
}

/** Só o gatilho que escolheu ESTE número vale no WhatsApp ("todas as contas" é do Instagram); o gatilho livre vale em qualquer número. */
export async function fluxosAtivosDoNumero(db: SupabaseClient, organizationId: string, channelSessionId: string): Promise<FluxoAtivo[]> {
  const ativos = await listarAtivosDaConta(db, organizationId, channelSessionId);
  return ativos
    .map((a) => ({ ...a, fluxo: { ...a.fluxo, gatilhos: a.fluxo.gatilhos.filter((g) => gatilhoELivre(g) || g.conta === channelSessionId) } }))
    .filter((a) => a.fluxo.gatilhos.length > 0);
}

export function criarPortasWhatsapp(db: SupabaseClient, organizationId: string, m: { contactId: string; conversationId: string; execucaoId: string }): PortasDoFluxo {
  return {
    aleatorio: Math.random,
    agora: () => new Date(),
    etiquetar: (etiqueta, acao) => etiquetarContato(db, organizationId, m.contactId, etiqueta, acao),
    async responderComentario() {
      throw new Error("sem_comentario: o WhatsApp não tem comentário em publicação");
    },
    async enviarMensagem(mensagem) {
      if (mensagem.envio === "resposta_privada") throw new Error("sem_comentario: a resposta privada só existe em comentário");
      let mensagemId = "";
      for (const parte of mensagem.conteudos) {
        const enviada = await sendMessageHandler(
          db as Parameters<typeof sendMessageHandler>[0],
          { organization_id: organizationId, actor: { type: "webhook_source", id: m.execucaoId }, requestId: `fluxo:${m.execucaoId}` },
          { conversation_id: m.conversationId, type: "text", body: textoComBotoes(parte.texto, parte.botoes, parte.respostasRapidas) } as Parameters<typeof sendMessageHandler>[2],
        );
        mensagemId = String((enviada as { id?: string } | null)?.id ?? mensagemId);
      }
      return { mensagemId };
    },
    ...portasDoCrm(db, organizationId, m.contactId, m.execucaoId),
    passarAoAgente: () => despacharUltimaDm(db, organizationId, m.contactId),
  };
}

export function depsDoDisparoWhatsapp(db: SupabaseClient, organizationId: string, conversationId: string): DepsDoDisparo {
  return {
    db,
    organizationId,
    agora: () => new Date(),
    hora: () => horaLocal(new Date()),
    // O contato já nasceu na ingestão: aqui ele só é relido (nome e etiquetas de agora).
    async contato(e) {
      const vivo = await lerContato(db, organizationId, e.participanteId);
      return { contactId: e.participanteId, ...vivo };
    },
    contatoPorId: (contactId) => lerContato(db, organizationId, contactId),
    async registrarTimeline(contactId, execucaoId, atividades) {
      for (const a of atividades) {
        await registrarAtividadeDoContato(db, {
          organizationId,
          contactId,
          type: a.type,
          reason: a.reason,
          sourceModule: "fluxos",
          sourceId: execucaoId,
          ator: { tipo: "automacao" },
          payload: a.payload,
        });
      }
    },
    listarAtivos: (contaId) => fluxosAtivosDoNumero(db, organizationId, contaId),
    portas: (args) => criarPortasWhatsapp(db, organizationId, { contactId: args.contactId, conversationId, execucaoId: args.execucaoId }),
  };
}

/** Esta mensagem casa o gatilho de algum fluxo ativo deste número? Perguntado ANTES de acordar o agente. Nunca lança. */
export async function fluxoTomaAMensagemDoWhatsapp(db: SupabaseClient, m: MensagemDoWhatsapp): Promise<boolean> {
  try {
    const entrada = entradaDoWhatsapp(m);
    if (!entrada) return false;
    const ativos = await fluxosAtivosDoNumero(db, m.organizationId, m.channelSessionId);
    return primeiroFluxoQueCasa(ativos.map((a) => ({ fluxo: a.fluxo, id: a.id, versao: a.versao })), eventoDoFluxo(entrada)) !== null;
  } catch {
    return false;
  }
}

/**
 * Dispara (ou retoma) o fluxo desta mensagem. Devolve `true` quando um fluxo ficou com ela (iniciou ou retomou):
 * é o que diz ao pós-entrada para NÃO acordar o agente por cima. Nunca lança.
 */
export async function dispararDoWhatsapp(db: SupabaseClient, m: MensagemDoWhatsapp): Promise<boolean> {
  const entrada = entradaDoWhatsapp(m);
  if (!entrada) return false;
  try {
    const r: ResultadoDoDisparo = await dispararFluxos(depsDoDisparoWhatsapp(db, m.organizationId, m.conversationId), entrada);
    if (r.acao !== "nenhum_fluxo") {
      logger.info("[fluxos.disparo.whatsapp]", { sessao: m.channelSessionId, acao: r.acao, execucao: r.execucao, fim: r.fim, motivo: r.motivo });
    }
    return r.acao === "iniciada" || r.acao === "retomada";
  } catch (err) {
    logger.error("[fluxos.disparo.whatsapp] falhou", { sessao: m.channelSessionId, erro: err instanceof Error ? err.message : String(err) });
    return false;
  }
}
