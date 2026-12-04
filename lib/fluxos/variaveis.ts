/**
 * As VARIÁVEIS do fluxo ({{nome}}, {{usuario}}, {{palavra}}, {{origem}}) e as CONDIÇÕES sobre os fatos do
 * contato. Puro: não toca em banco nem em rede.
 */
import { normalizar } from "./casar";
import { normalizarOrigem, type Condicao, type Origem } from "./schema";

export interface ContextoDoFluxo {
  origem: Origem;
  palavra: string | null;
  primeiraVez: boolean;
  etiquetas: ReadonlySet<string>;
  nome: string | null;
  usuario: string | null;
  /** Hora local do atendimento (0 a 23). */
  hora: number;
  /** O que a pessoa escreveu (só no começo da execução; não é guardado). */
  texto?: string;
  /** O que os passos anteriores guardaram: a resposta de cada bloco HTTP, pelo id dele (`{{n3.campo}}`). */
  vars?: Record<string, unknown>;
  /** Os campos do contato (`contacts.custom_fields`), lidos AO VIVO a cada início e retomada: nunca guardados na execução. */
  campos?: Record<string, unknown>;
  /** Quantas vezes a mensagem de cada nó já foi repetida (id do nó → vezes). Só contagem: não identifica ninguém. */
  repeticoes?: Record<string, number>;
  /** A resposta privada do comentário de origem já saiu (a Meta aceita uma por comentário): o envio automático passa a DM. */
  respostaPrivadaUsada?: boolean;
}

/** `dados.cliente.nome` ou `itens.0.id` dentro do que o bloco guardou; o que não existe vira `undefined`. */
export function lerCaminho(raiz: unknown, caminho: string): unknown {
  let atual: unknown = raiz;
  for (const parte of caminho.split(".")) {
    if (atual === null || typeof atual !== "object") return undefined;
    atual = (atual as Record<string, unknown>)[parte];
  }
  return atual;
}

function comoTexto(v: unknown): string {
  if (v === undefined || v === null) return "";
  return typeof v === "object" ? JSON.stringify(v) : String(v);
}

/**
 * As variáveis num CORPO JSON: cada valor entra ESCAPADO (aspas, quebras de linha), para um nome com aspas não
 * quebrar o JSON nem injetar campo. Não mexe nos espaços do corpo.
 */
export function preencherCorpo(texto: string, ctx: ContextoDoFluxo): string {
  return texto.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, chave: string) => JSON.stringify(valorDaVariavel(chave, ctx)).slice(1, -1));
}

/** `{{nome}}`, `{{usuario}}`, `{{palavra}}`, `{{origem}}`: o que não existe vira vazio, nunca o texto `undefined`. */
const FUSO_BRASILIA_MS = -3 * 3600_000;
function emBrasilia(agora: Date): Date {
  return new Date(agora.getTime() + FUSO_BRASILIA_MS);
}
const DIAS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** As variáveis que se pode usar em qualquer texto do fluxo. A tela mostra esta lista; o motor resolve cada uma. */
export const VARIAVEIS_DISPONIVEIS: { chave: string; descricao: string }[] = [
  { chave: "nome", descricao: "Primeiro nome da pessoa" },
  { chave: "nome_completo", descricao: "Nome completo" },
  { chave: "sobrenome", descricao: "O resto do nome, depois do primeiro" },
  { chave: "usuario", descricao: "O @ da pessoa" },
  { chave: "texto", descricao: "O que a pessoa escreveu para começar" },
  { chave: "palavra", descricao: "A palavra do gatilho que casou" },
  { chave: "origem", descricao: "De onde veio (comentário, DM, Story…)" },
  { chave: "data", descricao: "A data de hoje (dd/mm/aaaa)" },
  { chave: "hora_atual", descricao: "A hora agora (HH:MM)" },
  { chave: "dia_da_semana", descricao: "O dia da semana de hoje" },
  { chave: "campo.chave", descricao: "O valor de um campo do contato" },
  { chave: "var.nome", descricao: "Uma variável que você definiu num passo de Ações" },
  { chave: "n3.campo", descricao: "Um dado da resposta de um passo Chamar uma URL (pelo id do passo)" },
];

function valorDaVariavel(chave: string, ctx: ContextoDoFluxo): string {
  const partes = (ctx.nome ?? "").trim().split(/\s+/).filter(Boolean);
  const agoraBr = emBrasilia(new Date());
  const valores: Record<string, string> = {
    nome: partes[0] ?? "",
    nome_completo: partes.join(" "),
    sobrenome: partes.slice(1).join(" "),
    texto: ctx.texto ?? "",
    data: `${String(agoraBr.getUTCDate()).padStart(2, "0")}/${String(agoraBr.getUTCMonth() + 1).padStart(2, "0")}/${agoraBr.getUTCFullYear()}`,
    hora_atual: `${String(agoraBr.getUTCHours()).padStart(2, "0")}:${String(agoraBr.getUTCMinutes()).padStart(2, "0")}`,
    dia_da_semana: DIAS[agoraBr.getUTCDay()] ?? "",
    usuario: ctx.usuario ? `@${ctx.usuario.replace(/^@/, "")}` : "",
    palavra: ctx.palavra ?? "",
    origem: ctx.origem,
  };
  if (chave in valores) return valores[chave]!;
  if (chave.startsWith("campo.")) {
    // O campo do contato: só a chave plana (`campo.a.b` não lê nada), e o que não existe vira vazio.
    const k = chave.slice("campo.".length);
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(k) || !ctx.campos || !Object.prototype.hasOwnProperty.call(ctx.campos, k)) return "";
    return comoTexto(ctx.campos[k]);
  }
  return chave.includes(".") ? comoTexto(lerCaminho(ctx.vars, chave)) : "";
}

