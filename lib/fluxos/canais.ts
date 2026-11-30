/**
 * OS CANAIS DO FLUXO: em qual rede cada gatilho existe e em qual cada passo funciona. Puro.
 *
 * Um fluxo tem canal por causa do GATILHO: ele vale na conta escolhida (ou em todas as contas conectadas) e cada
 * conta é de um canal. Daí sai o que o resto do fluxo pode fazer: "responder o comentário em público" só existe
 * onde há comentário; "resposta ao Story" só no Instagram. Em vez de deixar a pessoa descobrir na hora de
 * executar (o passo falha e o fluxo segue pela saída de erro), o canvas AVISA no passo e a escolha do próximo
 * passo mostra o que não serve ao canal.
 *
 * Os nomes de canal aqui são o vocabulário do PRODUTO (Instagram, Facebook, WhatsApp), nunca o do transporte: quem
 * liga a conta ao transporte é `lib/channels/`. Canal que o produto ainda não conecta (hoje, Facebook e WhatsApp
 * nos Fluxos) já tem lugar na matriz, e entra no ar quando a conexão existir.
 */
import type { Fluxo, Gatilho, NoDoFluxo, TipoDeGatilho, TipoDeNo } from "./schema";

export type Canal = "instagram" | "facebook" | "whatsapp";
export const CANAIS: readonly Canal[] = ["instagram", "facebook", "whatsapp"];

export const ROTULO_DO_CANAL: Record<Canal, string> = { instagram: "Instagram", facebook: "Facebook", whatsapp: "WhatsApp" };

/** Em quais canais cada tipo de gatilho existe. */
export const CANAIS_DO_GATILHO: Record<TipoDeGatilho, readonly Canal[]> = {
  comentario: ["instagram", "facebook"],
  live: ["instagram", "facebook"],
  resposta_story: ["instagram"],
  dm: ["instagram", "facebook", "whatsapp"],
  // Sem conversa de origem: o fluxo fala com o contato pelo WhatsApp (o único canal que não depende de a pessoa ter escrito antes).
  webhook: ["whatsapp"],
  manual: ["whatsapp"],
  etiqueta_adicionada: ["whatsapp"],
  contato_criado: ["whatsapp"],
  campo_alterado: ["whatsapp"],
};

/**
 * Gatilhos LIVRES: não nascem de uma pessoa falando numa conta (comentário, DM, Story), então não têm "em qual conta".
 * Valem para qualquer contato da organização; o fluxo fala pelo WhatsApp pronto para envio. Quem escolhe o número é o
 * sistema, e uma conta que sobrou num gatilho assim é ignorada.
 */
export const GATILHOS_LIVRES: readonly TipoDeGatilho[] = ["etiqueta_adicionada", "contato_criado", "campo_alterado"];
export const gatilhoELivre = (g: { tipo: TipoDeGatilho }): boolean => GATILHOS_LIVRES.includes(g.tipo);

/** Em quais canais cada tipo de passo funciona. O que não está aqui funciona em todos. */
const CANAIS_DO_PASSO: Partial<Record<TipoDeNo, readonly Canal[]>> = {
  responder_comentario: ["instagram", "facebook"],
};

/** A resposta privada ao comentário (a única DM possível sem a pessoa ter escrito) só existe onde há comentário. */
const CANAIS_DA_RESPOSTA_PRIVADA: readonly Canal[] = ["instagram", "facebook"];

/** Os canais em que um TIPO de passo funciona (a escolha do próximo passo usa isto antes de o passo existir). */
export function canaisDoTipo(tipo: TipoDeNo): readonly Canal[] {
  return CANAIS_DO_PASSO[tipo] ?? CANAIS;
}

export function canaisDoPasso(no: NoDoFluxo): readonly Canal[] {
  if (no.tipo === "mensagem" && no.envio === "resposta_privada") return CANAIS_DA_RESPOSTA_PRIVADA;
  return CANAIS_DO_PASSO[no.tipo] ?? CANAIS;
}

/** O que o fluxo sabe de cada conta conectada: a rede dela. */
export interface ContaComCanal {
  ig_id: string;
  canal: Canal;
}

/** Os canais em que o fluxo vale: o da conta de cada gatilho, ou o de TODAS as contas se o gatilho vale em todas. */
export function canaisDoFluxo(f: Pick<Fluxo, "gatilhos">, contas: readonly ContaComCanal[]): Canal[] {
  const achados = new Set<Canal>();
  for (const g of f.gatilhos) {
    if (gatilhoELivre(g)) achados.add("whatsapp");
    else if (g.conta) {
      const c = contas.find((x) => x.ig_id === g.conta);
      if (c) achados.add(c.canal);
    } else {
      for (const c of contas) achados.add(c.canal);
    }
  }
  return CANAIS.filter((c) => achados.has(c));
}

