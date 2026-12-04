/**
 * O TESTE SIMULADO: roda o fluxo com o MESMO executor de verdade, mas com portas falsas que só ANOTAM o que fariam.
 * Nada é enviado, gravado nem chamado — nem DM, nem etiqueta, nem a URL do bloco HTTP —, então dá para testar o
 * rascunho à vontade, a qualquer hora, sem a regra de 24 horas e sem mexer em ninguém.
 *
 * Puro (sem rede e sem banco): roda inteiro no navegador. A simulação é uma conversa: o fluxo anda até parar
 * (um botão, uma pergunta); quem testa escolhe o clique ou escreve a resposta, e ele continua dali.
 */
import { origemDoEvento } from "./casar";
import { executar, primeiroNo, type EstadoDaExecucao, type Parada, type PortasDoFluxo } from "./executor";
import type { Fluxo, Gatilho } from "./schema";
import type { ContextoDoFluxo } from "./variaveis";

export interface EntradaDaSimulacao {
  gatilhoId: string;
  /** O que a pessoa escreveu (a palavra que casou, por exemplo). */
  texto: string;
  nome: string;
  etiquetas: string[];
  primeiraVez: boolean;
}

export type LinhaSimulada =
  | { tipo: "agente"; texto: string }
  | { tipo: "resposta_publica"; texto: string }
  | { tipo: "mensagem"; texto: string; botoes: { id: string; titulo: string; acao: "postback" | "url"; url?: string }[]; respostasRapidas: { id: string; titulo: string }[]; envio: string }
  | { tipo: "etiqueta"; texto: string; acao: "adicionar" | "remover" }
  | { tipo: "campo"; campo: string; valor: string }
  | { tipo: "http"; metodo: string; url: string; corpo: string }
  | { tipo: "espera"; texto: string }
  | { tipo: "fim"; texto: string; falhou: boolean };

export interface Simulacao {
  estado: EstadoDaExecucao;
  linhas: LinhaSimulada[];
  /** Onde o fluxo parou esperando a pessoa (clique ou resposta); `null` se terminou. */
  parada: Extract<Parada, { tipo: "esperar_clique" | "esperar_resposta" }> | null;
  fim: "concluida" | "falhou" | "parada";
  motivo?: string;
  /** As portas de saída que a pessoa pode escolher agora (botões e texto). */
  escolhas: { porta: string; rotulo: string }[];
}


function frase(segundos: number): string {
  for (const [s, un, pl] of [[86400, "dia", "dias"], [3600, "hora", "horas"], [60, "minuto", "minutos"]] as const) {
    if (segundos % s === 0) return `${segundos / s} ${segundos / s === 1 ? un : pl}`;
  }
  return `${segundos} s`;
}

export function gatilhoDaSimulacao(f: Fluxo, id: string): Gatilho {
  return f.gatilhos.find((g) => g.id === id) ?? f.gatilhos[0]!;
}

function contextoDe(f: Fluxo, e: EntradaDaSimulacao): ContextoDoFluxo {
  const g = gatilhoDaSimulacao(f, e.gatilhoId);
  const origem = origemDoEvento({ tipo: g.tipo === "live" ? "comentario" : g.tipo, texto: e.texto, midiaId: null, produto: null, aoVivo: g.tipo === "live" });
  const palavra = g.modo === "qualquer" ? null : (g.palavras[0] ?? null);
  return { origem, palavra, primeiraVez: e.primeiraVez, etiquetas: new Set(e.etiquetas), nome: e.nome || null, usuario: "simulado", hora: new Date().getHours(), vars: {}, campos: {} };
}

/** As portas falsas: cada uma anota a linha que apareceria na conversa. */
function portasFalsas(linhas: LinhaSimulada[]): PortasDoFluxo {
  return {
    responderComentario: async (texto) => void linhas.push({ tipo: "resposta_publica", texto }),
    enviarMensagem: async (m) => {
      for (const c of m.conteudos) linhas.push({ tipo: "mensagem", texto: c.texto, botoes: c.botoes.map((b) => ({ id: b.id, titulo: b.titulo, acao: b.acao, url: b.url })), respostasRapidas: c.respostasRapidas ?? [], envio: m.envio });
      return { mensagemId: "simulado" };
    },
    etiquetar: async (etiqueta, acao) => void linhas.push({ tipo: "etiqueta", texto: etiqueta, acao }),
    definirCampo: async (campo, valor) => void linhas.push({ tipo: "campo", campo, valor }),
    limparCampo: async (campo) => void linhas.push({ tipo: "campo", campo, valor: "" }),
    // A URL de verdade NUNCA é chamada no teste: responde como se tivesse dado certo, com um corpo vazio.
    chamarHttp: async (req) => {
      linhas.push({ tipo: "http", metodo: req.metodo, url: req.url, corpo: req.corpo });
      return { status: 200, corpo: {} };
    },
    aleatorio: () => Math.random(),
    agora: () => new Date(),
  };
}

