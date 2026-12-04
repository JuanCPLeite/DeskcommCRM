/**
 * A PONTE entre o webhook da Meta e os Fluxos: traduz o evento da Meta para a entrada do disparo, monta as
 * dependências reais (contato, etiquetas, portas da Meta) e chama `dispararFluxos`. Também é o que o cron usa
 * para acordar uma execução parada (`acordarExecucao`).
 *
 * NUNCA lança: o webhook responde 200 e a falha de um fluxo não pode virar reentrega da Meta (que repetiria o
 * comentário inteiro). O motivo vai para o log, sem conteúdo de mensagem nem token.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { eventoDoFluxo, dispararFluxos, retomarExecucao, type ContatoDoDisparo, type DepsDoDisparo, type EventoDeEntrada, type ResultadoDoDisparo } from "@/lib/fluxos/disparar";
import { primeiroFluxoQueCasa } from "@/lib/fluxos/casar";
import { listarAtivosDaConta, type ExecucaoParada } from "@/lib/fluxos/store";
import { portasDoCrm } from "@/lib/fluxos/portas-do-crm";
import { registrarAtividadeDoContato } from "@/lib/leads/atividade-do-contato";
import { logger } from "@/lib/logger";

import { contatoDoParticipanteSocial } from "../zernio/ingest";
import { contaDaOrganizacao, midiaPublicadaEm, type ContaDaMeta } from "./comentarios";
import { paraSocialMessage } from "./ingest";
import { baseDaGraph, modoDaSessao, perfilDoParticipante } from "./instagram-login";
import { criarPortasMeta } from "./portas-do-fluxo";
import type { MetaSocialEvento } from "./webhook";

const FUSO = "America/Sao_Paulo";

/** O evento da Meta como entrada de fluxo, ou `null` para o que nunca dispara (eco, campo sem tratamento). */
export function eventoDeEntradaDoWebhook(organizationId: string, e: MetaSocialEvento): EventoDeEntrada | null {
  if (e.tipo === "eco" || e.tipo === "outro") return null;
  if (!e.participanteId || !e.mid) return null;
  const comum = {
    organizationId,
    contaId: e.contaId,
    participanteId: e.participanteId,
    texto: e.texto,
    mid: e.mid,
    enviadoEm: e.enviadoEm,
  };
  if (e.tipo === "comentario") {
    return { ...comum, tipo: "comentario", midiaId: e.midiaId ?? null, produto: e.produto ?? null, aoVivo: e.aoVivo === true, comentarioId: e.mid, payload: null };
  }
  if (e.tipo === "postback") {
    return { ...comum, tipo: "postback", midiaId: null, produto: null, aoVivo: false, comentarioId: null, payload: e.payload ?? null };
  }
  return {
    ...comum,
    tipo: e.replyToStory ? "resposta_story" : "dm",
    midiaId: e.replyToStory ?? null,
    produto: null,
    aoVivo: false,
    comentarioId: null,
    payload: e.payload ?? null,
  };
}

export function horaLocal(agora: Date): number {
  const h = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: FUSO }).format(agora);
  return Number(h) % 24;
}

export async function etiquetarContato(db: SupabaseClient, org: string, contactId: string, etiqueta: string, acao: "adicionar" | "remover"): Promise<void> {
  const funcao = acao === "adicionar" ? "fn_contato_adicionar_etiquetas" : "fn_contato_remover_etiquetas";
  const { error } = await db.rpc(funcao, { p_org: org, p_contato: contactId, p_etiquetas: [etiqueta] });
  if (error) throw new Error(`não foi possível ${acao === "adicionar" ? "etiquetar" : "tirar a etiqueta d"}o contato: ${error.code ?? error.message}`);
}

/**
 * Devolve a vez ao agente de IA: acorda o agente para a ÚLTIMA DM da pessoa, se ela chegou há instantes (é a que o fluxo
 * tomou e que, por isso, não acordou o agente na ingestão). Mensagem mais antiga não é despachada: já foi atendida ou
 * passou da hora, e o agente responde à próxima. O evento é o mesmo da ingestão. Nunca lança.
 */
export async function despacharUltimaDm(db: SupabaseClient, organizationId: string, contactId: string): Promise<void> {
  try {
    const desde = new Date(Date.now() - 2 * 60_000).toISOString();
    const { data } = await db
      .from("messages")
      .select("id, conversation_id, channel_session_id")
      .eq("organization_id", organizationId)
      .eq("contact_id", contactId)
      .eq("direction", "inbound")
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const m = data as { id: string; conversation_id: string; channel_session_id: string } | null;
    if (!m) return;
    await db.rpc("emit_event", {
      p_event_type: "ai_agent.dispatch_requested",
      p_entity_kind: "message",
      p_entity_id: m.id,
      p_payload: { organization_id: organizationId, conversation_id: m.conversation_id, contact_id: contactId, channel_session_id: m.channel_session_id, inbound_message_id: m.id },
      p_metadata: { source: "fluxos" },
      p_organization_id: organizationId,
    });
  } catch (err) {
    logger.warn("[fluxos] não deu para passar a DM ao agente", { erro: err instanceof Error ? err.message : String(err) });
  }
}

/** O contato vivo: nome, @ e etiquetas de agora. Contato que sumiu devolve vazio (o fluxo segue sem {{nome}}). */
export async function lerContato(db: SupabaseClient, org: string, contactId: string): Promise<Omit<ContatoDoDisparo, "contactId">> {
  const { data } = await db.from("contacts").select("name, display_name, tags, custom_fields").eq("organization_id", org).eq("id", contactId).maybeSingle();
  const linha = data as { name?: string | null; display_name?: string | null; tags?: string[] | null; custom_fields?: unknown } | null;
  const cf = linha?.custom_fields;
  return {
    campos: cf && typeof cf === "object" && !Array.isArray(cf) ? (cf as Record<string, unknown>) : {},
    nome: linha?.name ?? null,
    usuario: linha?.display_name ? linha.display_name.replace(/^@/, "") : null,
    etiquetas: Array.isArray(linha?.tags) ? linha.tags : [],
  };
}

