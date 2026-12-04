/**
 * RECEBER uma chamada de webhook de fluxo, de ponta a ponta: confere o tamanho, o limite, a credencial; lê o corpo;
 * descarta reenvio; mapeia para telefone, nome, e-mail, campos e etiquetas; acha ou cria o contato; e dispara o fluxo.
 *
 * Toda chamada que chega a um token CONHECIDO deixa uma linha em `fluxo_webhook_entregas` (aceita, ouvida, duplicada
 * ou recusada, com o motivo): quem configura vê o corpo real, e quem opera vê por que uma entrega foi recusada.
 * A organização vem do token (nunca do corpo). Nunca lança: devolve o status HTTP e um corpo curto.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { ensureConversation } from "@/lib/automation/start-conversation";
import { etiquetarContato } from "@/lib/channels/meta-social/fluxos-ligacao";
import { depsDoDisparoWhatsapp } from "@/lib/channels/whatsapp-fluxos";
import { dispararFluxos } from "@/lib/fluxos/disparar";
import { portasDoCrm } from "@/lib/fluxos/portas-do-crm";
import { lerFluxo, type Gatilho } from "@/lib/fluxos/schema";
import { logger } from "@/lib/logger";
import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { resolverContatoDoWebhook } from "./contato";
import {
  credencialValida,
  DIAS_DE_RETENCAO,
  hashDoCorpo,
  LIMITE_POR_MINUTO,
  lerCorpo,
  MINUTOS_DE_DUPLICATA,
  REGRAS_PADRAO,
  TAMANHO_MAXIMO_DO_CORPO,
} from "./entrega";
import { mapearCorpo, type ResultadoDoMapeamento } from "./mapear";

export interface Chamada {
  token: string;
  bruto: string;
  tipoDeConteudo: string | null;
  assinatura: string | null;
  autorizacao: string | null;
  /** `Idempotency-Key` ou `X-Delivery-Id`, quando quem chama manda. */
  chave: string | null;
}

export interface RespostaDoWebhook {
  status: number;
  corpo: { ok: boolean; estado?: string; motivo?: string; execucao?: string };
}

type Estado = "executada" | "ouvida" | "duplicada" | "recusada";

interface LinhaDoFluxo {
  id: string;
  organization_id: string;
  ativo: boolean;
  rascunho: unknown;
  publicado: unknown;
  webhook_segredo_cifrado: string | null;
  webhook_ouvindo_ate: string | null;
}

interface Extra {
  motivo?: string;
  corpo?: unknown;
  mapeamento?: unknown;
  contactId?: string;
  hash?: string;
}

/** Como o fluxo enxerga o que chegou: `campo:cpf` vira `webhook.cpf`, e o corpo cru fica em `webhook.corpo`. */
export function variaveisDoWebhook(m: ResultadoDoMapeamento, corpo: unknown): Record<string, unknown> {
  const v: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(m.valores)) v[k.startsWith("campo:") ? k.slice(6) : k] = val;
  // O corpo cru fica na execução para a ficha inspecionar; um corpo grande não incha a linha (ele continua inteiro nas entregas).
  v.corpo = JSON.stringify(corpo).length <= 20_000 ? corpo : "(corpo grande: veja em Entregas do gatilho)";
  return { webhook: v };
}

