/**
 * O que é puro no recebimento de um webhook de fluxo: ler o corpo, conferir a credencial, gerar token e segredo e as
 * regras padrão do mapeamento. Sem banco e sem rede, para o mesmo código servir à entrega real, ao "Ouvir agora" e ao teste.
 */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { REGRAS_PADRAO } from "./regras-padrao";

export { REGRAS_PADRAO };

/** O maior corpo aceito. Acima disso a entrega é recusada sem ser lida: webhook de formulário é pequeno. */
export const TAMANHO_MAXIMO_DO_CORPO = 256 * 1024;
/** Quanto tempo o "Ouvir agora" fica ligado depois de clicado. */
export const MINUTOS_OUVINDO = 10;
/** Chamadas por minuto, por fluxo. */
export const LIMITE_POR_MINUTO = 60;
/** Quanto tempo as entregas ficam guardadas. */
export const DIAS_DE_RETENCAO = 30;
/** Mesmo corpo dentro desta janela conta como reenvio. */
export const MINUTOS_DE_DUPLICATA = 10;

export const HEADER_DE_ASSINATURA = "x-deskcomm-signature";

export function gerarCredenciais(): { token: string; segredo: string } {
  return { token: randomBytes(24).toString("base64url"), segredo: `whsec_${randomBytes(32).toString("base64url")}` };
}

export function hashDoCorpo(bruto: string): string {
  return createHash("sha256").update(bruto).digest("hex");
}

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a, "utf8");
  const y = Buffer.from(b, "utf8");
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * A chamada prova que conhece o segredo de UM de dois jeitos: assinatura HMAC-SHA256 (hex) do corpo bruto em
 * `X-Deskcomm-Signature`, ou o próprio segredo em `Authorization: Bearer …` (o que Hotmart, formulário e n8n sabem
 * fazer sem código). Comparação em tempo constante; sem segredo conhecido, recusa (falha fechada).
 */
export function credencialValida(bruto: string, cabecalhos: { assinatura: string | null; autorizacao: string | null }, segredo: string | null): boolean {
  if (!segredo) return false;
  if (cabecalhos.assinatura) {
    const esperado = createHmac("sha256", segredo).update(bruto).digest("hex");
    if (iguais(esperado, cabecalhos.assinatura.trim().replace(/^sha256=/i, ""))) return true;
  }
  const bearer = /^Bearer\s+(.+)$/i.exec(cabecalhos.autorizacao ?? "")?.[1]?.trim();
  return bearer ? iguais(bearer, segredo) : false;
}

export type CorpoLido = { ok: true; corpo: unknown } | { ok: false; motivo: "corpo_vazio" | "json_invalido" };

/** JSON, ou formulário (`a=1&b=2`) que vira objeto. O que não é nenhum dos dois é recusado, nunca adivinhado. */
export function lerCorpo(bruto: string, tipoDeConteudo: string | null): CorpoLido {
  if (bruto.trim() === "") return { ok: false, motivo: "corpo_vazio" };
  if ((tipoDeConteudo ?? "").toLowerCase().includes("application/x-www-form-urlencoded")) {
    const obj: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(bruto)) obj[k] = v;
    return { ok: true, corpo: obj };
  }
  try {
    return { ok: true, corpo: JSON.parse(bruto) as unknown };
  } catch {
    return { ok: false, motivo: "json_invalido" };
  }
}
