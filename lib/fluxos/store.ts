/**
 * O acesso ao banco dos Fluxos (`fluxos` e `fluxo_execucoes`). Só o servidor chama isto, com o admin client:
 * por isso toda função recebe a organização e filtra por ela. A ÚNICA que varre organizações é
 * `execucoesParaAcordar`, do cron, que devolve a organização de cada linha para o chamador agir nela.
 *
 * Rascunho e publicado são colunas separadas: o canvas edita o rascunho; o motor roda o publicado. Publicar
 * valida o grafo inteiro e SOBE a versão; uma execução já começada continua na versão em que nasceu
 * (`fluxo_versao`), e o disparo cancela com motivo a que perdeu o nó em que estava parada.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { lerFluxo, type Fluxo } from "./schema";
import { validarGrafo } from "./validar";
import type { PassoDoHistorico } from "./executor";
import { contarPorNo, resumirExecucoes, type ContadorDoNo, type ExecucaoLida, type ResumoDoFluxo } from "./relatorio";
import type { ContextoDoFluxo } from "./variaveis";
import { nomeDoContato } from "@/lib/contacts/rotulo-do-contato";

export interface LinhaDeFluxo {
  id: string;
  nome: string;
  ativo: boolean;
  versao: number;
  rascunho: unknown;
  publicado: unknown | null;
  publicadoEm: string | null;
  updatedAt: string | null;
  /** A pasta em que o fluxo mora; `null` = sem pasta. */
  pastaId: string | null;
}

const COLUNAS = "id, nome, ativo, versao, rascunho, publicado, publicado_em, updated_at, pasta_id";

function paraLinha(r: Record<string, unknown>): LinhaDeFluxo {
  return {
    id: r.id as string,
    nome: r.nome as string,
    ativo: Boolean(r.ativo),
    versao: Number(r.versao ?? 0),
    rascunho: r.rascunho,
    publicado: r.publicado ?? null,
    publicadoEm: (r.publicado_em as string | null) ?? null,
    updatedAt: (r.updated_at as string | null) ?? null,
    pastaId: (r.pasta_id as string | null) ?? null,
  };
}

function falha(contexto: string, e: { code?: string; message?: string }): Error {
  return new Error(`${contexto}: ${e.code ?? e.message ?? "erro"}`);
}

export async function criarFluxo(db: SupabaseClient, org: string, userId: string | null, nome: string, rascunho: unknown, pastaId: string | null = null): Promise<{ id: string }> {
  const { data, error } = await db
    .from("fluxos")
    .insert({ organization_id: org, nome, rascunho, created_by: userId, pasta_id: pastaId })
    .select("id")
    .single();
  if (error || !data) throw falha("Não foi possível criar o fluxo", error ?? {});
  return { id: (data as { id: string }).id };
}

export async function listarFluxos(db: SupabaseClient, org: string): Promise<LinhaDeFluxo[]> {
  const { data, error } = await db
    .from("fluxos")
    .select(COLUNAS)
    .eq("organization_id", org)
    .is("archived_at", null)
    .order("created_at", { ascending: false });
  if (error) throw falha("Não foi possível listar os fluxos", error);
  return ((data ?? []) as Record<string, unknown>[]).map(paraLinha);
}

export async function lerFluxoDaOrg(db: SupabaseClient, org: string, id: string): Promise<LinhaDeFluxo | null> {
  const { data, error } = await db.from("fluxos").select(COLUNAS).eq("organization_id", org).eq("id", id).is("archived_at", null).maybeSingle();
  if (error) throw falha("Não foi possível ler o fluxo", error);
  return data ? paraLinha(data as Record<string, unknown>) : null;
}

/**
 * Duplica um fluxo: a cópia leva o RASCUNHO do original (o que a pessoa vê no canvas) com o nome novo, e nasce
 * DESLIGADA e SEM publicado — nada dela roda até alguém publicar. Devolve `null` se o original não é desta
 * organização. O histórico de execuções não é copiado: a cópia começa sem ninguém.
 */
