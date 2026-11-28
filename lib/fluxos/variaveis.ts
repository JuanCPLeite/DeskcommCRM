/**
 * As VARIÁVEIS do fluxo ({{nome}}, {{usuario}}, {{palavra}}, {{origem}}) e as CONDIÇÕES sobre os fatos do
 * contato. Puro: não toca em banco nem em rede.
 */
import { normalizar } from "./casar";
import type { Condicao, Origem } from "./schema";

export interface ContextoDoFluxo {
  origem: Origem;
  palavra: string | null;
  primeiraVez: boolean;
  etiquetas: ReadonlySet<string>;
  nome: string | null;
  usuario: string | null;
  /** Hora local do atendimento (0 a 23). */
  hora: number;
}

/** `{{nome}}`, `{{usuario}}`, `{{palavra}}`, `{{origem}}`: o que não existe vira vazio, nunca o texto `undefined`. */
export function preencher(texto: string, ctx: ContextoDoFluxo): string {
  const valores: Record<string, string> = {
    nome: (ctx.nome ?? "").trim().split(" ")[0] ?? "",
    usuario: ctx.usuario ? `@${ctx.usuario.replace(/^@/, "")}` : "",
    palavra: ctx.palavra ?? "",
    origem: ctx.origem,
  };
  return texto
    .replace(/\{\{\s*(\w+)\s*\}\}/g, (_, chave: string) => valores[chave] ?? "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/ {2,}/g, " ")
    .trim();
}

export function condicaoVale(c: Condicao, ctx: ContextoDoFluxo): boolean {
  if (c.campo === "tem_etiqueta") {
    if (typeof c.valor !== "string") return false;
    const tem = ctx.etiquetas.has(c.valor);
    return c.op === "diferente" ? !tem : tem;
  }
  if (c.campo === "hora") {
    if (c.op !== "entre" || !Array.isArray(c.valor) || c.valor.length !== 2) return false;
    const a = Number(c.valor[0]);
    const b = Number(c.valor[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return false;
    // Janela que vira a noite (22 a 6) é legítima.
    return a <= b ? ctx.hora >= a && ctx.hora < b : ctx.hora >= a || ctx.hora < b;
  }
  const atual: string | boolean =
    c.campo === "origem" ? ctx.origem : c.campo === "palavra" ? ctx.palavra ?? "" : c.campo === "primeira_vez" ? ctx.primeiraVez : "";
  if (typeof atual === "boolean") {
    if (c.op === "igual") return atual === c.valor;
    if (c.op === "diferente") return atual !== c.valor;
    return false;
  }
  const a = normalizar(atual);
  const v = normalizar(String(c.valor));
  if (c.op === "igual") return a === v;
  if (c.op === "diferente") return a !== v;
  if (c.op === "contem") return a.includes(v);
  return false;
}