/** Os canais em que um passo vale NESTE fluxo (a interseção com os do gatilho). Sem canal conhecido, os do passo. */
export function canaisDoPassoNoFluxo(no: NoDoFluxo, canaisDoFluxoAtual: readonly Canal[]): Canal[] {
  const suporta = canaisDoPasso(no);
  const base = canaisDoFluxoAtual.length > 0 ? canaisDoFluxoAtual : CANAIS;
  return base.filter((c) => suporta.includes(c));
}

function lista(canais: readonly Canal[]): string {
  const nomes = canais.map((c) => ROTULO_DO_CANAL[c]);
  if (nomes.length <= 1) return nomes[0] ?? "";
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

/**
 * Os avisos de canal, por id de gatilho ou passo (só quem tem aviso aparece). Avisa, não bloqueia: o passo que não
 * serve a um canal falha com motivo naquele canal e o fluxo segue pela saída de erro; mas quem monta merece saber ANTES.
 */
export function avisosDeCanal(f: Pick<Fluxo, "gatilhos" | "nos">, contas: readonly ContaComCanal[]): Record<string, string[]> {
  const avisos: Record<string, string[]> = {};
  const poe = (id: string, texto: string) => void (avisos[id] ??= []).push(texto);
  const canais = canaisDoFluxo(f, contas);
  if (canais.length === 0) return avisos;

  const primeiro = f.gatilhos[0]?.id;
  for (const g of f.gatilhos) {
    if (gatilhoELivre(g)) continue;
    const conta = g.conta ? contas.find((c) => c.ig_id === g.conta) : undefined;
    if (conta && !CANAIS_DO_GATILHO[g.tipo].includes(conta.canal) && primeiro) {
      poe(primeiro, `Este gatilho não existe no ${ROTULO_DO_CANAL[conta.canal]}: ele só vale em ${lista(CANAIS_DO_GATILHO[g.tipo])}.`);
    }
  }
  for (const n of f.nos) {
    const serve = canais.filter((c) => canaisDoPasso(n).includes(c));
    if (serve.length === 0) poe(n.id, `Este passo não funciona em ${lista(canais)}: ele só existe em ${lista(canaisDoPasso(n))}.`);
    else if (serve.length < canais.length) poe(n.id, `Este passo só funciona em ${lista(serve)}. Para quem chega por ${lista(canais.filter((c) => !serve.includes(c)))}, o fluxo segue por "Se der erro".`);
  }
  return avisos;
}

/** O canal de um gatilho, quando ele tem conta definida e conhecida (para o ícone do gatilho). */
export function canalDoGatilho(g: Pick<Gatilho, "conta">, contas: readonly ContaComCanal[]): Canal | null {
  return g.conta ? (contas.find((c) => c.ig_id === g.conta)?.canal ?? null) : null;
}

/**
 * O que IMPEDE a publicação por causa do canal (o resto só avisa, em `avisosDeCanal`): gatilho sem conta de WhatsApp onde
 * o canal é o único possível, e passo que não funciona em NENHUM canal do fluxo, que falharia sempre.
 */
export function problemasDeCanal(f: Pick<Fluxo, "gatilhos" | "nos">, contas: readonly ContaComCanal[]): string[] {
  const problemas: string[] = [];
  for (const g of f.gatilhos) {
    if (gatilhoELivre(g)) continue;
    const conta = g.conta ? contas.find((c) => c.ig_id === g.conta) : undefined;
    const soWhatsapp = CANAIS_DO_GATILHO[g.tipo].length === 1 && CANAIS_DO_GATILHO[g.tipo][0] === "whatsapp";
    if (soWhatsapp && !conta) problemas.push(`o gatilho "${g.id}" (${g.tipo}) precisa de um número de WhatsApp: escolha-o em "Em qual conta"`);
    else if (conta && !CANAIS_DO_GATILHO[g.tipo].includes(conta.canal)) problemas.push(`o gatilho "${g.id}" não existe no ${ROTULO_DO_CANAL[conta.canal]}: ele só vale em ${lista(CANAIS_DO_GATILHO[g.tipo])}`);
  }
  const canais = canaisDoFluxo(f, contas);
  if (canais.length === 0) return problemas;
  for (const n of f.nos) {
    if (!canais.some((c) => canaisDoPasso(n).includes(c))) problemas.push(`o passo "${n.id}" não funciona em ${lista(canais)}: ele só existe em ${lista(canaisDoPasso(n))}`);
  }
  return problemas;
}
