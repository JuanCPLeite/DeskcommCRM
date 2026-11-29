/**
 * A EDIÇÃO do grafo, em funções puras: o canvas guarda um `Fluxo` e cada gesto (adicionar um passo na saída de
 * outro, ligar, mover, apagar, mudar um botão) é uma função daqui que devolve o `Fluxo` seguinte. Nada de
 * estado escondido no React Flow: o `Fluxo` é a única fonte, e o que o canvas mostra é derivado dele.
 *
 * Duas regras que a edição carrega para o resto do sistema não precisar conferir:
 *  - mudar um nó PODA as ligações que deixaram de ter porta (tirou o botão, sumiu a ligação dele);
 *  - adicionar um passo numa porta que já leva a algum lugar o INSERE no meio, em vez de apagar o que havia.
 */
import { TIPOS_DE_GATILHO, portasDoNo, type Fluxo, type Gatilho, type Ligacao, type NoDoFluxo, type TipoDeNo } from "../schema";

const LARGURA_DA_COLUNA = 360;
const ALTURA_DA_LINHA = 170;

export type Posicao = { x: number; y: number };

const ehGatilho = (x: Gatilho | NoDoFluxo): x is Gatilho => (TIPOS_DE_GATILHO as readonly string[]).includes(x.tipo);

export function proximoId(f: Fluxo, prefixo: "n" | "g"): string {
  const usados = new Set<string>([...f.gatilhos.map((g) => g.id), ...f.nos.map((n) => n.id)]);
  for (let i = 1; ; i++) {
    const id = `${prefixo}${i}`;
    if (!usados.has(id)) return id;
  }
}

export function novoNo(tipo: TipoDeNo, id: string): NoDoFluxo {
  switch (tipo) {
    case "mensagem":
      return { id, tipo, envio: "dentro_da_janela", conteudos: [{ tipo: "texto", texto: "Olá, {{nome}}!", botoes: [] }] };
    case "responder_comentario":
      return { id, tipo, textos: ["Te mandei no privado! 💌"] };
    case "condicao":
      return { id, tipo, condicoes: [{ campo: "origem", op: "igual", valor: "comentario_reel" }], combinar: "e" };
    case "esperar":
      return { id, tipo, espera: { tipo: "tempo", segundos: 3600 } };
    case "etiquetar":
      return { id, tipo, etiqueta: "nova-etiqueta", acao: "adicionar" };
    case "randomizador":
      return {
        id,
        tipo,
        ramos: [
          { id: "a", nome: "A", percentual: 50 },
          { id: "b", nome: "B", percentual: 50 },
        ],
      };
  }
}

function achar(f: Fluxo, id: string): Gatilho | NoDoFluxo | undefined {
  return f.gatilhos.find((g) => g.id === id) ?? f.nos.find((n) => n.id === id);
}

/** A posição de cada gatilho e nó: a gravada no layout, ou a que a profundidade no grafo sugere. */
export function posicoes(f: Fluxo): Record<string, Posicao> {
  const saida: Record<string, Posicao> = {};
  const profundidade = new Map<string, number>();
  const fila: string[] = [];
  f.gatilhos.forEach((g) => {
    profundidade.set(g.id, 0);
    fila.push(g.id);
  });
  while (fila.length > 0) {
    const atual = fila.shift()!;
    for (const l of f.ligacoes) {
      if (l.de === atual && l.para && !profundidade.has(l.para)) {
        profundidade.set(l.para, (profundidade.get(atual) ?? 0) + 1);
        fila.push(l.para);
      }
    }
  }
  const porColuna = new Map<number, number>();
  for (const x of [...f.gatilhos, ...f.nos]) {
    const gravada = f.layout?.[x.id];
    if (gravada) {
      saida[x.id] = gravada;
      continue;
    }
    // Nó que ninguém alcança fica numa coluna depois da última, para não se empilhar em cima de outro.
    const coluna = profundidade.get(x.id) ?? Math.max(0, ...profundidade.values()) + 1;
    const linha = porColuna.get(coluna) ?? 0;
    porColuna.set(coluna, linha + 1);
    saida[x.id] = { x: coluna * LARGURA_DA_COLUNA, y: linha * ALTURA_DA_LINHA };
  }
  return saida;
}

