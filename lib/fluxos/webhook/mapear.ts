/**
 * O mapeamento do gatilho Webhook: de um JSON qualquer para os destinos que o fluxo entende (telefone, nome,
 * e-mail, campos do contato, etiquetas). Função pura — não toca em rede nem em banco —, então o mesmo código roda
 * na entrega real, no "Ouvir agora" e no Testar.
 *
 * Tolerante de propósito: cada destino tem VÁRIOS caminhos possíveis e vale o primeiro que traz um valor, porque
 * quem chama o webhook (Hotmart, formulário, n8n) manda o mesmo conteúdo em formatos diferentes. Chave com
 * maiúscula diferente também casa. Nunca lança: o que não deu certo vira `faltando` ou `recusados`.
 */

export type Transformacao = "texto" | "minusculas" | "so_digitos" | "lista";

export interface RegraDeMapeamento {
  /** `telefone`, `nome`, `email`, `usuario`, `etiquetas` ou `campo:<chave>`. */
  destino: string;
  /** Do mais desejado ao menos: `cliente.fones[0].numero`, `$.email`. */
  caminhos: string[];
  transformar?: Transformacao;
  /** Regex (texto) que o valor, já transformado, precisa casar. */
  padrao?: string;
}

export interface Resolvido {
  destino: string;
  caminho: string;
  bruto: string;
}

export interface Recusado extends Resolvido {
  motivo: "fora_do_padrao" | "padrao_invalido";
}

export interface ResultadoDoMapeamento {
  valores: Record<string, string | string[]>;
  resolvidos: Resolvido[];
  recusados: Recusado[];
  faltando: string[];
}

const PROIBIDAS = new Set(["__proto__", "prototype", "constructor"]);

function partes(caminho: string): (string | number)[] {
  const limpo = caminho.trim().replace(/^\$\.?/, "");
  const saida: (string | number)[] = [];
  for (const trecho of limpo.split(".")) {
    if (!trecho) continue;
    const m = trecho.match(/^([^[\]]*)((?:\[\d+\])*)$/);
    if (!m) {
      saida.push(trecho);
      continue;
    }
    if (m[1]) saida.push(m[1]);
    for (const i of m[2]!.matchAll(/\[(\d+)\]/g)) saida.push(Number(i[1]));
  }
  return saida;
}

/** Lê `a.b[0].c` num JSON. Devolve `undefined` quando não há o que ler; nunca lança. */
export function lerCaminho(corpo: unknown, caminho: string): unknown {
  let atual: unknown = corpo;
  for (const p of partes(caminho)) {
    if (atual === null || typeof atual !== "object") return undefined;
    if (typeof p === "number") {
      if (!Array.isArray(atual)) return undefined;
      atual = atual[p];
      continue;
    }
    if (PROIBIDAS.has(p) || Array.isArray(atual)) return undefined;
    const o = atual as Record<string, unknown>;
    if (Object.prototype.hasOwnProperty.call(o, p)) atual = o[p];
    else {
      const achada = Object.keys(o).find((k) => k.toLowerCase() === p.toLowerCase());
      if (achada === undefined) return undefined;
      atual = o[achada];
    }
  }
  return atual;
}

function comoTexto(v: unknown): string | null {
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}

function comoLista(v: unknown): string[] | null {
  const itens = Array.isArray(v) ? v.map(comoTexto) : typeof v === "string" ? v.split(",").map((s) => s.trim()) : [];
  const limpos = itens.filter((s): s is string => !!s);
  return limpos.length ? limpos : null;
}

function transformar(texto: string, t: Transformacao | undefined): string {
  if (t === "minusculas") return texto.toLowerCase();
  if (t === "so_digitos") return texto.replace(/\D+/g, "");
  return texto;
}

export function mapearCorpo(corpo: unknown, regras: readonly RegraDeMapeamento[]): ResultadoDoMapeamento {
  const r: ResultadoDoMapeamento = { valores: {}, resolvidos: [], recusados: [], faltando: [] };
  for (const regra of regras) {
    let achou = false;
    for (const caminho of regra.caminhos) {
      const cru = lerCaminho(corpo, caminho);
      if (regra.transformar === "lista") {
        const lista = comoLista(cru);
        if (!lista) continue;
        r.valores[regra.destino] = lista;
        r.resolvidos.push({ destino: regra.destino, caminho, bruto: lista.join(", ") });
        achou = true;
        break;
      }
      const bruto = comoTexto(cru);
      if (bruto === null) continue;
      const valor = transformar(bruto, regra.transformar);
      if (!valor) continue;
      if (regra.padrao) {
        let casa: boolean;
        try {
          casa = new RegExp(regra.padrao).test(valor);
        } catch {
          r.recusados.push({ destino: regra.destino, caminho, bruto, motivo: "padrao_invalido" });
          achou = true;
          break;
        }
        if (!casa) {
          r.recusados.push({ destino: regra.destino, caminho, bruto, motivo: "fora_do_padrao" });
          achou = true;
          break;
        }
      }
      r.valores[regra.destino] = valor;
      r.resolvidos.push({ destino: regra.destino, caminho, bruto });
      achou = true;
      break;
    }
    if (!achou) r.faltando.push(regra.destino);
  }
  return r;
}
