/**
 * O EXECUTOR do fluxo em grafo: dado o estado da execução, anda de nó em nó até TERMINAR, FALHAR ou PARAR
 * (esperando um tempo, uma resposta ou um clique). Os efeitos (responder, enviar DM, etiquetar) são PORTAS
 * injetadas: o executor não sabe o que é a Meta nem o banco, e por isso o teste prova o desenho sem rede.
 *
 * Retomar é pedir ao executor para SAIR do nó parado por uma porta (`entrada`): o cron acorda uma espera por
 * `saida`, uma espera vencida sai por `tempo_esgotado`, o clique no botão sai por `botao:<id>`.
 *
 * Falha de um nó segue a porta `erro`; sem ligação nela a execução TERMINA falhada com o motivo e o resto do
 * fluxo não roda (mandar a DM depois de a resposta pública falhar sem a pessoa decidir isso é pior que parar).
 * Nenhuma execução roda para sempre: o teto é de 200 passos por chamada.
 */
import { destinoDoGatilho, mensagemTemEscolhas, portasDoNo, type Fluxo, type NoDoFluxo } from "./schema";
import { condicaoVale, preencher, preencherCorpo, urlDoBotao, type ContextoDoFluxo } from "./variaveis";

export const TETO_DE_PASSOS = 200;

export interface PassoDoHistorico {
  no: string;
  tipo: NoDoFluxo["tipo"];
  estado: "feito" | "falhou" | "esperando";
  detalhe?: string;
  em: string;
}

export interface EstadoDaExecucao {
  /** O nó a rodar (execução nova) ou o nó em que a execução está PARADA (retomada, com `entrada`). */
  noAtual: string | null;
  contexto: ContextoDoFluxo;
  historico: PassoDoHistorico[];
  passos: number;
}

export type Parada =
  | { tipo: "esperar_tempo"; acordarEm: Date }
  | { tipo: "esperar_resposta"; ate: Date | null }
  | { tipo: "esperar_clique"; ate: Date | null };

export interface MensagemParaEnviar {
  envio: "dentro_da_janela" | "resposta_privada";
  conteudos: {
    texto: string;
    botoes: { id: string; titulo: string; acao: "postback" | "url"; url?: string }[];
    /** Chips soltos depois do texto (`quick_replies`); o clique sai pela porta `rapida:<id>`. */
    respostasRapidas?: { id: string; titulo: string }[];
  }[];
}

export interface PortasDoFluxo {
  responderComentario(texto: string): Promise<void>;
  enviarMensagem(mensagem: MensagemParaEnviar): Promise<{ mensagemId: string }>;
  etiquetar(etiqueta: string, acao: "adicionar" | "remover"): Promise<void>;
  /** Chama uma URL de fora (bloco HTTP). Ausente = o canal não oferece: o nó falha com motivo, nunca em silêncio. */
  chamarHttp?(req: { metodo: string; url: string; corpo: string; cabecalhos: { nome: string; valor: string }[] }): Promise<{ status: number; corpo: unknown }>;
  /**
   * A passagem ao agente: o fluxo tomou a última DM da pessoa (o agente não acordou por ela) e agora devolve a vez, então o
   * agente responde a essa mensagem. Falhar aqui NUNCA falha o fluxo: o agente responde à próxima.
   */
  passarAoAgente?(): Promise<void>;
  /** Começa outro fluxo para o mesmo contato. `profundidade` é quantos fluxos já se encadearam até aqui. */
  iniciarFluxo?(fluxoId: string, profundidade: number): Promise<void>;
  /** Leva o negócio do contato para a etapa (cria, move ou fecha). Devolve o que fez, para o histórico. */
  /** Deixa um comentário no negócio aberto do contato. */
  comentarNoNegocio?(texto: string): Promise<string>;
  /** Avisa a equipe na Central de avisos. */
  notificar?(titulo: string, mensagem: string): Promise<string>;
  /** Passa o contato para o atendente (carteira e conversas). */
  atendente?(userId: string): Promise<string>;
  negocio?(pipelineId: string, stageId: string, motivoDaPerda?: string): Promise<string>;
  /** Apaga o campo personalizado do contato do fluxo. */
  limparCampo?(campo: string): Promise<void>;
  /** Grava o campo personalizado do contato do fluxo. */
  definirCampo?(campo: string, valor: string): Promise<void>;
  /** Número em [0, 1): injetado para o teste ser determinístico (sorteio de texto e de ramo). */
  aleatorio(): number;
  agora(): Date;
}

