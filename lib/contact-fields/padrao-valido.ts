/**
 * A porta das rotas de `contact-fields` para o `padrao` (regex) de um campo.
 *
 * A regra "esta regex compila" NÃO é reescrita aqui: é a de
 * `validaPadraoDoCampo` (lib/leads/padrao-do-campo.ts), que a ficha, a API de
 * contatos e a gravação pela IA já usam — sem valor para conferir, ela só
 * decide se o padrão em si é utilizável. `customFieldSchema` fica sem
 * refinamento de propósito (um padrão quebrado já gravado não pode apagar o
 * campo da tela), então a recusa vive nos handlers de escrita: um `padrao`
 * inválido gravado FECHA toda escrita naquele campo (`padrao_invalido`).
 *
 * `padrao` em branco não passa por aqui: significa "sem padrão" e é removido
 * antes (nunca persistido vazio — vazio também fecharia o campo).
 */
import { validaPadraoDoCampo } from "@/lib/leads/padrao-do-campo";

export const MENSAGEM_DE_PADRAO_QUEBRADO = "O padrão não é uma expressão regular válida.";

export function ehEmBranco(valor: unknown): boolean {
  return valor === null || (typeof valor === "string" && valor.trim() === "");
}

/** `null` quando serve (ou quando não há padrão); senão o detalhe 422 do caminho `padrao`. */
export function recusaDoPadrao(padrao: unknown): { path: string; message: string } | null {
  if (padrao === undefined || ehEmBranco(padrao)) return null;
  const v = validaPadraoDoCampo({ key: "padrao", padrao: padrao as string }, undefined);
  return v.ok ? null : { path: "padrao", message: MENSAGEM_DE_PADRAO_QUEBRADO };
}

export const MENSAGEM_DE_TIPO_ARQUIVO = "O anexo é do negócio: a ficha do contato não guarda arquivo.";

/**
 * `file` é o anexo do NEGÓCIO (`crm_lead_attachments.lead_id`); a ficha do contato não tem
 * onde pendurá-lo, e o `CustomFieldsEditor` já diz isso. Criar o campo aqui deixaria uma
 * definição que nenhuma tela consegue preencher. `null` quando o tipo serve.
 */
export function recusaDoTipo(tipo: unknown): { path: string; message: string } | null {
  return tipo === "file" ? { path: "type", message: MENSAGEM_DE_TIPO_ARQUIVO } : null;
}

const REMOVIVEIS = ["padrao", "mensagem_padrao", "options"] as const;

/**
 * O corpo de escrita antes do Zod: `null` (e, em `padrao`/`mensagem_padrao`,
 * texto em branco) quer dizer "remover a chave". Sai do corpo — o schema não
 * aceita `null` — e volta em `remover` para o store apagar da definição.
 */
export function separarRemocoes(corpo: unknown): {
  corpo: unknown;
  remover: Array<(typeof REMOVIVEIS)[number]>;
} {
  if (typeof corpo !== "object" || corpo === null || Array.isArray(corpo)) return { corpo, remover: [] };
  const limpo: Record<string, unknown> = { ...(corpo as Record<string, unknown>) };
  const remover: Array<(typeof REMOVIVEIS)[number]> = [];
  for (const k of REMOVIVEIS) {
    if (!(k in limpo)) continue;
    const v = limpo[k];
    if (v === null || (k !== "options" && ehEmBranco(v))) {
      delete limpo[k];
      remover.push(k);
    }
  }
  return { corpo: limpo, remover };
}
