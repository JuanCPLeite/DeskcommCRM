/**
 * As portas dos Fluxos que NÃO dependem do canal: chamar uma URL de fora e gravar um campo do contato. Valem para
 * qualquer canal em que o fluxo rode, e por isso moram aqui e não junto da Meta.
 *
 * HTTP é a porta mais perigosa do motor: quem monta o fluxo (papel `manager`) escolhe a URL, e o servidor é quem
 * a chama de dentro da rede da instalação. Por isso passa pelas MESMAS duas travas do webhook de saída: a textual
 * (`assertSafeOutboundUrl`) e a que RESOLVE o nome e julga o IP de verdade (`assertDestinoResolvidoSeguro`), além de
 * recusar redirecionamento (que levaria a um destino que ninguém julgou), limitar o tempo e o tamanho da resposta.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";

import type { PortasDoFluxo } from "./executor";

export const TEMPO_DO_HTTP_MS = 10_000;
/** O que da resposta fica guardado na execução: mais que isto vira texto cortado, nunca um banco inchado. */
export const TETO_DA_RESPOSTA = 20_000;

export interface DepsDoHttp {
  fetchFn?: typeof fetch;
  /** Troca a resolução de nome (teste). */
  conferirDestino?: (hostname: string) => Promise<void>;
}

/** Lê o corpo da resposta até o teto; JSON vira objeto, o resto vira texto (cortado). */
export async function lerCorpoDaResposta(r: Response): Promise<unknown> {
  const texto = (await r.text()).slice(0, TETO_DA_RESPOSTA);
  if (texto === "") return null;
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    return texto;
  }
}

export function chamarHttpSeguro(deps: DepsDoHttp = {}): NonNullable<PortasDoFluxo["chamarHttp"]> {
  const fetchFn = deps.fetchFn ?? fetch;
  const conferir = deps.conferirDestino ?? assertDestinoResolvidoSeguro;
  return async (req) => {
    // As travas lançam códigos (`unsafe_url:private_host`); a mensagem do nó diz o que foi, sem detalhe de rede.
    try {
      assertSafeOutboundUrl(req.url);
      await conferir(new URL(req.url).hostname);
    } catch (err) {
      throw new Error(`URL recusada por segurança (${err instanceof Error ? err.message : "inválida"})`);
    }
    const temCorpo = req.corpo.trim() !== "" && req.metodo !== "GET" && req.metodo !== "DELETE";
    const cabecalhos: Record<string, string> = { Accept: "application/json" };
    if (temCorpo) cabecalhos["Content-Type"] = "application/json";
    for (const c of req.cabecalhos) cabecalhos[c.nome] = c.valor;
    let resposta: Response;
    try {
      resposta = await fetchFn(req.url, {
        method: req.metodo,
        headers: cabecalhos,
        body: temCorpo ? req.corpo : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(TEMPO_DO_HTTP_MS),
      });
    } catch {
      throw new Error("a URL não respondeu a tempo");
    }
    return { status: resposta.status, corpo: await lerCorpoDaResposta(resposta) };
  };
}

/** Grava `campo` em `contacts.custom_fields`, só na organização do fluxo. */
export function definirCampoDoContato(db: SupabaseClient, org: string, contactId: string): NonNullable<PortasDoFluxo["definirCampo"]> {
  return async (campo, valor) => {
    const { data, error } = await db.from("contacts").select("custom_fields").eq("organization_id", org).eq("id", contactId).maybeSingle();
    if (error) throw new Error(`não foi possível ler o contato: ${error.code ?? error.message}`);
    if (!data) throw new Error("o contato não existe mais");
    const atual = ((data as { custom_fields?: Record<string, unknown> | null }).custom_fields ?? {}) as Record<string, unknown>;
    const { error: erro } = await db
      .from("contacts")
      .update({ custom_fields: { ...atual, [campo]: valor } })
      .eq("organization_id", org)
      .eq("id", contactId);
    if (erro) throw new Error(`não foi possível gravar o campo: ${erro.code ?? erro.message}`);
  };
}

/** Apaga `campo` de `contacts.custom_fields`, só na organização do fluxo. */
export function limparCampoDoContato(db: SupabaseClient, org: string, contactId: string): NonNullable<PortasDoFluxo["limparCampo"]> {
  return async (campo) => {
    const { data, error } = await db.from("contacts").select("custom_fields").eq("organization_id", org).eq("id", contactId).maybeSingle();
    if (error) throw new Error(`não foi possível ler o contato: ${error.code ?? error.message}`);
    if (!data) throw new Error("o contato não existe mais");
    const { [campo]: _apagado, ...resto } = ((data as { custom_fields?: Record<string, unknown> | null }).custom_fields ?? {}) as Record<string, unknown>;
    const { error: erro } = await db.from("contacts").update({ custom_fields: resto }).eq("organization_id", org).eq("id", contactId);
    if (erro) throw new Error(`não foi possível limpar o campo: ${erro.code ?? erro.message}`);
  };
}

/** Quantos fluxos podem começar um ao outro em cadeia: A inicia B inicia C... Passou disso, é laço, e o passo falha com motivo. */
export const LIMITE_DE_FLUXOS_ENCADEADOS = 3;

export function portasDoCrm(db: SupabaseClient, org: string, contactId: string, execucaoId?: string): Pick<PortasDoFluxo, "chamarHttp" | "definirCampo" | "limparCampo" | "iniciarFluxo" | "negocio" | "atendente" | "notificar" | "comentarNoNegocio"> {
  return {
    async comentarNoNegocio(texto: string) {
      if (!execucaoId) throw new Error("sem execução para registrar o comentário");
      const { comentarNoNegocio } = await import("./comentario");
      return comentarNoNegocio(db, org, contactId, execucaoId, texto);
    },
    async notificar(titulo: string, mensagem: string) {
      const { avisarAEquipe } = await import("./notificar");
      return avisarAEquipe(db, org, contactId, titulo, mensagem);
    },
    async atendente(userId: string) {
      const { passarAoAtendente } = await import("./atendente");
      return passarAoAtendente(db, org, contactId, userId);
    },
    // O negócio só se mexe dentro de uma execução (é o id dela que assina o histórico do card).
    ...(execucaoId
      ? {
          async negocio(pipelineId: string, stageId: string, motivoDaPerda?: string) {
            const { levarNegocioDoContato } = await import("./negocio");
            return levarNegocioDoContato(db, org, contactId, execucaoId, { pipelineId, stageId, motivoDaPerda });
          },
        }
      : {}),
    chamarHttp: chamarHttpSeguro(),
    definirCampo: definirCampoDoContato(db, org, contactId),
    limparCampo: limparCampoDoContato(db, org, contactId),
    async iniciarFluxo(fluxoId, profundidade) {
      if (profundidade >= LIMITE_DE_FLUXOS_ENCADEADOS) throw new Error(`fluxos encadeados demais (limite ${LIMITE_DE_FLUXOS_ENCADEADOS}): provável laço entre fluxos`);
      // Import tardio: a execução manual importa a ligação do WhatsApp, que importa estas portas.
      const { executarManual } = await import("./manual");
      const r = await executarManual(db, org, fluxoId, contactId, new Date(), { _profundidade: profundidade + 1 });
      if (!r.ok) throw new Error(`não deu para iniciar o outro fluxo: ${r.motivo}`);
    },
  };
}
