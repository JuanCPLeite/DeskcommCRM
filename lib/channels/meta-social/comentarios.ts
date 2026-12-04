/**
 * Comentários e mensagens do Instagram pela conexão DIRETA com a Meta: ler os comentários recentes, responder
 * em público, responder por DM (a "resposta privada") e mandar DM com botões.
 *
 * Os comentários NÃO são guardados: a lista é lida da Graph API na hora em que a pessoa abre a aba. A Meta é a
 * fonte da verdade (um comentário apagado lá some daqui).
 *
 * Toda chamada leva a CONTA (`ContaDaMeta`): o token, a base da Graph do MODO em que a conta foi conectada
 * (`graph.instagram.com` no login do Instagram, `graph.facebook.com` no unificado) e o id da conta. O token de
 * um modo não fala no host do outro, e é por isso que a base não é global.
 *
 * Regras da Meta que valem aqui:
 *  - a resposta privada (DM a partir do comentário) é UMA por comentário e só dentro de 7 dias;
 *  - o token vai em `Authorization`, nunca em URL nem em mensagem de erro.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

const PROVIDER = "meta_social";
const TIMEOUT_MS = 15_000;

export interface ContaDaMeta {
  token: string;
  /** A base da Graph do modo da conta, sem barra no fim (`baseDaGraph(modoDaSessao(...))`). */
  base: string;
  /** O id da conta do Instagram que envia (o que a Graph endereça em `/{id}/messages`). */
  igId: string;
}

export interface Comentario {
  id: string;
  texto: string;
  usuario: string;
  usuarioId: string | null;
  quando: string;
  midiaId: string;
  midiaLegenda: string | null;
  midiaLink: string | null;
}

export class ErroDeComentario extends Error {
  constructor(
    readonly codigo: "sem_credencial" | "meta_recusou" | "meta_indisponivel" | "sem_confirmacao",
    mensagem: string,
    readonly detalheDaMeta?: string,
    /** Os números da recusa (`code` e `error_subcode`): o texto da Meta vem no idioma de quem autorizou o app, o número não. */
    readonly numerosDaMeta?: { codigo?: number; subcodigo?: number },
  ) {
    super(mensagem);
  }
}

/** O token e o modo da conta ATIVA da organização — ou `null` (conta que não é da organização ou desconectada). */
export async function contaDaOrganizacao(
  db: SupabaseClient,
  organizationId: string,
  igId: string,
): Promise<{ token: string; metadata: unknown } | null> {
  const { data } = await db
    .from("channel_sessions")
    .select("social_token_encrypted, metadata")
    .eq("organization_id", organizationId)
    .eq("provider", PROVIDER)
    .eq("social_account_id", igId)
    .is("archived_at", null)
    .maybeSingle();
  const cifrado = data?.social_token_encrypted as string | null | undefined;
  if (!cifrado) return null;
  const token = await decryptWebhookSecret(db, cifrado);
  return token ? { token, metadata: data?.metadata } : null;
}

interface RespostaDaGraph {
  error?: { message?: string; code?: number; error_subcode?: number };
  [k: string]: unknown;
}

async function chamar(conta: ContaDaMeta, caminho: string, init: RequestInit = {}): Promise<RespostaDaGraph> {
  let resposta: Response;
  try {
    resposta = await fetch(`${conta.base}/${caminho}`, {
      ...init,
      headers: { Authorization: `Bearer ${conta.token}`, ...(init.headers as Record<string, string> | undefined) },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new ErroDeComentario("meta_indisponivel", "Não deu para falar com a Meta agora.");
  }
  const corpo = (await resposta.json().catch(() => ({}))) as RespostaDaGraph;
  if (!resposta.ok) {
    throw new ErroDeComentario("meta_recusou", "A Meta recusou o pedido.", corpo.error?.message, {
      codigo: corpo.error?.code,
      subcodigo: corpo.error?.error_subcode,
    });
  }
  return corpo;
}

interface MidiaDaGraph {
  id: string;
  caption?: string;
  permalink?: string;
  comments?: { data?: { id: string; text?: string; username?: string; timestamp?: string; from?: { id?: string } }[] };
}

/** Os comentários mais recentes dos últimos posts, do mais novo para o mais antigo. */
export async function listarComentarios(conta: ContaDaMeta, limite = 40): Promise<Comentario[]> {
  const campos = "id,caption,permalink,comments.limit(15){id,text,username,timestamp,from}";
  const q = new URLSearchParams({ fields: campos, limit: "10" });
  const corpo = (await chamar(conta, `${encodeURIComponent(conta.igId)}/media?${q.toString()}`)) as { data?: MidiaDaGraph[] };
  const lista: Comentario[] = [];
  for (const m of corpo.data ?? []) {
    for (const c of m.comments?.data ?? []) {
      if (!c.id) continue;
      lista.push({
        id: c.id,
        texto: c.text ?? "",
        usuario: c.username ?? "",
        usuarioId: c.from?.id ?? null,
        quando: c.timestamp ?? "",
        midiaId: m.id,
        midiaLegenda: m.caption ?? null,
        midiaLink: m.permalink ?? null,
      });
    }
  }
  lista.sort((a, b) => (a.quando < b.quando ? 1 : -1));
  return lista.slice(0, limite);
}

/** Responde o comentário em público. Devolve o id da resposta. */
export async function responderEmPublico(conta: ContaDaMeta, comentarioId: string, texto: string): Promise<{ id: string }> {
  const corpo = await chamar(conta, `${encodeURIComponent(comentarioId)}/replies`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ message: texto }).toString(),
  });
  const id = typeof corpo.id === "string" ? corpo.id : "";
  if (!id) throw new ErroDeComentario("sem_confirmacao", "A Meta não confirmou a resposta.");
  return { id };
}