/** As dependências reais do disparo para UMA conta: o token da conta decide o host da Graph (modo da conexão). */
export async function depsDoDisparoMeta(db: SupabaseClient, organizationId: string, contaId: string): Promise<DepsDoDisparo | null> {
  const dona = await contaDaOrganizacao(db, organizationId, contaId);
  if (!dona) return null;
  const modo = modoDaSessao(dona.metadata);
  const conta: ContaDaMeta = { token: dona.token, base: baseDaGraph(modo), igId: contaId };

  return {
    db,
    organizationId,
    agora: () => new Date(),
    hora: () => horaLocal(new Date()),

    async contato(e): Promise<ContatoDoDisparo> {
      const evento: MetaSocialEvento = { tipo: "mensagem", contaId, participanteId: e.participanteId, mid: e.mid, texto: e.texto, anexos: [], enviadoEm: e.enviadoEm };
      // O nome e o @ de quem interagiu, pelo token da própria conta (curto e em cache: nunca lança nem trava o fluxo).
      const perfil = await perfilDoParticipante(dona.token, modo, contaId, e.participanteId);
      const contactId = await contatoDoParticipanteSocial(db, organizationId, paraSocialMessage(evento, perfil));
      const vivo = await lerContato(db, organizationId, contactId);
      return { contactId, nome: perfil?.nome ?? vivo.nome, usuario: perfil?.usuario ?? vivo.usuario, etiquetas: vivo.etiquetas, campos: vivo.campos };
    },

    contatoPorId: (contactId) => lerContato(db, organizationId, contactId),

    midiaPublicadaEm: (midiaId) => midiaPublicadaEm(conta, midiaId),

    async registrarTimeline(contactId, execucaoId, atividades) {
      // Em sequência e não em paralelo: a ordem das linhas é a ordem em que o fluxo agiu.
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

    portas: (args) => ({
      ...criarPortasMeta({
        conta,
        participanteId: args.participanteId,
        comentarioId: args.comentarioId,
        ultimaMensagemEm: args.ultimaMensagemEm,
        execucaoId: args.execucaoId,
        etiquetar: (etiqueta, acao) => etiquetarContato(db, organizationId, args.contactId, etiqueta, acao),
      }),
      // HTTP e campo do contato não dependem do canal.
      ...portasDoCrm(db, organizationId, args.contactId, args.execucaoId),
      passarAoAgente: () => despacharUltimaDm(db, organizationId, args.contactId),
    }),
  };
}

/**
 * Este evento é uma MENSAGEM (DM ou resposta a Story) que um fluxo ativo toma para si? É perguntado ANTES da ingestão:
 * a ingestão acorda o agente de IA, e o agente não pode responder a mesma DM que o fluxo vai responder. Nunca lança:
 * na dúvida, `false` (o agente atende, como sempre foi).
 */
export async function fluxoTomaAMensagem(db: SupabaseClient, organizationId: string, evento: MetaSocialEvento): Promise<boolean> {
  try {
    const entrada = eventoDeEntradaDoWebhook(organizationId, evento);
    if (!entrada || (entrada.tipo !== "dm" && entrada.tipo !== "resposta_story")) return false;
    if (entrada.participanteId === entrada.contaId) return false;
    const ativos = await listarAtivosDaConta(db, organizationId, entrada.contaId);
    return primeiroFluxoQueCasa(ativos.map((a) => ({ fluxo: a.fluxo, id: a.id, versao: a.versao })), eventoDoFluxo(entrada)) !== null;
  } catch {
    return false;
  }
}

/** Chamado pelo webhook DEPOIS da ingestão. Nunca lança. */
export async function dispararDoWebhook(db: SupabaseClient, organizationId: string, evento: MetaSocialEvento): Promise<ResultadoDoDisparo | null> {
  const entrada = eventoDeEntradaDoWebhook(organizationId, evento);
  if (!entrada) return null;
  try {
    const deps = await depsDoDisparoMeta(db, organizationId, evento.contaId);
    if (!deps) return null;
    const r = await dispararFluxos(deps, entrada);
    // Só o que ajuda a achar a causa: nunca o texto da mensagem nem o token.
    if (r.acao !== "nenhum_fluxo") {
      logger.info("[fluxos.disparo]", { conta: evento.contaId, tipo: entrada.tipo, acao: r.acao, execucao: r.execucao, fim: r.fim, motivo: r.motivo });
    }
    return r;
  } catch (err) {
    logger.error("[fluxos.disparo] falhou", { conta: evento.contaId, tipo: entrada.tipo, erro: err instanceof Error ? err.message : String(err) });
    return null;
  }
}

/** Chamado pelo cron: acorda uma execução parada (tempo que passou ou prazo que venceu). Nunca lança. */
export async function acordarExecucao(db: SupabaseClient, exec: ExecucaoParada, porta: "saida" | "tempo_esgotado" | "repetir"): Promise<ResultadoDoDisparo | null> {
  try {
    const deps = await depsDoDisparoMeta(db, exec.organizationId, exec.contaId);
    if (!deps) return null;
    return await retomarExecucao(deps, exec, { porta });
  } catch (err) {
    logger.error("[fluxos.acordar] falhou", { execucao: exec.id, erro: err instanceof Error ? err.message : String(err) });
    return null;
  }
}