/** Tira as ligações cuja origem, porta ou destino deixaram de existir. */
function podar(f: Fluxo): Fluxo {
  const ligacoes = f.ligacoes.filter((l) => {
    const origem = achar(f, l.de);
    if (!origem || !portasDoNo(origem).includes(l.porta)) return false;
    return l.para === null || achar(f, l.para) !== undefined;
  });
  return ligacoes.length === f.ligacoes.length ? f : { ...f, ligacoes };
}

export function adicionarPasso(f: Fluxo, de: string, porta: string, tipo: TipoDeNo): { fluxo: Fluxo; id: string } {
  const id = proximoId(f, "n");
  const no = novoNo(tipo, id);
  const pos = posicoes(f);
  const origem = achar(f, de);
  const indice = origem ? Math.max(0, portasDoNo(origem).indexOf(porta)) : 0;
  const base = pos[de] ?? { x: 0, y: 0 };
  const antigo = f.ligacoes.find((l) => l.de === de && l.porta === porta)?.para ?? null;

  const ligacoes: Ligacao[] = f.ligacoes.filter((l) => !(l.de === de && l.porta === porta));
  ligacoes.push({ de, porta, para: id });
  // Inserir no meio: o passo que já estava ali passa a vir DEPOIS do novo (pela primeira porta dele).
  if (antigo) ligacoes.push({ de: id, porta: portasDoNo(no)[0]!, para: antigo });

  const fluxo: Fluxo = {
    ...f,
    nos: [...f.nos, no],
    ligacoes,
    layout: { ...pos, ...(f.layout ?? {}), [id]: { x: base.x + LARGURA_DA_COLUNA, y: base.y + indice * ALTURA_DA_LINHA } },
  };
  return { fluxo, id };
}

/** Liga a porta ao nó, substituindo o que já saía dela. Ligar em gatilho, ou em si mesmo, é recusado (devolve igual). */
export function ligar(f: Fluxo, de: string, porta: string, para: string): Fluxo {
  if (de === para || f.gatilhos.some((g) => g.id === para) || !achar(f, para)) return f;
  const origem = achar(f, de);
  if (!origem || !portasDoNo(origem).includes(porta)) return f;
  return { ...f, ligacoes: [...f.ligacoes.filter((l) => !(l.de === de && l.porta === porta)), { de, porta, para }] };
}

export function desligar(f: Fluxo, de: string, porta: string): Fluxo {
  return { ...f, ligacoes: f.ligacoes.filter((l) => !(l.de === de && l.porta === porta)) };
}

export function removerNo(f: Fluxo, id: string): Fluxo {
  const ehUnicoGatilho = f.gatilhos.length === 1 && f.gatilhos[0]!.id === id;
  if (ehUnicoGatilho) return f;
  const { [id]: _removido, ...layout } = f.layout ?? {};
  // Tirar o PRIMEIRO gatilho não pode levar o caminho junto: a ligação passa para o novo primeiro.
  const novoPrimeiro = f.gatilhos[0]?.id === id && f.gatilhos.length > 1 ? f.gatilhos[1]!.id : null;
  const ligacoesAtuais = novoPrimeiro
    ? f.ligacoes.filter((l) => !(l.de === novoPrimeiro && l.porta === "saida")).map((l) => (l.de === id ? { ...l, de: novoPrimeiro } : l))
    : f.ligacoes;
  return {
    ...f,
    gatilhos: f.gatilhos.filter((g) => g.id !== id),
    nos: f.nos.filter((n) => n.id !== id),
    ligacoes: ligacoesAtuais.filter((l) => l.de !== id && l.para !== id),
    layout: f.layout ? layout : undefined,
  };
}