export async function duplicarFluxo(db: SupabaseClient, org: string, userId: string | null, id: string, nome: string): Promise<{ id: string } | null> {
  const original = await lerFluxoDaOrg(db, org, id);
  if (!original) return null;
  const base = original.rascunho && typeof original.rascunho === "object" && !Array.isArray(original.rascunho) ? (original.rascunho as Record<string, unknown>) : {};
  // A cópia mora na mesma pasta do original: é onde a pessoa vai procurá-la.
  return criarFluxo(db, org, userId, nome, { ...structuredClone(base), nome }, original.pastaId);
}

/** Troca o nome do fluxo na coluna e no rascunho (o canvas lê o nome do rascunho). O publicado não muda: nome não é lógica. */
export async function renomearFluxo(db: SupabaseClient, org: string, id: string, nome: string): Promise<boolean> {
  const atual = await lerFluxoDaOrg(db, org, id);
  if (!atual) return false;
  const base = atual.rascunho && typeof atual.rascunho === "object" && !Array.isArray(atual.rascunho) ? (atual.rascunho as Record<string, unknown>) : {};
  return salvarRascunho(db, org, id, { ...base, nome }, nome);
}

/** Grava o que o canvas editou. NÃO toca no publicado nem na versão: o motor segue rodando o que foi publicado. */
export async function salvarRascunho(db: SupabaseClient, org: string, id: string, rascunho: unknown, nome?: string): Promise<boolean> {
  const { data, error } = await db
    .from("fluxos")
    .update(nome ? { rascunho, nome } : { rascunho })
    .eq("organization_id", org)
    .eq("id", id)
    .is("archived_at", null)
    .select("id");
  if (error) throw falha("Não foi possível salvar o rascunho", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

export async function publicar(
  db: SupabaseClient,
  org: string,
  id: string,
): Promise<{ ok: true; versao: number } | { ok: false; problemas: string[] }> {
  const linha = await lerFluxoDaOrg(db, org, id);
  if (!linha) return { ok: false, problemas: ["fluxo não encontrado"] };
  const lido = lerFluxo(linha.rascunho);
  if (!lido.ok) return { ok: false, problemas: lido.problemas };
  const problemas = validarGrafo(lido.fluxo);
  if (problemas.length > 0) return { ok: false, problemas };

  const versao = linha.versao + 1;
  // O `eq("versao", ...)` é a trava otimista: se duas pessoas publicam juntas, só uma sobe a versão.
  const { data, error } = await db
    .from("fluxos")
    .update({ publicado: lido.fluxo, versao, publicado_em: new Date().toISOString(), nome: lido.fluxo.nome })
    .eq("organization_id", org)
    .eq("id", id)
    .eq("versao", linha.versao)
    .select("id");
  if (error) throw falha("Não foi possível publicar o fluxo", error);
  if (((data as unknown[] | null) ?? []).length === 0) return { ok: false, problemas: ["outra pessoa publicou ao mesmo tempo: abra o fluxo de novo"] };
  return { ok: true, versao };
}

export async function definirAtivo(db: SupabaseClient, org: string, id: string, ativo: boolean): Promise<"ok" | "sem_publicado" | "nao_encontrado"> {
  const linha = await lerFluxoDaOrg(db, org, id);
  if (!linha) return "nao_encontrado";
  if (ativo && linha.publicado === null) return "sem_publicado";
  const { error } = await db.from("fluxos").update({ ativo }).eq("organization_id", org).eq("id", id);
  if (error) throw falha("Não foi possível mudar o estado do fluxo", error);
  return "ok";
}

/** Arquivar tira da lista e do motor, e preserva o histórico de quem passou por ele. */
export async function arquivar(db: SupabaseClient, org: string, id: string): Promise<void> {
  const { error } = await db
    .from("fluxos")
    .update({ ativo: false, archived_at: new Date().toISOString() })
    .eq("organization_id", org)
    .eq("id", id);
  if (error) throw falha("Não foi possível arquivar o fluxo", error);
}

export interface FluxoAtivo {
  id: string;
  versao: number;
  /** Só os gatilhos desta conta: o gatilho com `conta` preenchida de outra conta não casa aqui. */
  fluxo: Fluxo;
}

/** Os fluxos ativos que servem a esta conta, na ordem de criação (o primeiro que casa dispara). */
export async function listarAtivosDaConta(db: SupabaseClient, org: string, contaId: string): Promise<FluxoAtivo[]> {
  const { data, error } = await db
    .from("fluxos")
    .select("id, versao, publicado")
    .eq("organization_id", org)
    .eq("ativo", true)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw falha("Não foi possível listar os fluxos ativos", error);
  const saida: FluxoAtivo[] = [];
  for (const r of (data ?? []) as { id: string; versao: number; publicado: unknown }[]) {
    const lido = lerFluxo(r.publicado);
    // Publicado corrompido (edição à mão no banco) não derruba os outros fluxos da conta.
    if (!lido.ok) continue;
    const gatilhos = lido.fluxo.gatilhos.filter((g) => !g.conta || g.conta === contaId);
    if (gatilhos.length === 0) continue;
    saida.push({ id: r.id, versao: Number(r.versao), fluxo: { ...lido.fluxo, gatilhos } });
  }
  return saida;
}

/**
 * O contexto que a execução GUARDA. Nome, @ e etiquetas ficam de fora de propósito: identificam a pessoa, e
 * a execução vive depois da anonimização do contato. Ao retomar, o disparo os lê do contato vivo
 * (`contatoPorId`), o que ainda dá o nome e as etiquetas de AGORA, não os do dia em que o fluxo começou.
 */
export function contextoParaJson(c: ContextoDoFluxo): Record<string, unknown> {
  return { origem: c.origem, palavra: c.palavra, primeiraVez: c.primeiraVez, hora: c.hora, vars: c.vars ?? {}, repeticoes: c.repeticoes ?? {}, respostaPrivadaUsada: c.respostaPrivadaUsada === true };
}

export function contextoDoJson(j: unknown): ContextoDoFluxo {
  const o = (j ?? {}) as Record<string, unknown>;
  return {
    origem: (o.origem as ContextoDoFluxo["origem"]) ?? "dm",
    palavra: (o.palavra as string | null) ?? null,
    primeiraVez: Boolean(o.primeiraVez),
    etiquetas: new Set(),
    nome: null,
    usuario: null,
    hora: Number(o.hora ?? 0),
    vars: o.vars && typeof o.vars === "object" ? (o.vars as Record<string, unknown>) : {},
    repeticoes: o.repeticoes && typeof o.repeticoes === "object" ? (o.repeticoes as Record<string, number>) : {},
    respostaPrivadaUsada: o.respostaPrivadaUsada === true,
  };
}

export interface NovaExecucao {
  fluxoId: string;
  fluxoVersao: number;
  contactId: string;
  contaId: string;
  /** `comment:<id>` ou `mid:<id>`: a Meta reentrega o webhook, e a segunda entrega não pode virar outra execução. */
  eventoChave: string;
  noAtual: string | null;
  contexto: Record<string, unknown>;
}

export async function abrirExecucao(db: SupabaseClient, org: string, e: NovaExecucao): Promise<{ criada: true; id: string } | { criada: false; id: null }> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .insert({
      organization_id: org,
      fluxo_id: e.fluxoId,
      fluxo_versao: e.fluxoVersao,
      contact_id: e.contactId,
      social_account_id: e.contaId,
      evento_chave: e.eventoChave,
      estado: "rodando",
      no_atual: e.noAtual,
      contexto: e.contexto,
    })
    .select("id")
    .single();
  if (error?.code === "23505") return { criada: false, id: null };
  if (error || !data) throw falha("Não foi possível abrir a execução", error ?? {});
  return { criada: true, id: (data as { id: string }).id };
}

export interface NovoEstado {
  estado: "rodando" | "esperando" | "concluida" | "falhou" | "cancelada";
  noAtual: string | null;
  esperaPor: "tempo" | "resposta" | "clique" | null;
  /** Quando acordar (espera por tempo) ou quando desistir (espera por resposta ou clique com prazo). */
  acordarEm: Date | null;
  historico: PassoDoHistorico[];
  contexto: Record<string, unknown>;
  motivo?: string | null;
}

export async function gravarEstado(db: SupabaseClient, org: string, id: string, s: NovoEstado): Promise<void> {
  const { error } = await db
    .from("fluxo_execucoes")
    .update({
      estado: s.estado,
      no_atual: s.noAtual,
      espera_por: s.esperaPor,
      acordar_em: s.acordarEm ? s.acordarEm.toISOString() : null,
      historico: s.historico,
      contexto: s.contexto,
      motivo: s.motivo ?? null,
    })
    .eq("organization_id", org)
    .eq("id", id);
  if (error) throw falha("Não foi possível gravar o estado da execução", error);
}

export interface ExecucaoParada {
  id: string;
  organizationId: string;
  fluxoId: string;
  fluxoVersao: number;
  contactId: string;
  contaId: string;
  noAtual: string | null;
  esperaPor: "tempo" | "resposta" | "clique" | null;
  contexto: unknown;
  historico: PassoDoHistorico[];
}

function paraExecucao(r: Record<string, unknown>): ExecucaoParada {
  return {
    id: r.id as string,
    organizationId: r.organization_id as string,
    fluxoId: r.fluxo_id as string,
    fluxoVersao: Number(r.fluxo_versao),
    contactId: r.contact_id as string,
    contaId: r.social_account_id as string,
    noAtual: (r.no_atual as string | null) ?? null,
    esperaPor: (r.espera_por as ExecucaoParada["esperaPor"]) ?? null,
    contexto: r.contexto,
    historico: Array.isArray(r.historico) ? (r.historico as PassoDoHistorico[]) : [],
  };
}

const COLUNAS_EXEC = "id, organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, no_atual, espera_por, contexto, historico";

/** Para o CRON: as esperas cujo prazo venceu, em todas as organizações (cada linha leva a sua). */
export async function execucoesParaAcordar(db: SupabaseClient, agora: Date, limite: number, excluirOrgs: string[] = []): Promise<ExecucaoParada[]> {
  let q = db
    .from("fluxo_execucoes")
    .select(COLUNAS_EXEC)
    .eq("estado", "esperando")
    .lte("acordar_em", agora.toISOString());
  // Organização parada (suspensa, arquivada) fica de fora NA consulta: as esperas vencidas dela, se entrassem
  // no limite, tirariam a vez das organizações que estão operando.
  if (excluirOrgs.length > 0) q = q.not("organization_id", "in", `(${excluirOrgs.join(",")})`);
  const { data, error } = await q.order("acordar_em", { ascending: true }).limit(limite);
  if (error) throw falha("Não foi possível listar as esperas vencidas", error);
  return ((data ?? []) as Record<string, unknown>[]).map(paraExecucao);
}

/** A execução parada esperando resposta ou clique deste contato nesta conta (a mais recente). */
export async function execucaoEsperando(db: SupabaseClient, org: string, contactId: string, contaId: string): Promise<ExecucaoParada | null> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .select(COLUNAS_EXEC)
    .eq("organization_id", org)
    .eq("contact_id", contactId)
    .eq("social_account_id", contaId)
    .eq("estado", "esperando")
    .in("espera_por", ["resposta", "clique"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw falha("Não foi possível procurar a execução parada", error);
  return data ? paraExecucao(data as Record<string, unknown>) : null;
}

/** O publicado de uma VERSÃO antiga não é guardado: a execução retoma na versão atual, se o nó ainda existir. */
export async function publicadoAtual(db: SupabaseClient, org: string, fluxoId: string): Promise<{ fluxo: Fluxo; versao: number; ativo: boolean } | null> {
  const { data, error } = await db
    .from("fluxos")
    .select("versao, ativo, publicado")
    .eq("organization_id", org)
    .eq("id", fluxoId)
    .maybeSingle();
  if (error) throw falha("Não foi possível ler o fluxo publicado", error);
  if (!data) return null;
  const r = data as { versao: number; ativo: boolean; publicado: unknown };
  const lido = lerFluxo(r.publicado);
  return lido.ok ? { fluxo: lido.fluxo, versao: Number(r.versao), ativo: Boolean(r.ativo) } : null;
}

/**
 * Assume a execução parada: `esperando` vira `rodando` numa instrução só, e quem chega depois (o segundo
 * clique, o cron junto com a resposta) encontra `rodando` e perde. É a trava que impede o mesmo clique de
 * mandar a mesma DM duas vezes.
 */
export async function assumirExecucao(db: SupabaseClient, org: string, id: string): Promise<boolean> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .update({ estado: "rodando", acordar_em: null })
    .eq("organization_id", org)
    .eq("id", id)
    .eq("estado", "esperando")
    .select("id");
  if (error) throw falha("Não foi possível assumir a execução", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

/** A execução parada com ESTE id, mas só se for deste contato e desta conta (o clique de outra pessoa não a acorda). */
export async function execucaoParadaPorId(db: SupabaseClient, org: string, id: string, contactId: string, contaId: string): Promise<ExecucaoParada | null> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .select(COLUNAS_EXEC)
    .eq("organization_id", org)
    .eq("id", id)
    .eq("contact_id", contactId)
    .eq("social_account_id", contaId)
    .eq("estado", "esperando")
    .maybeSingle();
  if (error) throw falha("Não foi possível procurar a execução do clique", error);
  return data ? paraExecucao(data as Record<string, unknown>) : null;
}

/** A pessoa já passou por algum fluxo desta organização? (a "primeira vez" das condições) */
export async function jaPassouPorFluxo(db: SupabaseClient, org: string, contactId: string): Promise<boolean> {
  const { data, error } = await db.from("fluxo_execucoes").select("id").eq("organization_id", org).eq("contact_id", contactId).limit(1);
  if (error) throw falha("Não foi possível consultar o histórico da pessoa", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

export interface LinhaDeExecucao {
  id: string;
  estado: string;
  noAtual: string | null;
  motivo: string | null;
  contactId: string;
  contatoNome: string | null;
  eventoChave: string;
  historico: PassoDoHistorico[];
  createdAt: string | null;
  updatedAt: string | null;
}

/** As últimas execuções de um fluxo: quem passou, por onde foi (o histórico) e onde parou ou falhou. */
export async function listarExecucoes(db: SupabaseClient, org: string, fluxoId: string, limite = 50): Promise<LinhaDeExecucao[]> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .select("id, estado, no_atual, motivo, contact_id, evento_chave, historico, created_at, updated_at")
    .eq("organization_id", org)
    .eq("fluxo_id", fluxoId)
    .order("created_at", { ascending: false })
    .limit(limite);
  if (error) throw falha("Não foi possível listar as execuções", error);
  const linhas = (data ?? []) as Record<string, unknown>[];
  const ids = [...new Set(linhas.map((r) => r.contact_id as string))];
  const nomes = new Map<string, string>();
  if (ids.length > 0) {
    const { data: contatos } = await db.from("contacts").select("id, name, display_name").eq("organization_id", org).in("id", ids);
    for (const c of (contatos ?? []) as { id: string; name?: string | null; display_name?: string | null }[]) nomes.set(c.id, nomeDoContato(c) ?? "");
  }
  return linhas.map((r) => ({
    id: r.id as string,
    estado: r.estado as string,
    noAtual: (r.no_atual as string | null) ?? null,
    motivo: (r.motivo as string | null) ?? null,
    contactId: r.contact_id as string,
    contatoNome: nomes.get(r.contact_id as string) || null,
    eventoChave: r.evento_chave as string,
    historico: Array.isArray(r.historico) ? (r.historico as PassoDoHistorico[]) : [],
    createdAt: (r.created_at as string | null) ?? null,
    updatedAt: (r.updated_at as string | null) ?? null,
  }));
}

/**
 * Para o CRON: a execução que ficou `rodando` além do limite (o processo caiu entre abrir e gravar o estado)
 * vira `falhou`/`interrompida`. Sem isto ela ficaria "rodando" para sempre e a segunda entrega do mesmo
 * comentário, vendo a chave já usada, também não faria nada. Devolve quantas encerrou.
 */
export async function encerrarTravadas(db: SupabaseClient, agora: Date, minutos: number): Promise<number> {
  const corte = new Date(agora.getTime() - minutos * 60_000).toISOString();
  const { data, error } = await db
    .from("fluxo_execucoes")
    .update({ estado: "falhou", motivo: "interrompida" })
    .eq("estado", "rodando")
    .lte("updated_at", corte)
    .select("id");
  if (error) throw falha("Não foi possível encerrar as execuções travadas", error);
  return ((data as unknown[] | null) ?? []).length;
}

/** O tamanho do que o relatório lê: acima disto o número vira "pelo menos" (`truncado`), nunca um número errado calado. */
export const TETO_DE_EXECUCOES_NO_RELATORIO = 50_000;
const PAGINA_DO_RELATORIO = 1000;

/**
 * TODAS as execuções de um fluxo (até o teto), da mais nova para a mais antiga, em páginas: o contador e a lista
 * de pessoas leem daqui, e por isso mostram o REAL e não as últimas 500.
 */
export async function lerExecucoesDoFluxo(db: SupabaseClient, org: string, fluxoId: string): Promise<{ execucoes: ExecucaoLida[]; truncado: boolean }> {
  const execucoes: ExecucaoLida[] = [];
  for (let de = 0; de < TETO_DE_EXECUCOES_NO_RELATORIO; de += PAGINA_DO_RELATORIO) {
    const { data, error } = await db
      .from("fluxo_execucoes")
      .select("id, contact_id, estado, no_atual, motivo, historico, contexto, created_at, updated_at")
      .eq("organization_id", org)
      .eq("fluxo_id", fluxoId)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(de, de + PAGINA_DO_RELATORIO - 1);
    if (error) throw falha("Não foi possível ler as execuções", error);
    const linhas = (data ?? []) as Record<string, unknown>[];
    for (const r of linhas) {
      execucoes.push({
        id: r.id as string,
        contactId: r.contact_id as string,
        estado: r.estado as string,
        noAtual: (r.no_atual as string | null) ?? null,
        motivo: (r.motivo as string | null) ?? null,
        historico: Array.isArray(r.historico) ? (r.historico as PassoDoHistorico[]) : [],
        contexto: r.contexto && typeof r.contexto === "object" ? (r.contexto as Record<string, unknown>) : null,
        criadaEm: (r.created_at as string | null) ?? null,
        atualizadaEm: (r.updated_at as string | null) ?? null,
      });
    }
    if (linhas.length < PAGINA_DO_RELATORIO) return { execucoes, truncado: false };
  }
  return { execucoes, truncado: true };
}

/** As passagens de UMA pessoa por UM fluxo, da mais nova para a mais antiga: a ficha dela mostra cada uma. */
export async function listarExecucoesDoContato(db: SupabaseClient, org: string, fluxoId: string, contactId: string, limite: number): Promise<ExecucaoLida[]> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .select("id, contact_id, estado, no_atual, motivo, historico, contexto, created_at, updated_at")
    .eq("organization_id", org)
    .eq("fluxo_id", fluxoId)
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(limite);
  if (error) throw falha("Não foi possível ler as execuções do contato", error);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    contactId: r.contact_id as string,
    estado: r.estado as string,
    noAtual: (r.no_atual as string | null) ?? null,
    motivo: (r.motivo as string | null) ?? null,
    historico: Array.isArray(r.historico) ? (r.historico as PassoDoHistorico[]) : [],
    contexto: r.contexto && typeof r.contexto === "object" ? (r.contexto as Record<string, unknown>) : null,
    criadaEm: (r.created_at as string | null) ?? null,
    atualizadaEm: (r.updated_at as string | null) ?? null,
  }));
}