function escolhasDe(f: Fluxo, estado: EstadoDaExecucao, parada: Simulacao["parada"]): Simulacao["escolhas"] {
  if (!parada || !estado.noAtual) return [];
  const no = f.nos.find((n) => n.id === estado.noAtual);
  if (!no) return [];
  const escolhas: Simulacao["escolhas"] = [];
  if (no.tipo === "mensagem") {
    for (const b of no.conteudos.flatMap((c) => c.botoes)) if (b.acao === "postback") escolhas.push({ porta: `botao:${b.id}`, rotulo: b.titulo });
    for (const r of no.conteudos.flatMap((c) => c.respostas_rapidas)) escolhas.push({ porta: `rapida:${r.id}`, rotulo: r.titulo });
    escolhas.push({ porta: "saida", rotulo: "Responder com texto" });
    if (no.acompanhamento) escolhas.push({ porta: "sem_engajamento", rotulo: "Ninguém clica nem responde a tempo" });
  } else if (no.tipo === "esperar") {
    escolhas.push({ porta: "saida", rotulo: "A pessoa responde" }, { porta: "tempo_esgotado", rotulo: "Ninguém responde a tempo" });
  }
  return escolhas;
}

async function andar(f: Fluxo, estado: EstadoDaExecucao, linhas: LinhaSimulada[], entrada: { porta: string } | undefined, respostaPublica?: { gatilhoId: string; textos: string[] }): Promise<Simulacao> {
  const portas = portasFalsas(linhas);
  let atual = estado;
  let proxima = entrada;
  let publica = respostaPublica;
  // Esperas de TEMPO passam sozinhas (anotando quanto seria); o teto impede um laço de espera de rodar para sempre.
  for (let giro = 0; giro < 100; giro += 1) {
    const r = await executar(f, atual, portas, proxima, { respostaPublica: publica });
    publica = undefined;
    atual = r.estado;
    if (r.fim === "concluida") {
      if (atual.historico.some((h) => h.tipo === "agente_ia")) linhas.push({ tipo: "agente", texto: "A conversa passa ao agente de IA." });
      linhas.push({ tipo: "fim", texto: "O fluxo terminou.", falhou: false });
      return { estado: atual, linhas, parada: null, fim: "concluida", escolhas: [] };
    }
    if (r.fim === "falhou") {
      linhas.push({ tipo: "fim", texto: r.motivo ?? "O fluxo falhou.", falhou: true });
      return { estado: atual, linhas, parada: null, fim: "falhou", motivo: r.motivo, escolhas: [] };
    }
    if (r.parada.tipo === "esperar_tempo") {
      const segundos = Math.max(1, Math.round((r.parada.acordarEm.getTime() - Date.now()) / 1000));
      linhas.push({ tipo: "espera", texto: `Espera de ${frase(segundos)} (no teste, segue na hora)` });
      proxima = { porta: "saida" };
      continue;
    }
    return { estado: atual, linhas, parada: r.parada, fim: "parada", escolhas: escolhasDe(f, atual, r.parada) };
  }
  linhas.push({ tipo: "fim", texto: "O teste parou: muitas esperas seguidas.", falhou: true });
  return { estado: atual, linhas, parada: null, fim: "falhou", motivo: "laco", escolhas: [] };
}

export async function iniciarSimulacao(f: Fluxo, e: EntradaDaSimulacao): Promise<Simulacao> {
  const g = gatilhoDaSimulacao(f, e.gatilhoId);
  const estado: EstadoDaExecucao = { noAtual: primeiroNo(f, g.id), contexto: contextoDe(f, e), historico: [], passos: 0 };
  const publica = (g.tipo === "comentario" || g.tipo === "live") && g.resposta_publica.length > 0 ? { gatilhoId: g.id, textos: g.resposta_publica } : undefined;
  return andar(f, estado, [], undefined, publica);
}

/** A pessoa escolheu uma saída (botão, texto ou prazo vencido): o fluxo continua dali, guardando o que já aconteceu. */
export async function continuarSimulacao(f: Fluxo, anterior: Simulacao, porta: string): Promise<Simulacao> {
  return andar(f, anterior.estado, [...anterior.linhas], { porta });
}