export function moverNo(f: Fluxo, id: string, x: number, y: number): Fluxo {
  return { ...f, layout: { ...posicoes(f), ...(f.layout ?? {}), [id]: { x, y } } };
}

export function atualizarNo(f: Fluxo, id: string, mudar: (no: NoDoFluxo) => NoDoFluxo): Fluxo {
  return podar({ ...f, nos: f.nos.map((n) => (n.id === id ? mudar(n) : n)) });
}

export function atualizarGatilho(f: Fluxo, id: string, mudar: (g: Gatilho) => Gatilho): Fluxo {
  return { ...f, gatilhos: f.gatilhos.map((g) => (g.id === id ? mudar(g) : g)) };
}

export function adicionarGatilho(f: Fluxo): Fluxo {
  const id = proximoId(f, "g");
  return {
    ...f,
    gatilhos: [...f.gatilhos, { id, tipo: "dm", palavras: [], modo: "qualquer", resposta_publica: [] }],
  };
}

/** O que a pessoa lê em cada saída do nó. */
export function rotuloDaPorta(no: Gatilho | NoDoFluxo, porta: string): string {
  if (porta === "erro") return "Se der erro";
  if (porta === "sim") return "Sim";
  if (porta === "nao") return "Não";
  if (porta === "tempo_esgotado") return "Se não responder a tempo";
  if (ehGatilho(no)) return "Então";
  if (porta === "saida") {
    if (no.tipo === "mensagem" && no.conteudos.some((c) => c.botoes.some((b) => b.acao === "postback"))) return "Se responder com texto";
    return "Próximo passo";
  }
  if (porta.startsWith("botao:") && no.tipo === "mensagem") {
    const b = no.conteudos.flatMap((c) => c.botoes).find((x) => `botao:${x.id}` === porta);
    return b?.titulo ?? porta;
  }
  if (porta.startsWith("ramo:") && no.tipo === "randomizador") {
    const r = no.ramos.find((x) => `ramo:${x.id}` === porta);
    return r ? `${r.nome} (${r.percentual}%)` : porta;
  }
  return porta;
}

/** Avisos que aparecem NO nó, antes de publicar. Nó sem aviso não tem chave. */
export function avisosDoFluxo(f: Fluxo): Record<string, string[]> {
  const avisos: Record<string, string[]> = {};
  const poe = (id: string, texto: string) => void (avisos[id] ??= []).push(texto);
  const levaAlgum = (de: string, porta: string) => f.ligacoes.some((l) => l.de === de && l.porta === porta && l.para !== null);

  // Os gatilhos vivem num node só (o primeiro): o aviso de qualquer um aparece nele.
  const noDosGatilhos = f.gatilhos[0]?.id;
  f.gatilhos.forEach((g, i) => {
    if (g.modo !== "qualquer" && g.palavras.length === 0 && noDosGatilhos) {
      poe(noDosGatilhos, i === 0 ? "Falta a palavra que dispara o fluxo." : `Gatilho ${i + 1}: falta a palavra que dispara o fluxo.`);
    }
  });
  for (const n of f.nos) {
    if (n.tipo === "mensagem") {
      for (const b of n.conteudos.flatMap((c) => c.botoes)) {
        if (b.acao === "postback" && !levaAlgum(n.id, `botao:${b.id}`)) poe(n.id, `O botão "${b.titulo}" não leva a lugar nenhum.`);
      }
    }
    if (n.tipo === "esperar" && n.espera.tipo === "resposta" && n.espera.limite_segundos === null) {
      poe(n.id, "Sem prazo: se a pessoa não responder, o fluxo fica esperando para sempre.");
    }
    if (n.tipo === "randomizador") {
      const soma = n.ramos.reduce((s, r) => s + r.percentual, 0);
      if (soma !== 100) poe(n.id, `Os percentuais precisam somar 100 (hoje somam ${soma}).`);
    }
  }
  return avisos;
}