export function preencher(texto: string, ctx: ContextoDoFluxo): string {
  return texto
    .replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, chave: string) => valorDaVariavel(chave, ctx))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/ {2,}/g, " ")
    .trim();
}

const PADRAO_DE_VARIAVEL = /\{\{\s*([\w.]+)\s*\}\}/g;

/** Quantos segmentos do CAMINHO são `.` ou `..` (inclusive `%2e`) — o que o `new URL` resolve em vez de manter. */
function segmentosDePonto(url: string): number {
  const caminho = (url.replace(/^https:\/\/[^/?#]*/i, "").split(/[?#]/)[0] ?? "").split("/");
  return caminho.filter((parte) => /^(\.|%2e){1,2}$/i.test(parte)).length;
}

/**
 * A URL de um botão que pode levar variável, REVALIDADA depois de preenchida. Regras (a variável é dado de terceiros: o
 * nome que a pessoa escreveu num campo, a resposta de uma URL):
 * - modelo com prefixo literal `https://host...`: variável na AUTORIDADE (antes do primeiro `/`, `?` ou `#`) é recusada
 *   (decidiria o destino), todo valor depois dela entra CODIFICADO (um `/`, `#`, `?` ou `@` do valor não escapa do
 *   lugar onde foi posto) e o host final tem de ser o do prefixo;
 * - modelo que COMEÇA em variável (`{{campo.link}}?utm=...`): a primeira variável pode trazer a URL inteira, e o resto do
 *   modelo segue codificado;
 * - nos dois: resultado `https:` bem formado e sem usuário/senha na URL; valor SUBSTITUÍDO nunca vira `.`/`..` de caminho,
 *   e a variável que entra crua (a inicial) não pode ter espaço, quebra de linha nem caractere de controle. Espaço no texto
 *   LITERAL do modelo é do autor do fluxo: o `new URL` o normaliza e o botão sai.
 * Devolve a URL NORMALIZADA (`href`), ou `null` quando não dá para enviar com segurança: quem chama omite o botão. Nunca lança.
 */
export function urlDoBotao(modelo: string, ctx: ContextoDoFluxo): string | null {
  try {
    const codificar = (texto: string) => texto.replace(PADRAO_DE_VARIAVEL, (_, chave: string) => encodeURIComponent(valorDaVariavel(chave, ctx)));
    let resultado: string;
    let hostEsperado: string | null = null;
    let baseDePontos = 0;
    const literal = /^https:\/\/([^/?#]*)/i.exec(modelo);
    if (literal) {
      // DUAS guardas redundantes de propósito (defesa em profundidade): esta (variável na autoridade) e a igualdade de
      // host mais abaixo. Medido tirando UMA de cada vez, contra variável no host, depois do host, na porta e valor
      // `evil.com/x#`: cada uma sozinha recusa todos os casos (a outra nunca é a única a segurar), e sem as duas o
      // `https://{{campo.h}}/x` com h=evil.com sai. Por isso não há teste que isole uma delas: seria sabotar o código.
      if (literal[1]!.includes("{{")) return null;
      hostEsperado = new URL(`https://${literal[1]}`).hostname;
      resultado = codificar(modelo);
    } else {
      const inicial = /^\{\{\s*([\w.]+)\s*\}\}/.exec(modelo);
      if (!inicial) return null;
      const bruto = valorDaVariavel(inicial[1]!, ctx);
      // Esta variável entra CRUA (é a URL inteira): espaço, quebra de linha ou caractere de controle nela é lixo de
      // terceiros, não uma URL. Já o texto LITERAL do modelo pode ter espaço — o `new URL` o normaliza, como sempre.
      if (/[\s\u0000-\u001f\u007f]/.test(bruto)) return null;
      const resto = modelo.slice(inicial[0].length);
      baseDePontos = segmentosDePonto(bruto) + segmentosDePonto(resto);
      resultado = bruto + codificar(resto);
    }
    // Um `.` ou `..` que veio de VARIÁVEL, como segmento inteiro do caminho, sairia do lugar onde foi posto
    // (`/p/{{campo.x}}/y` com x=`..` vira `/y`): só valem os segmentos de ponto que o próprio modelo escreveu.
    if (segmentosDePonto(resultado) > (literal ? segmentosDePonto(modelo) : baseDePontos)) return null;
    const u = new URL(resultado);
    if (u.protocol !== "https:" || !u.hostname || u.username !== "" || u.password !== "") return null;
    if (hostEsperado !== null && u.hostname !== hostEsperado) return null;
    return u.href;
  } catch {
    return null;
  }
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
    c.campo === "origem" ? normalizarOrigem(ctx.origem) : c.campo === "palavra" ? ctx.palavra ?? "" : c.campo === "primeira_vez" ? ctx.primeiraVez : "";
  if (typeof atual === "boolean") {
    if (c.op === "igual") return atual === c.valor;
    if (c.op === "diferente") return atual !== c.valor;
    return false;
  }
  const a = normalizar(atual);
  const v = normalizar(c.campo === "origem" ? normalizarOrigem(String(c.valor)) : String(c.valor));
  if (c.op === "igual") return a === v;
  if (c.op === "diferente") return a !== v;
  if (c.op === "contem") return a.includes(v);
  return false;
}