/** Os contadores de cada node e de cada gatilho de um fluxo, sobre todas as execuções. */
export async function contadoresDoFluxo(
  db: SupabaseClient,
  org: string,
  fluxoId: string,
  gatilhoIds: readonly string[],
): Promise<{ contadores: Record<string, ContadorDoNo>; truncado: boolean }> {
  const { execucoes, truncado } = await lerExecucoesDoFluxo(db, org, fluxoId);
  return { contadores: contarPorNo(execucoes, gatilhoIds), truncado };
}

/**
 * Tentar de novo: a execução FALHADA deste fluxo e desta organização volta a `esperando`, para o disparo repetir o
 * nó em que ela parou (depois do ajuste no fluxo). Devolve a execução, ou `null` se não era uma falhada daqui.
 */
export async function reabrirParaRepetir(db: SupabaseClient, org: string, fluxoId: string, id: string): Promise<ExecucaoParada | null> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .update({ estado: "esperando", motivo: null, acordar_em: null, espera_por: null })
    .eq("organization_id", org)
    .eq("fluxo_id", fluxoId)
    .eq("id", id)
    .eq("estado", "falhou")
    .select(COLUNAS_EXEC);
  if (error) throw falha("Não foi possível reabrir a execução", error);
  const linha = ((data as Record<string, unknown>[] | null) ?? [])[0];
  return linha ? paraExecucao(linha) : null;
}