/** A altura aproximada do cartão no canvas: cabeçalho, resumo e uma linha por saída. Só para o alinhamento. */
export function alturaEstimada(no: Gatilho | NoDoFluxo): number {
  const portas = portasDoNo(no).length;
  let corpo = 56;
  if (!ehGatilho(no) && no.tipo === "mensagem") {
    corpo += no.conteudos.length * 52 + no.conteudos.reduce((s, c) => s + c.botoes.length * 30, 0) + 18;
  }
  if (!ehGatilho(no) && no.tipo === "responder_comentario") corpo += 36;
  return 44 + corpo + portas * 32 + 24;
}

/**
 * ALINHA o fluxo: uma coluna por profundidade (o gatilho à esquerda, cada passo à direita do que o liga) e, em
 * cada coluna, os cartões empilhados perto da média das linhas dos seus pais, sem nenhum cobrir outro. Só mexe
 * no `layout`: ligações e passos ficam exatamente como estavam. É o ícone de "organizar" do canvas.
 */
export function organizar(f: Fluxo): Fluxo {
  // Só o primeiro gatilho é node na tela: os outros vivem dentro dele.
  const todos: (Gatilho | NoDoFluxo)[] = [...f.gatilhos.slice(0, 1), ...f.nos];
  const porId = new Map(todos.map((x) => [x.id, x]));

  // Profundidade: busca em largura a partir dos gatilhos (um ciclo não a faz girar: cada nó entra uma vez).
  const profundidade = new Map<string, number>();
  const fila: string[] = f.gatilhos.slice(0, 1).map((g) => g.id);
  fila.forEach((id) => profundidade.set(id, 0));
  while (fila.length > 0) {
    const atual = fila.shift()!;
    for (const l of f.ligacoes) {
      if (l.de === atual && l.para && !profundidade.has(l.para)) {
        profundidade.set(l.para, profundidade.get(atual)! + 1);
        fila.push(l.para);
      }
    }
  }
  // Quem ninguém alcança vai para uma coluna depois da última, para ficar visível em vez de escondido.
  const ultima = Math.max(0, ...profundidade.values());
  for (const x of todos) if (!profundidade.has(x.id)) profundidade.set(x.id, ultima + 1);

  const colunas = new Map<number, string[]>();
  for (const x of todos) colunas.set(profundidade.get(x.id)!, [...(colunas.get(profundidade.get(x.id)!) ?? []), x.id]);

  const topo = new Map<string, number>();
  const layout: Record<string, Posicao> = {};
  const ESPACO = 36;
  for (const coluna of [...colunas.keys()].sort((a, b) => a - b)) {
    const ids = colunas.get(coluna)!;
    // O topo que cada um "quer": o topo médio dos pais (que já foram colocados), então uma corrente fica
    // alinhada pelo alto; sem pai, a ordem de aparição.
    const desejado = new Map<string, number>();
    ids.forEach((id, i) => {
      const pais = f.ligacoes.filter((l) => l.para === id && topo.has(l.de) && profundidade.get(l.de)! < coluna).map((l) => l.de);
      const topos = pais.map((p) => topo.get(p)!);
      desejado.set(id, topos.length > 0 ? topos.reduce((s, c) => s + c, 0) / topos.length : i * 1e-3);
    });
    const ordem = [...ids].sort((a, b) => desejado.get(a)! - desejado.get(b)!);
    let proximoLivre = -Infinity;
    for (const id of ordem) {
      const h = alturaEstimada(porId.get(id)!);
      const y = Math.max(desejado.get(id)!, proximoLivre);
      topo.set(id, y);
      proximoLivre = y + h + ESPACO;
    }
  }
  // Normaliza: o cartão mais alto da tela fica em y = 0, e cada coluna tem x fixo.
  const menor = Math.min(...topo.values());
  for (const x of todos) layout[x.id] = { x: profundidade.get(x.id)! * LARGURA_DA_COLUNA, y: Math.round(topo.get(x.id)! - menor) };
  return { ...f, layout };
}
