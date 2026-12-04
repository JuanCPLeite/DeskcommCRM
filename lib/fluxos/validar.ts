/**
 * O que depende do GRAFO INTEIRO e por isso só é cobrado na publicação (o rascunho pode estar pela metade).
 * Devolve frases para a tela mostrar; lista vazia = pode publicar.
 */
import { destinoDoGatilho, mensagemTemEscolhas, MIDIA_PROXIMA, portasDoNo, type Fluxo, type Gatilho, type NoDoFluxo } from "./schema";

export function validarGrafo(f: Fluxo): string[] {
  const problemas: string[] = [];
  const donos = new Map<string, Gatilho | NoDoFluxo>();
  const repetidos = new Set<string>();
  for (const x of [...f.gatilhos, ...f.nos]) {
    if (donos.has(x.id)) repetidos.add(x.id);
    donos.set(x.id, x);
  }
  for (const id of repetidos) problemas.push(`o id "${id}" está repetido (gatilhos e nós dividem o mesmo espaço de ids)`);

  for (const g of f.gatilhos) {
    if (g.midia === MIDIA_PROXIMA && !g.proxima_a_partir_de) problemas.push(`o gatilho "${g.id}" espera a próxima publicação, mas não tem a data a partir da qual ela vale`);
  }

  for (const n of f.nos) {
    if (n.tipo === "mensagem" && n.repetir && !mensagemTemEscolhas(n)) {
      problemas.push(`a mensagem "${n.id}" repete, mas não tem botão de resposta nem resposta rápida: sem escolhas não há o que repetir`);
    }
  }

  const vistas = new Set<string>();
  for (const l of f.ligacoes) {
    const origem = donos.get(l.de);
    if (!origem) {
      problemas.push(`ligação sai de "${l.de}", que não existe`);
      continue;
    }
    if (!portasDoNo(origem).includes(l.porta)) problemas.push(`o nó "${l.de}" não tem a porta ${l.porta}`);
    if (l.para !== null && !donos.has(l.para)) problemas.push(`ligação de "${l.de}" vai para "${l.para}", que não existe`);
    if (l.para !== null && f.gatilhos.some((g) => g.id === l.para)) problemas.push(`"${l.para}" é um gatilho: nada pode ligar nele`);
    const chave = `${l.de}#${l.porta}`;
    if (vistas.has(chave)) problemas.push(`mais de uma ligação sai da porta ${l.porta} de "${l.de}"`);
    vistas.add(chave);
  }

  // Os gatilhos vivem no mesmo node e seguem o mesmo caminho: só falta passo quando NENHUM leva a lugar nenhum.
  if (f.gatilhos.every((g) => !destinoDoGatilho(f, g.id))) problemas.push(`os gatilhos estão sem passo ligado`);

  // Alcançáveis a partir dos destinos dos gatilhos: nó que ninguém alcança é lixo no canvas, e quase sempre esquecimento.
  const alcancados = new Set<string>();
  const pilha: string[] = [];
  for (const g of f.gatilhos) {
    alcancados.add(g.id);
    const d = destinoDoGatilho(f, g.id);
    if (d) pilha.push(d);
  }
  while (pilha.length > 0) {
    const atual = pilha.pop()!;
    if (alcancados.has(atual)) continue;
    alcancados.add(atual);
    for (const l of f.ligacoes) if (l.de === atual && l.para && !alcancados.has(l.para)) pilha.push(l.para);
  }
  for (const n of f.nos) {
    if (!alcancados.has(n.id)) problemas.push(`o nó "${n.id}" não é alcançado por nenhum gatilho`);
  }
  return problemas;
}