/**
 * "A próxima publicação" chegou: o gatilho passa a valer SÓ para ela. Troca `midia: "proxima"` pelo id nos dois
 * lugares em que o gatilho mora (o rascunho que a tela edita e o publicado que o motor roda) e apaga a data.
 * Só mexe em gatilho que AINDA é "proxima": duas entregas do mesmo comentário não se atropelam.
 */
export async function fixarMidiaDoGatilho(db: SupabaseClient, org: string, fluxoId: string, gatilhoId: string, midiaId: string): Promise<void> {
  const { data, error } = await db.from("fluxos").select("rascunho, publicado").eq("organization_id", org).eq("id", fluxoId).maybeSingle();
  if (error) throw falha("Não foi possível ler o fluxo", error);
  if (!data) return;
  const fixar = (fonte: unknown): unknown => {
    const f = fonte as { gatilhos?: Record<string, unknown>[] } | null;
    if (!f || !Array.isArray(f.gatilhos)) return fonte;
    return { ...f, gatilhos: f.gatilhos.map((g) => (g.id === gatilhoId && g.midia === "proxima" ? { ...g, midia: midiaId, proxima_a_partir_de: null } : g)) };
  };
  const linha = data as { rascunho: unknown; publicado: unknown };
  const { error: erro } = await db
    .from("fluxos")
    .update({ rascunho: fixar(linha.rascunho), publicado: linha.publicado ? fixar(linha.publicado) : linha.publicado })
    .eq("organization_id", org)
    .eq("id", fluxoId);
  if (erro) throw falha("Não foi possível fixar a publicação do gatilho", erro);
}