/** Um botão do template: `postback` volta como evento (com o `payload`); `url` abre o endereço fora do Instagram. */
export type BotaoDaMeta = { tipo: "postback"; titulo: string; payload: string } | { tipo: "url"; titulo: string; url: string };

/** Uma resposta rápida: um chip que, ao ser tocado, volta como mensagem com este `payload` (e some). */
export interface RespostaRapidaDaMeta {
  titulo: string;
  payload: string;
}

export interface ParteDaMensagem {
  texto: string;
  botoes: BotaoDaMeta[];
  /** Não se mistura com `botoes`: a Meta não aceita o template de botões junto de `quick_replies`. */
  respostasRapidas?: RespostaRapidaDaMeta[];
}

/** A Meta limita o template de botões a 640 caracteres de texto e 3 botões; as respostas rápidas a 13, com título de até 20. */
function corpoDaMensagem(parte: ParteDaMensagem): Record<string, unknown> {
  if (parte.botoes.length === 0) {
    const rapidas = parte.respostasRapidas ?? [];
    if (rapidas.length === 0) return { text: parte.texto };
    return { text: parte.texto, quick_replies: rapidas.map((r) => ({ content_type: "text", title: r.titulo, payload: r.payload })) };
  }
  return {
    attachment: {
      type: "template",
      payload: {
        template_type: "button",
        text: parte.texto,
        buttons: parte.botoes.map((b) =>
          b.tipo === "postback"
            ? { type: "postback", title: b.titulo, payload: b.payload }
            : { type: "web_url", title: b.titulo, url: b.url },
        ),
      },
    },
  };
}

/**
 * Manda uma parte de mensagem. `para` é a PESSOA (`id`) ou o COMENTÁRIO (`comment_id`, a resposta privada).
 * Devolve quem recebeu e o id da mensagem. Sem os dois a DM PODE ter saído: o chamador não deve repetir.
 */
export async function enviarMensagem(
  conta: ContaDaMeta,
  para: { id: string } | { comment_id: string },
  parte: ParteDaMensagem,
): Promise<{ destinatarioId: string; mensagemId: string }> {
  const corpo = await chamar(conta, `${encodeURIComponent(conta.igId)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ recipient: para, message: corpoDaMensagem(parte) }),
  });
  const destinatarioId = typeof corpo.recipient_id === "string" ? corpo.recipient_id : "";
  const mensagemId = typeof corpo.message_id === "string" ? corpo.message_id : "";
  if (!destinatarioId || !mensagemId) {
    throw new ErroDeComentario("sem_confirmacao", "Envio sem confirmação da Meta. Confira a conversa antes de tentar de novo.");
  }
  return { destinatarioId, mensagemId };
}

/** Responde por DM a quem comentou (resposta privada), em texto simples. */
export async function responderPorDm(conta: ContaDaMeta, comentarioId: string, texto: string) {
  return enviarMensagem(conta, { comment_id: comentarioId }, { texto, botoes: [] });
}

/** Uma publicação da conta, como o seletor do gatilho a mostra. */
export interface MidiaDaConta {
  id: string;
  legenda: string | null;
  /** `REELS`, `FEED`, `STORY`, `AD`… como a Meta devolveu. */
  produto: string | null;
  link: string | null;
  miniatura: string | null;
  publicadaEm: string | null;
  comentarios: number | null;
}

interface MidiaCompletaDaGraph {
  id: string;
  caption?: string;
  media_type?: string;
  media_product_type?: string;
  permalink?: string;
  thumbnail_url?: string;
  media_url?: string;
  timestamp?: string;
  comments_count?: number;
}

/** As publicações e Reels mais recentes da conta, do mais novo para o mais antigo (o que o gatilho pode escolher). */
export async function listarMidias(conta: ContaDaMeta, limite = 24): Promise<MidiaDaConta[]> {
  const q = new URLSearchParams({
    fields: "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp,comments_count",
    limit: String(Math.min(Math.max(limite, 1), 50)),
  });
  const corpo = (await chamar(conta, `${encodeURIComponent(conta.igId)}/media?${q.toString()}`)) as { data?: MidiaCompletaDaGraph[] };
  return (corpo.data ?? []).map((m) => ({
    id: m.id,
    legenda: m.caption ?? null,
    produto: m.media_product_type ?? null,
    link: m.permalink ?? null,
    // Vídeo e Reel têm `thumbnail_url`; foto só tem `media_url`.
    miniatura: m.thumbnail_url ?? (m.media_type === "VIDEO" ? null : (m.media_url ?? null)),
    publicadaEm: m.timestamp ?? null,
    comentarios: typeof m.comments_count === "number" ? m.comments_count : null,
  }));
}

/** Quando a publicação foi ao ar, ou `null` se a Meta não disser. É o que decide se o comentário é de uma publicação NOVA. */
export async function midiaPublicadaEm(conta: ContaDaMeta, midiaId: string): Promise<Date | null> {
  const corpo = (await chamar(conta, `${encodeURIComponent(midiaId)}?fields=timestamp`)) as { timestamp?: string };
  const t = corpo.timestamp ? new Date(corpo.timestamp) : null;
  return t && !Number.isNaN(t.getTime()) ? t : null;
}
