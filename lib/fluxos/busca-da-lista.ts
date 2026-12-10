/**
 * A BUSCA e os FILTROS da lista de Fluxos. É PURO: a API resume cada fluxo em poucos campos (`indiceDoFluxo`, lido
 * do RASCUNHO — o que a pessoa vê e edita) e a tela filtra aqui, sem pedir nada ao servidor a cada letra digitada.
 *
 * A busca de texto ignora maiúscula e acento e procura em: nome do fluxo, nome do gatilho ("Comentário"), nome do
 * passo ("Enviar mensagem"), rede ("Instagram") e @ da conta. Cada palavra digitada precisa aparecer em ALGUM
 * desses campos (E entre palavras): "natal comentário" acha o fluxo "Natal" com gatilho de comentário.
 *
 * O ESTADO é o mesmo do selo do card: no ar / desligado (publicado e desligado) / rascunho (nunca publicado), mais
 * "com alterações não publicadas" — que atravessa os três primeiros e por isso é um estado à parte.
 */
import { canaisDoFluxo, ROTULO_DO_CANAL, type Canal, type ContaComCanal } from "./canais";

export interface IndiceDoFluxo {
  gatilhos: { tipo: string; conta: string | null }[];
  /** Os tipos de passo que o fluxo usa, sem repetição (`mensagem`, `esperar`, `agente_ia`…). */
  passos: string[];
}

/** Lê o rascunho SEM exigir que ele esteja completo: um rascunho pela metade também tem que poder ser achado. */
export function indiceDoFluxo(rascunho: unknown): IndiceDoFluxo {
  const r = rascunho && typeof rascunho === "object" ? (rascunho as { gatilhos?: unknown; nos?: unknown }) : {};
  const gatilhos: IndiceDoFluxo["gatilhos"] = [];
  if (Array.isArray(r.gatilhos)) {
    for (const g of r.gatilhos) {
      if (g && typeof g === "object" && typeof (g as { tipo?: unknown }).tipo === "string") {
        const conta = (g as { conta?: unknown }).conta;
        gatilhos.push({ tipo: (g as { tipo: string }).tipo, conta: typeof conta === "string" && conta ? conta : null });
      }
    }
  }
  const passos = new Set<string>();
  if (Array.isArray(r.nos)) {
    for (const n of r.nos) if (n && typeof n === "object" && typeof (n as { tipo?: unknown }).tipo === "string") passos.add((n as { tipo: string }).tipo);
  }
  return { gatilhos, passos: [...passos] };
}

export type EstadoDoFiltro = "todos" | "no_ar" | "desligado" | "rascunho" | "nao_publicado";

export interface FiltrosDaLista {
  texto: string;
  estado: EstadoDoFiltro;
  /** Tipo de gatilho (`comentario`, `dm`…) ou `"todos"`. */
  gatilho: string;
  /** Tipo de passo (`mensagem`, `agente_ia`…) ou `"todos"`. */
  passo: string;
  /** A rede em que o fluxo vale, ou `"todos"`. */
  canal: Canal | "todos";
}

export const SEM_FILTROS: FiltrosDaLista = { texto: "", estado: "todos", gatilho: "todos", passo: "todos", canal: "todos" };

export const haFiltroAtivo = (f: FiltrosDaLista): boolean => f.texto.trim() !== "" || f.estado !== "todos" || f.gatilho !== "todos" || f.passo !== "todos" || f.canal !== "todos";

/** Minúscula e sem acento: "Comentário" casa com "comentario". */
export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();
}

export interface FluxoBuscavel extends IndiceDoFluxo {
  nome: string;
  ativo: boolean;
  publicado: boolean;
  alteracoes_nao_publicadas: boolean;
}

export interface ContaDaBusca extends ContaComCanal {
  username: string;
}

export interface Rotulos {
  gatilho(tipo: string): string;
  passo(tipo: string): string;
}

export function estadoDoFluxo(f: Pick<FluxoBuscavel, "ativo" | "publicado">): Exclude<EstadoDoFiltro, "todos" | "nao_publicado"> {
  return f.ativo ? "no_ar" : f.publicado ? "desligado" : "rascunho";
}

export function fluxoCasa(f: FluxoBuscavel, filtros: FiltrosDaLista, contas: readonly ContaDaBusca[], rotulos: Rotulos): boolean {
  if (filtros.estado === "nao_publicado" ? !f.alteracoes_nao_publicadas : filtros.estado !== "todos" && estadoDoFluxo(f) !== filtros.estado) return false;
  if (filtros.gatilho !== "todos" && !f.gatilhos.some((g) => g.tipo === filtros.gatilho)) return false;
  if (filtros.passo !== "todos" && !f.passos.includes(filtros.passo)) return false;
  // `canaisDoFluxo` espera gatilhos tipados; o índice só tem o que o rascunho tem, e a função só lê `tipo` e `conta`.
  const canais = canaisDoFluxo({ gatilhos: f.gatilhos as never }, contas);
  if (filtros.canal !== "todos" && !canais.includes(filtros.canal)) return false;

  const palavras = normalizar(filtros.texto).split(/\s+/).filter(Boolean);
  if (palavras.length === 0) return true;
  const usernames = f.gatilhos.map((g) => contas.find((c) => c.ig_id === g.conta)?.username ?? "");
  const palheiro = normalizar(
    [f.nome, ...f.gatilhos.map((g) => rotulos.gatilho(g.tipo)), ...f.passos.map((p) => rotulos.passo(p)), ...canais.map((c) => ROTULO_DO_CANAL[c]), ...usernames].join(" | "),
  );
  return palavras.every((p) => palheiro.includes(p));
}

export function filtrarFluxos<T extends FluxoBuscavel>(fluxos: readonly T[], filtros: FiltrosDaLista, contas: readonly ContaDaBusca[], rotulos: Rotulos): T[] {
  return fluxos.filter((f) => fluxoCasa(f, filtros, contas, rotulos));
}