export type ResultadoDaExecucao =
  | { fim: "concluida"; estado: EstadoDaExecucao; parada?: undefined; motivo?: undefined }
  | { fim: "falhou"; estado: EstadoDaExecucao; motivo: string; parada?: undefined }
  | { fim: "parada"; estado: EstadoDaExecucao; parada: Parada; motivo?: undefined };

/** O primeiro nó depois do gatilho, ou `null` se o gatilho não leva a nada. */
/** A próxima vez em que for HH:MM em Brasília (UTC-3): hoje, se ainda não passou; senão, amanhã. */
export function proximaOcorrencia(hora: string, agora: Date): Date {
  const [h, m] = hora.split(":").map(Number) as [number, number];
  const local = new Date(agora.getTime() - 3 * 3600_000);
  let alvo = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), h, m) + 3 * 3600_000;
  if (alvo <= agora.getTime()) alvo += 24 * 3600_000;
  return new Date(alvo);
}

export function primeiroNo(fluxo: Fluxo, gatilhoId: string): string | null {
  return destinoDoGatilho(fluxo, gatilhoId);
}

type Saida = { porta: string; detalhe?: string } | { parada: Parada; detalhe?: string } | { encerrar: true; detalhe: string };

/** `repeticao`: a pessoa escreveu em vez de clicar e o passo repete a pergunta (só a mensagem com `repetir` usa). */
async function rodarNo(no: NoDoFluxo, estado: EstadoDaExecucao, portas: PortasDoFluxo, repeticao = false): Promise<Saida> {
  const ctx = estado.contexto;
  switch (no.tipo) {
    case "responder_comentario": {
      const texto = no.textos[Math.min(no.textos.length - 1, Math.floor(portas.aleatorio() * no.textos.length))]!;
      await portas.responderComentario(preencher(texto, ctx));
      return { porta: "saida" };
    }
    case "mensagem": {
      // O botão de link cuja URL não resolve para um https válido NÃO sai (melhor sem o botão que com link torto):
      // o resto da mensagem segue e o aviso fica no histórico do passo.
      const avisos: string[] = [];
      const montar = (c: (typeof no.conteudos)[number]): MensagemParaEnviar["conteudos"][number] => ({
        texto: preencher(c.texto, ctx),
        ...(c.respostas_rapidas.length > 0 ? { respostasRapidas: c.respostas_rapidas.map((r) => ({ id: r.id, titulo: r.titulo })) } : {}),
        botoes: c.botoes.flatMap((b): MensagemParaEnviar["conteudos"][number]["botoes"] => {
          if (b.acao !== "url") return [{ id: b.id, titulo: b.titulo, acao: b.acao }];
          const url = urlDoBotao(b.url, ctx);
          if (url === null) {
            avisos.push(`botão «${b.titulo}» sem link válido`);
            return [];
          }
          return [{ id: b.id, titulo: b.titulo, acao: b.acao, url }];
        }),
      });
      let conteudos: MensagemParaEnviar["conteudos"];
      let feitas = 0;
      if (repeticao && no.repetir) {
        // Uma variação sorteada, com as MESMAS opções da pergunta (a última que tem escolhas), para a pessoa poder clicar.
        const opcoes = [...no.conteudos].reverse().find((c) => c.respostas_rapidas.length > 0 || c.botoes.some((b) => b.acao === "postback")) ?? no.conteudos[no.conteudos.length - 1]!;
        const ms = no.repetir.mensagens;
        const escolhida = ms[Math.min(ms.length - 1, Math.floor(portas.aleatorio() * ms.length))]!;
        conteudos = [montar({ ...opcoes, texto: escolhida })];
        feitas = (ctx.repeticoes?.[no.id] ?? 0) + 1;
      } else {
        conteudos = no.conteudos.map(montar);
      }
      // A repetição responde a alguém que acabou de escrever: sempre dentro da janela, mesmo que o passo seja resposta privada.
      // `automatico`: resposta privada se o fluxo nasceu de um comentário E ela ainda não foi usada; senão, DM na janela.
      const envio: MensagemParaEnviar["envio"] = repeticao
        ? "dentro_da_janela"
        : no.envio === "automatico"
          ? ctx.origem.startsWith("comentario") && !ctx.respostaPrivadaUsada
            ? "resposta_privada"
            : "dentro_da_janela"
          : no.envio;
      await portas.enviarMensagem({ envio, conteudos });
      if (envio === "resposta_privada") ctx.respostaPrivadaUsada = true;
      if (repeticao && no.repetir) ctx.repeticoes = { ...ctx.repeticoes, [no.id]: feitas };
      const detalhe = [repeticao && no.repetir ? `repetição ${feitas} de ${no.repetir.vezes}` : null, ...avisos].filter(Boolean).join("; ") || undefined;
      // Com botão postback a conversa passa a depender do que a pessoa fizer: clicar (porta do botão) ou
      // responder com texto (porta `saida`). Sem botão, o fluxo segue na hora.
      const temPostback = no.conteudos.some((c) => c.botoes.some((b) => b.acao === "postback") || c.respostas_rapidas.length > 0);
      // Com acompanhamento a espera tem prazo: vencido, o cron a acorda e ela sai por `sem_engajamento`.
      const ate = no.acompanhamento ? new Date(portas.agora().getTime() + no.acompanhamento.aguardar_segundos * 1000) : null;
      if (temPostback) return { parada: { tipo: "esperar_clique", ate }, detalhe };
      if (ate) return { parada: { tipo: "esperar_resposta", ate }, detalhe };
      return { porta: "saida", detalhe };
    }
    case "condicao": {
      const resultados = no.condicoes.map((c) => condicaoVale(c, ctx));
      const vale = no.combinar === "ou" ? resultados.some(Boolean) : resultados.every(Boolean);
      return { porta: vale ? "sim" : "nao" };
    }
    case "etiquetar": {
      await portas.etiquetar(no.etiqueta, no.acao);
      ctx.etiquetas = new Set(no.acao === "remover" ? [...ctx.etiquetas].filter((e) => e !== no.etiqueta) : [...ctx.etiquetas, no.etiqueta]);
      return { porta: "saida" };
    }
    case "agente_ia":
      try {
        await portas.passarAoAgente?.();
      } catch {
        // O agente atende a próxima mensagem; a passagem em si já está registrada.
      }
      return { encerrar: true, detalhe: "Passou ao agente de IA" };
    case "acoes": {
      // Na ordem. Falhou uma, as seguintes NÃO rodam e o passo sai por "Se der erro" (as já feitas ficam feitas).
      for (const a of no.lista) {
        if (a.tipo === "adicionar_etiqueta" || a.tipo === "remover_etiqueta") {
          const acao = a.tipo === "adicionar_etiqueta" ? "adicionar" : "remover";
          await portas.etiquetar(a.etiqueta, acao);
          ctx.etiquetas = new Set(acao === "remover" ? [...ctx.etiquetas].filter((e) => e !== a.etiqueta) : [...ctx.etiquetas, a.etiqueta]);
        } else if (a.tipo === "definir_campo") {
          if (!portas.definirCampo) throw new Error("este canal não sabe definir campo");
          const valor = preencher(a.valor, ctx);
          await portas.definirCampo(a.campo, valor);
          ctx.campos = { ...(ctx.campos ?? {}), [a.campo]: valor };
        } else if (a.tipo === "comentario_negocio") {
          if (!portas.comentarNoNegocio) throw new Error("este canal não sabe comentar no negócio");
          await portas.comentarNoNegocio(preencher(a.texto, ctx));
        } else if (a.tipo === "notificar") {
          if (!portas.notificar) throw new Error("este canal não sabe avisar a equipe");
          await portas.notificar(preencher(a.titulo, ctx), preencher(a.mensagem, ctx));
        } else if (a.tipo === "atendente") {
          if (!portas.atendente) throw new Error("este canal não sabe passar o contato a um atendente");
          await portas.atendente(a.user_id);
        } else if (a.tipo === "negocio") {
          if (!portas.negocio) throw new Error("este canal não sabe mexer no negócio");
          await portas.negocio(a.pipeline_id, a.stage_id, a.motivo_perda);
        } else if (a.tipo === "iniciar_fluxo") {
          if (!portas.iniciarFluxo) throw new Error("este canal não sabe iniciar outro fluxo");
          await portas.iniciarFluxo(a.fluxo_id, Number(((ctx.vars ?? {})._profundidade as number | undefined) ?? 0));
        } else if (a.tipo === "limpar_campo") {
          if (!portas.limparCampo) throw new Error("este canal não sabe limpar campo");
          await portas.limparCampo(a.campo);
          const { [a.campo]: _tirado, ...resto } = ctx.campos ?? {};
          ctx.campos = resto;
        } else {
          const atuais = ((ctx.vars ?? {}).var ?? {}) as Record<string, unknown>;
          ctx.vars = { ...(ctx.vars ?? {}), var: { ...atuais, [a.nome]: preencher(a.valor, ctx) } };
        }
      }
      return { porta: "saida", detalhe: `${no.lista.length} ${no.lista.length === 1 ? "ação" : "ações"}` };
    }
    case "definir_campo": {
      if (!portas.definirCampo) throw new Error("este canal não sabe definir campo");
      const valor = preencher(no.valor, ctx);
      await portas.definirCampo(no.campo, valor);
      ctx.campos = { ...(ctx.campos ?? {}), [no.campo]: valor };
      return { porta: "saida" };
    }
    case "http": {
      if (!portas.chamarHttp) throw new Error("este canal não sabe chamar uma URL");
      const r = await portas.chamarHttp({
        metodo: no.metodo,
        url: no.url,
        corpo: preencherCorpo(no.corpo, ctx),
        cabecalhos: no.cabecalhos.map((c) => ({ nome: c.nome, valor: preencher(c.valor, ctx) })),
      });
      if (r.status < 200 || r.status >= 300) throw new Error(`a URL respondeu ${r.status}`);
      // A resposta fica à disposição dos passos seguintes: {{<id do bloco>.campo}}.
      ctx.vars = { ...(ctx.vars ?? {}), [no.id]: r.corpo };
      return { porta: "saida", detalhe: `HTTP ${r.status}` };
    }
    case "esperar": {
      const agora = portas.agora();
      if (no.espera.tipo === "tempo") {
        return { parada: { tipo: "esperar_tempo", acordarEm: new Date(agora.getTime() + no.espera.segundos * 1000) } };
      }
      if (no.espera.tipo === "ate_data") {
        const alvo = new Date(no.espera.quando);
        return { parada: { tipo: "esperar_tempo", acordarEm: alvo.getTime() > agora.getTime() ? alvo : agora } };
      }
      if (no.espera.tipo === "ate_horario") return { parada: { tipo: "esperar_tempo", acordarEm: proximaOcorrencia(no.espera.hora, agora) } };
      const limite = no.espera.limite_segundos;
      return { parada: { tipo: "esperar_resposta", ate: limite === null ? null : new Date(agora.getTime() + limite * 1000) } };
    }
    case "randomizador": {
      let sobra = portas.aleatorio() * 100;
      for (const ramo of no.ramos) {
        if (sobra < ramo.percentual) return { porta: `ramo:${ramo.id}` };
        sobra -= ramo.percentual;
      }
      return { porta: `ramo:${no.ramos[no.ramos.length - 1]!.id}` };
    }
  }
}

