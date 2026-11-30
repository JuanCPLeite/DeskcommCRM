/**
 * Que fluxo dispara para um evento: casa o GATILHO (tipo + palavras + mídia) e devolve a ORIGEM do evento.
 * Puro: não toca em banco nem em rede.
 */
import { MIDIA_PROXIMA, type Gatilho, type Origem, type TipoDeGatilho } from "./schema";

/** O que o casamento lê de um gatilho (o resto, como a resposta pública, é do disparo). */
type GatilhoParaCasar = Pick<Gatilho, "id" | "tipo" | "palavras" | "modo"> & Partial<Pick<Gatilho, "midia" | "proxima_a_partir_de" | "etiqueta" | "campo">>;

export interface EventoDoFluxo {
  /** `comentario`: comentário em post, Reel, anúncio ou Live. `dm`: mensagem direta. `resposta_story`: DM que responde a um Story. */
  tipo: "comentario" | "dm" | "resposta_story" | "webhook" | "manual" | "etiqueta_adicionada" | "contato_criado" | "campo_alterado";
  texto: string;
  /** Só em "campo_alterado": os campos do contato que acabaram de mudar. */
  campos?: string[];
  /** Só em "etiqueta_adicionada": as etiquetas que acabaram de entrar no contato. */
  etiquetas?: string[];
  /** O post, Reel, Story ou Live de origem. */
  midiaId: string | null;
  /** `REELS`, `FEED`, `AD`… como a Meta devolveu (só em comentário). */
  produto: string | null;
  aoVivo: boolean;
  /** Quando a publicação de origem foi ao ar. Só é buscado quando algum gatilho espera "a próxima publicação". */
  midiaEm?: Date | null;
}

/** Sem acento, minúsculo, espaços simples: a pessoa escreve "MOLDÉ" e o fluxo guarda "molde". */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A palavra aparece INTEIRA no texto ("molde" casa "quero molde!" e não casa "moldeira"). */
function contemPalavra(texto: string, palavra: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapar(palavra)}([^\\p{L}\\p{N}]|$)`, "u").test(texto);
}

export function origemDoEvento(e: EventoDoFluxo): Origem {
  if (e.tipo === "webhook" || e.tipo === "manual" || e.tipo === "etiqueta_adicionada" || e.tipo === "contato_criado" || e.tipo === "campo_alterado") return e.tipo;
  if (e.tipo === "dm") return "dm";
  if (e.tipo === "resposta_story") return "resposta_story";
  if (e.aoVivo) return "comentario_live";
  if (e.produto === "REELS") return "comentario_reel";
  if (e.produto === "AD") return "comentario_anuncio";
  return "comentario_post";
}

/** O gatilho do tipo certo que casa com o evento, e a palavra que casou. */
export function gatilhoQueCasa(fluxo: { gatilhos: GatilhoParaCasar[] }, e: EventoDoFluxo): { palavra: string | null; gatilhoId: string } | null {
  const tipoDoEvento: TipoDeGatilho = e.tipo === "comentario" && e.aoVivo ? "live" : e.tipo;
  const texto = normalizar(e.texto);
  for (const g of fluxo.gatilhos) {
    // O gatilho de comentário também serve ao comentário em Live, a menos que haja um `live` próprio.
    const serve = g.tipo === tipoDoEvento || (g.tipo === "comentario" && tipoDoEvento === "live");
    if (!serve) continue;
    // Webhook e execução manual não têm texto: o gatilho do tipo certo basta.
    if (g.tipo === "webhook" || g.tipo === "manual" || g.tipo === "contato_criado") return { palavra: null, gatilhoId: g.id };
    // Campo alterado: serve o campo escolhido (ou qualquer um, se o gatilho não escolheu).
    if (g.tipo === "campo_alterado") {
      const alvo = g.campo ? normalizar(g.campo) : "";
      if (!alvo || (e.campos ?? []).some((x) => normalizar(x) === alvo)) return { palavra: alvo || null, gatilhoId: g.id };
      continue;
    }
    // Etiqueta adicionada: serve a etiqueta escolhida (ou qualquer uma, se o gatilho não escolheu).
    if (g.tipo === "etiqueta_adicionada") {
      const alvo = g.etiqueta ? normalizar(g.etiqueta) : "";
      if (!alvo || (e.etiquetas ?? []).some((x) => normalizar(x) === alvo)) return { palavra: alvo || null, gatilhoId: g.id };
      continue;
    }
    // A mídia só filtra onde existe mídia (comentário, Live, Story). Uma DM não tem: o gatilho de DM com a
    // mídia preenchida (valor que sobrou de quando era outro tipo) não pode se tornar um gatilho que nunca casa.
    if (g.midia === MIDIA_PROXIMA && g.tipo !== "dm") {
      // "A próxima": só a publicação que foi ao ar DEPOIS de o gatilho ser armado; sem data, não dá para saber.
      const desde = g.proxima_a_partir_de ? Date.parse(g.proxima_a_partir_de) : Number.NaN;
      if (!e.midiaId || !e.midiaEm || Number.isNaN(desde) || e.midiaEm.getTime() < desde) continue;
    } else if (g.midia && g.tipo !== "dm" && g.midia !== e.midiaId) continue;
    if (g.modo === "qualquer") return { palavra: null, gatilhoId: g.id };
    const palavras = g.palavras.map(normalizar).filter(Boolean);
    for (const p of palavras) {
      if (g.modo === "exata" ? texto === p : contemPalavra(texto, p)) return { palavra: p, gatilhoId: g.id };
    }
  }
  return null;
}

/** Entre os fluxos ativos, o primeiro que casa (a ordem é a da lista). Um evento dispara UM fluxo. */
export function primeiroFluxoQueCasa<T extends { fluxo: { gatilhos: GatilhoParaCasar[] } }>(
  fluxos: T[],
  e: EventoDoFluxo,
): { item: T; palavra: string | null; gatilhoId: string } | null {
  for (const item of fluxos) {
    const c = gatilhoQueCasa(item.fluxo, e);
    if (c) return { item, palavra: c.palavra, gatilhoId: c.gatilhoId };
  }
  return null;
}