export async function receberWebhookDeFluxo(db: SupabaseClient, c: Chamada, agora: Date = new Date()): Promise<RespostaDoWebhook> {
  const { data: linha } = await db
    .from("fluxos")
    .select("id, organization_id, ativo, rascunho, publicado, webhook_segredo_cifrado, webhook_ouvindo_ate")
    .eq("webhook_token", c.token)
    .is("archived_at", null)
    .maybeSingle();
  const f = linha as LinhaDoFluxo | null;
  // Token desconhecido: nada a registrar (não há fluxo nem organização) e nada a revelar.
  if (!f) return { status: 404, corpo: { ok: false, motivo: "nao_encontrado" } };

  const org = f.organization_id;
  const tamanho = Buffer.byteLength(c.bruto, "utf8");
  const registrar = async (estado: Estado, extra: Extra = {}): Promise<string | null> => {
    const { data, error } = await db
      .from("fluxo_webhook_entregas")
      .insert({
        organization_id: org,
        fluxo_id: f.id,
        estado,
        motivo: extra.motivo ?? null,
        chave: estado === "executada" ? c.chave : null,
        corpo_hash: extra.hash ?? null,
        tamanho_bytes: tamanho,
        corpo: extra.corpo ?? null,
        mapeamento: extra.mapeamento ?? null,
        contact_id: extra.contactId ?? null,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code !== "23505") logger.warn("[fluxos.webhook] não deu para registrar a entrega", { fluxo: f.id, codigo: error.code });
      return null;
    }
    return (data as { id: string }).id;
  };
  const recusar = async (status: number, motivo: string, extra: Extra = {}): Promise<RespostaDoWebhook> => {
    await registrar("recusada", { ...extra, motivo });
    return { status, corpo: { ok: false, estado: "recusada", motivo } };
  };

  if (tamanho > TAMANHO_MAXIMO_DO_CORPO) return recusar(413, "corpo_grande");

  const limite = await checkRateLimit(`fluxo-webhook:${f.id}`, LIMITE_POR_MINUTO, 60).catch(() => ({ allowed: true }) as { allowed: boolean });
  if (!limite.allowed) return { status: 429, corpo: { ok: false, estado: "recusada", motivo: "limite_de_chamadas" } };

  const segredo = f.webhook_segredo_cifrado ? await decryptWebhookSecret(db, f.webhook_segredo_cifrado) : null;
  if (!credencialValida(c.bruto, { assinatura: c.assinatura, autorizacao: c.autorizacao }, segredo)) return recusar(401, "credencial_invalida");

  const lido = lerCorpo(c.bruto, c.tipoDeConteudo);
  if (!lido.ok) return recusar(400, lido.motivo);

  const hash = hashDoCorpo(c.bruto);
  const ouvindo = f.webhook_ouvindo_ate !== null && new Date(f.webhook_ouvindo_ate).getTime() > agora.getTime();

  // Quando se está ouvindo, o que vale é o RASCUNHO (o fluxo pode nem estar publicado); fora disso, o publicado.
  const lidoDoFluxo = lerFluxo(ouvindo ? f.rascunho : f.publicado);
  if (!lidoDoFluxo.ok) return recusar(409, "fluxo_sem_versao_valida", { corpo: lido.corpo, hash });
  const gatilho: Gatilho | undefined = lidoDoFluxo.fluxo.gatilhos.find((g) => g.tipo === "webhook");
  if (!gatilho) return recusar(409, "fluxo_sem_gatilho_webhook", { corpo: lido.corpo, hash });

  const mapeamento = mapearCorpo(lido.corpo, gatilho.mapeamento.length > 0 ? gatilho.mapeamento : REGRAS_PADRAO);

  // Reenvio: a mesma chave, ou o mesmo corpo há poucos minutos. Não executa duas vezes.
  const desde = new Date(agora.getTime() - MINUTOS_DE_DUPLICATA * 60_000).toISOString();
  const base = db.from("fluxo_webhook_entregas").select("id").eq("organization_id", org).eq("fluxo_id", f.id).in("estado", ["executada", "ouvida"]).limit(1);
  const { data: igual } = c.chave ? await base.eq("chave", c.chave) : await base.eq("corpo_hash", hash).gte("created_at", desde);
  if (((igual as unknown[] | null) ?? []).length > 0) {
    await registrar("duplicada", { corpo: lido.corpo, mapeamento, hash });
    return { status: 200, corpo: { ok: true, estado: "duplicada" } };
  }

  // Retenção: o que passou do prazo some, a cada chamada, só deste fluxo (usa o índice por fluxo e data).
  const limiteDeRetencao = new Date(agora.getTime() - DIAS_DE_RETENCAO * 86_400_000).toISOString();
  await db.from("fluxo_webhook_entregas").delete().eq("organization_id", org).eq("fluxo_id", f.id).lt("created_at", limiteDeRetencao);

  if (ouvindo) {
    await registrar("ouvida", { corpo: lido.corpo, mapeamento, hash });
    return { status: 200, corpo: { ok: true, estado: "ouvida" } };
  }

  if (!f.ativo) return recusar(409, "fluxo_desligado", { corpo: lido.corpo, mapeamento, hash });
  if (!gatilho.conta) return recusar(422, "gatilho_sem_numero_de_whatsapp", { corpo: lido.corpo, mapeamento, hash });

  const v = mapeamento.valores;
  const texto = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const contato = await resolverContatoDoWebhook(db, org, { telefone: texto("telefone"), email: texto("email"), nome: texto("nome") }, f.id);
  if (!contato.ok) return recusar(422, contato.motivo, { corpo: lido.corpo, mapeamento, hash });

  // Campos e etiquetas mapeados valem ANTES do fluxo (as condições do primeiro passo já enxergam). Um que falha não derruba a entrega.
  const crm = portasDoCrm(db, org, contato.contactId);
  for (const [destino, valor] of Object.entries(v)) {
    try {
      if (destino.startsWith("campo:") && typeof valor === "string") await crm.definirCampo?.(destino.slice(6), valor);
      if (destino === "etiquetas" && Array.isArray(valor)) for (const e of valor) await etiquetarContato(db, org, contato.contactId, e, "adicionar");
    } catch (err) {
      logger.warn("[fluxos.webhook] não deu para gravar um campo mapeado", { fluxo: f.id, destino, erro: err instanceof Error ? err.message : String(err) });
    }
  }

  try {
    const conversationId = await ensureConversation(db, org, contato.contactId, gatilho.conta);
    const entregaId = await registrar("executada", { corpo: lido.corpo, mapeamento, contactId: contato.contactId, hash });
    // A mesma chave de idempotência chegando junto perde aqui (índice único): a outra chamada é quem executa.
    if (!entregaId) return { status: 200, corpo: { ok: true, estado: "duplicada" } };
    const r = await dispararFluxos(depsDoDisparoWhatsapp(db, org, conversationId), {
      organizationId: org,
      contaId: gatilho.conta,
      participanteId: contato.contactId,
      tipo: "webhook",
      fluxoId: f.id,
      texto: null,
      midiaId: null,
      produto: null,
      aoVivo: false,
      comentarioId: null,
      mid: entregaId,
      payload: null,
      enviadoEm: agora,
      vars: variaveisDoWebhook(mapeamento, lido.corpo),
    });
    if (r.execucao) await db.from("fluxo_webhook_entregas").update({ execucao_id: r.execucao }).eq("id", entregaId).eq("organization_id", org);
    return { status: 200, corpo: { ok: true, estado: "executada", execucao: r.execucao } };
  } catch (err) {
    logger.error("[fluxos.webhook] o fluxo falhou ao iniciar", { fluxo: f.id, erro: err instanceof Error ? err.message : String(err) });
    return { status: 500, corpo: { ok: false, motivo: "falha_ao_iniciar" } };
  }
}