function destino(fluxo: Fluxo, de: string, porta: string): string | null | undefined {
  return fluxo.ligacoes.find((l) => l.de === de && l.porta === porta)?.para;
}

export async function executar(
  fluxo: Fluxo,
  inicial: EstadoDaExecucao,
  portas: PortasDoFluxo,
  entrada?: { porta: string },
  /** A resposta pública do gatilho: roda SÓ no começo (nunca na retomada) e, se falhar, o fluxo segue. */
  opcoes?: { respostaPublica?: { gatilhoId: string; textos: string[] } },
): Promise<ResultadoDaExecucao> {
  const nos = new Map(fluxo.nos.map((n) => [n.id, n]));
  const estado: EstadoDaExecucao = { ...inicial, historico: [...inicial.historico], contexto: { ...inicial.contexto } };

  const rp = opcoes?.respostaPublica;
  if (!entrada && rp && rp.textos.length > 0) {
    const texto = rp.textos[Math.min(rp.textos.length - 1, Math.floor(portas.aleatorio() * rp.textos.length))]!;
    try {
      await portas.responderComentario(preencher(texto, estado.contexto));
      estado.historico.push({ no: rp.gatilhoId, tipo: "responder_comentario", estado: "feito", em: portas.agora().toISOString() });
    } catch (err) {
      const detalhe = (err instanceof Error ? err.message : String(err)).slice(0, 200);
      estado.historico.push({ no: rp.gatilhoId, tipo: "responder_comentario", estado: "falhou", detalhe, em: portas.agora().toISOString() });
    }
  }

  let atual: string | null = estado.noAtual;
  let repetindo = false;
  if (entrada && atual) {
    // Retomar exige que o nó em que a execução parou ainda exista: o fluxo pode ter sido republicado sem ele.
    if (!nos.has(atual)) return { fim: "falhou", estado, motivo: `o nó "${atual}" não existe mais neste fluxo` };
    // O prazo que vence é o mesmo sinal (`tempo_esgotado`) para toda espera; na mensagem com acompanhamento ele sai por `sem_engajamento`.
    const parado = nos.get(atual);
    let saiPor = parado?.tipo === "mensagem" && entrada.porta === "tempo_esgotado" ? "sem_engajamento" : entrada.porta;
    if (parado?.tipo === "mensagem" && parado.repetir && mensagemTemEscolhas(parado) && entrada.porta === "saida") {
      // Escreveu em vez de clicar: repete a pergunta até o limite; passado o limite, desiste por "sem engajamento".
      if ((estado.contexto.repeticoes?.[parado.id] ?? 0) < parado.repetir.vezes) repetindo = true;
      else saiPor = "sem_engajamento";
    }
    if (!repetindo) atual = destino(fluxo, atual, saiPor) ?? null;
  }

  let passosDestaChamada = 0;
  while (atual !== null) {
    const no = nos.get(atual);
    if (!no) {
      estado.noAtual = atual;
      return { fim: "falhou", estado, motivo: `o nó "${atual}" não existe mais neste fluxo` };
    }
    if (passosDestaChamada >= TETO_DE_PASSOS) {
      estado.noAtual = atual;
      return { fim: "falhou", estado, motivo: "laco" };
    }
    passosDestaChamada += 1;
    estado.passos += 1;

    let saida: Saida;
    try {
      const repetirAgora = repetindo;
      repetindo = false; // vale só para este passo: se ele falhar, o desvio de erro não herda a repetição
      saida = await rodarNo(no, estado, portas, repetirAgora);
    } catch (err) {
      const detalhe = (err instanceof Error ? err.message : String(err)).slice(0, 200);
      estado.historico.push({ no: no.id, tipo: no.tipo, estado: "falhou", detalhe, em: portas.agora().toISOString() });
      const desvio = portasDoNo(no).includes("erro") ? destino(fluxo, no.id, "erro") : undefined;
      if (desvio === undefined || desvio === null) {
        estado.noAtual = no.id;
        return { fim: "falhou", estado, motivo: detalhe };
      }
      atual = desvio;
      continue;
    }

    if ("parada" in saida) {
      estado.historico.push({ no: no.id, tipo: no.tipo, estado: "esperando", detalhe: saida.detalhe, em: portas.agora().toISOString() });
      estado.noAtual = no.id;
      return { fim: "parada", estado, parada: saida.parada };
    }
    if ("encerrar" in saida) {
      estado.historico.push({ no: no.id, tipo: no.tipo, estado: "feito", detalhe: saida.detalhe, em: portas.agora().toISOString() });
      atual = null;
      break;
    }
    estado.historico.push({ no: no.id, tipo: no.tipo, estado: "feito", detalhe: no.tipo === "condicao" ? saida.porta : saida.detalhe, em: portas.agora().toISOString() });
    atual = destino(fluxo, no.id, saida.porta) ?? null;
  }

  estado.noAtual = null;
  return { fim: "concluida", estado };
}