/** Por quanto tempo um fluxo parado esperando a pessoa ainda "tem a vez" da conversa: a janela de DM da Meta. */
export const HORAS_DE_VEZ_DO_FLUXO = 24;

/**
 * Há um fluxo ESPERANDO a resposta (ou o clique) desta pessoa? Enquanto houver, uma DM dela é do fluxo, e o agente
 * de IA não pode responder por cima. A vez é LIMITADA: execução parada há mais de 24 horas (a janela de DM já fechou)
 * não cala o agente — um fluxo travado nunca pode silenciar uma pessoa para sempre.
 */
export async function temFluxoEsperandoResposta(db: SupabaseClient, org: string, contactId: string, agora: Date = new Date()): Promise<boolean> {
  const desde = new Date(agora.getTime() - HORAS_DE_VEZ_DO_FLUXO * 3600_000).toISOString();
  const { data, error } = await db
    .from("fluxo_execucoes")
    .select("id")
    .eq("organization_id", org)
    .eq("contact_id", contactId)
    .eq("estado", "esperando")
    .in("espera_por", ["resposta", "clique"])
    .gte("updated_at", desde)
    .limit(1);
  if (error) throw falha("Não foi possível ver se há fluxo esperando", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

/**
 * Cancelar: a execução que está ESPERANDO (ou rodando) deste fluxo e desta organização termina como `cancelada`, sem
 * mandar mais nada. Quem já terminou não muda. Devolve `true` se cancelou.
 */
export async function cancelarExecucao(db: SupabaseClient, org: string, fluxoId: string, id: string): Promise<boolean> {
  const { data, error } = await db
    .from("fluxo_execucoes")
    .update({ estado: "cancelada", motivo: "cancelada_manualmente", acordar_em: null, espera_por: null })
    .eq("organization_id", org)
    .eq("fluxo_id", fluxoId)
    .eq("id", id)
    .in("estado", ["esperando", "rodando"])
    .select("id");
  if (error) throw falha("Não foi possível cancelar a execução", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

/** Quantas execuções a lista de fluxos lê no total (as mais novas): acima disto o resumo vira "pelo menos". */
export const TETO_DE_EXECUCOES_NO_RESUMO = 20_000;

/**
 * O resumo de CADA fluxo da organização, numa leitura só (a lista não pode fazer uma chamada por card). Lê as
 * execuções mais novas até o teto; `truncado` avisa que o número é "pelo menos". Fluxo sem execução não aparece
 * no mapa: quem lê trata como `RESUMO_VAZIO`.
 */
export async function resumosDosFluxos(db: SupabaseClient, org: string): Promise<{ resumos: Record<string, ResumoDoFluxo>; truncado: boolean }> {
  const porFluxo = new Map<string, { estado: string; noAtual: string | null; historico: PassoDoHistorico[] }[]>();
  let truncado = true;
  for (let de = 0; de < TETO_DE_EXECUCOES_NO_RESUMO; de += PAGINA_DO_RELATORIO) {
    const { data, error } = await db
      .from("fluxo_execucoes")
      .select("fluxo_id, estado, no_atual, historico")
      .eq("organization_id", org)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(de, de + PAGINA_DO_RELATORIO - 1);
    if (error) throw falha("Não foi possível ler as execuções", error);
    const linhas = (data ?? []) as Record<string, unknown>[];
    for (const r of linhas) {
      const id = r.fluxo_id as string;
      const lista = porFluxo.get(id) ?? [];
      lista.push({
        estado: r.estado as string,
        noAtual: (r.no_atual as string | null) ?? null,
        historico: Array.isArray(r.historico) ? (r.historico as PassoDoHistorico[]) : [],
      });
      porFluxo.set(id, lista);
    }
    if (linhas.length < PAGINA_DO_RELATORIO) {
      truncado = false;
      break;
    }
  }
  const resumos: Record<string, ResumoDoFluxo> = {};
  for (const [id, lista] of porFluxo) resumos[id] = resumirExecucoes(lista);
  return { resumos, truncado };
}

// ─── Pastas ───────────────────────────────────────────────────────────────────

export interface PastaDeFluxo {
  id: string;
  nome: string;
}

export async function listarPastas(db: SupabaseClient, org: string): Promise<PastaDeFluxo[]> {
  const { data, error } = await db.from("fluxo_pastas").select("id, nome").eq("organization_id", org).order("nome", { ascending: true });
  if (error) throw falha("Não foi possível listar as pastas", error);
  return ((data ?? []) as { id: string; nome: string }[]).map((p) => ({ id: p.id, nome: p.nome }));
}

/** Cria a pasta. `"duplicada"`: já existe uma com este nome (sem ligar para caixa) nesta organização. */
export async function criarPasta(db: SupabaseClient, org: string, userId: string | null, nome: string): Promise<{ id: string } | "duplicada"> {
  const { data, error } = await db.from("fluxo_pastas").insert({ organization_id: org, nome, created_by: userId }).select("id").single();
  if (error?.code === "23505") return "duplicada";
  if (error || !data) throw falha("Não foi possível criar a pasta", error ?? {});
  return { id: (data as { id: string }).id };
}

export async function renomearPasta(db: SupabaseClient, org: string, id: string, nome: string): Promise<"ok" | "nao_encontrada" | "duplicada"> {
  const { data, error } = await db.from("fluxo_pastas").update({ nome }).eq("organization_id", org).eq("id", id).select("id");
  if (error?.code === "23505") return "duplicada";
  if (error) throw falha("Não foi possível renomear a pasta", error);
  return ((data as unknown[] | null) ?? []).length > 0 ? "ok" : "nao_encontrada";
}

/** Apaga a pasta; os fluxos dela voltam para "sem pasta" (a FK é `on delete set null`). */
export async function apagarPasta(db: SupabaseClient, org: string, id: string): Promise<boolean> {
  const { data, error } = await db.from("fluxo_pastas").delete().eq("organization_id", org).eq("id", id).select("id");
  if (error) throw falha("Não foi possível apagar a pasta", error);
  return ((data as unknown[] | null) ?? []).length > 0;
}

/** Move o fluxo para a pasta (ou para fora de qualquer pasta, com `null`). A pasta precisa ser DESTA organização. */
export async function moverFluxo(db: SupabaseClient, org: string, id: string, pastaId: string | null): Promise<"ok" | "fluxo_nao_encontrado" | "pasta_nao_encontrada"> {
  if (pastaId !== null) {
    const { data, error } = await db.from("fluxo_pastas").select("id").eq("organization_id", org).eq("id", pastaId).maybeSingle();
    if (error) throw falha("Não foi possível ler a pasta", error);
    if (!data) return "pasta_nao_encontrada";
  }
  const { data, error } = await db.from("fluxos").update({ pasta_id: pastaId }).eq("organization_id", org).eq("id", id).is("archived_at", null).select("id");
  if (error) throw falha("Não foi possível mover o fluxo", error);
  return ((data as unknown[] | null) ?? []).length > 0 ? "ok" : "fluxo_nao_encontrado";
}
