import { describe, expect, it } from "vitest";

import { executar, primeiroNo, type EstadoDaExecucao, type MensagemParaEnviar, type PortasDoFluxo } from "./executor";
import { lerFluxo } from "./schema";
import { urlDoBotao, type ContextoDoFluxo } from "./variaveis";

const ctx = (campos: Record<string, unknown> = {}, extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({
  origem: "dm",
  palavra: null,
  primeiraVez: true,
  etiquetas: new Set(),
  nome: "Maria",
  usuario: "maria",
  hora: 10,
  campos,
  ...extra,
});

describe("urlDoBotao", () => {
  it("preenche e codifica o que cai na consulta", () => {
    expect(urlDoBotao("{{campo.link}}?utm_source={{campo.utm_source}}", ctx({ link: "https://x.com/a", utm_source: "ig & fb" }))).toBe(
      "https://x.com/a?utm_source=ig%20%26%20fb",
    );
    expect(urlDoBotao("https://x.com/{{campo.slug}}?u={{nome}}&v={{campo.v}}", ctx({ slug: "oferta", v: "a&b=c" }))).toBe(
      "https://x.com/oferta?u=Maria&v=a%26b%3Dc",
    );
  });

  it("URL literal https fica como está", () => {
    expect(urlDoBotao("https://x.com/a?b=1", ctx())).toBe("https://x.com/a?b=1");
  });

  it("revalida o esquema depois de preencher", () => {
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "javascript:alert(1)" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "http://x.com" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "/relativa" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://x.com/com espaco" }))).toBeNull();
  });

  it("variável vazia ou inexistente: null", () => {
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: null }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx())).toBeNull();
    expect(urlDoBotao("{{nao_existe}}", ctx())).toBeNull();
  });
});

function fluxoComBotoes(botoes: unknown[]) {
  const r = lerFluxo({
    nome: "T",
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem" }],
    nos: [{ id: "n1", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Oi", botoes }] }],
    ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
  });
  return r;
}

describe("schema do botão de link", () => {
  const url = (u: string) => fluxoComBotoes([{ id: "b1", titulo: "Ver", acao: "url", url: u }]);
  it("aceita https literal e modelo que começa em variável", () => {
    expect(url("https://x.com/a").ok).toBe(true);
    expect(url("{{campo.link}}").ok).toBe(true);
    expect(url("{{campo.link}}?a={{nome}}").ok).toBe(true);
  });
  it("recusa literal que não é https", () => {
    expect(url("ftp://x").ok).toBe(false);
    expect(url("javascript:x").ok).toBe(false);
    expect(url("http://x.com").ok).toBe(false);
    expect(url("x.com/{{campo.a}}").ok).toBe(false);
  });
});

describe("envio do botão de link", () => {
  async function rodar(botoes: unknown[], campos: Record<string, unknown>) {
    const r = fluxoComBotoes(botoes);
    if (!r.ok) throw new Error(r.problemas.join("|"));
    const enviadas: MensagemParaEnviar[] = [];
    const portas: PortasDoFluxo = {
      responderComentario: async () => {},
      enviarMensagem: async (m) => {
        enviadas.push(m);
        return { mensagemId: "m" };
      },
      etiquetar: async () => {},
      aleatorio: () => 0,
      agora: () => new Date("2026-11-28T15:00:00.000Z"),
    };
    const estado: EstadoDaExecucao = { noAtual: primeiroNo(r.fluxo, "g1"), contexto: ctx(campos), historico: [], passos: 0 };
    const res = await executar(r.fluxo, estado, portas);
    return { enviadas, res };
  }

  it("preenche a URL e envia", async () => {
    const { enviadas } = await rodar([{ id: "b1", titulo: "ASSISTIR", acao: "url", url: "{{campo.link}}?u={{nome}}" }], { link: "https://x.com/a" });
    expect(enviadas[0]!.conteudos[0]!.botoes).toEqual([{ id: "b1", titulo: "ASSISTIR", acao: "url", url: "https://x.com/a?u=Maria" }]);
  });

  it("omite o botão sem link válido, mantém os outros e registra o aviso", async () => {
    const { enviadas, res } = await rodar(
      [
        { id: "b1", titulo: "ASSISTIR", acao: "url", url: "{{campo.link}}" },
        { id: "b2", titulo: "Site", acao: "url", url: "https://ok.com" },
      ],
      { link: "javascript:alert(1)" },
    );
    expect(enviadas[0]!.conteudos[0]!.botoes).toEqual([{ id: "b2", titulo: "Site", acao: "url", url: "https://ok.com" }]);
    expect(res.estado.historico.at(-1)).toMatchObject({ estado: "feito", detalhe: "botão «ASSISTIR» sem link válido" });
  });

  it("com botão de resposta junto, o aviso também fica e o fluxo para esperando o clique", async () => {
    const { enviadas, res } = await rodar(
      [
        { id: "b1", titulo: "ASSISTIR", acao: "url", url: "{{campo.link}}" },
        { id: "b2", titulo: "Quero", acao: "postback" },
      ],
      {},
    );
    expect(enviadas[0]!.conteudos[0]!.botoes).toEqual([{ id: "b2", titulo: "Quero", acao: "postback" }]);
    expect(res.fim).toBe("parada");
    expect(res.estado.historico.at(-1)).toMatchObject({ estado: "esperando", detalhe: "botão «ASSISTIR» sem link válido" });
  });

  it("fluxo antigo com https literal segue igual, sem aviso", async () => {
    const { enviadas, res } = await rodar([{ id: "b1", titulo: "Site", acao: "url", url: "https://ok.com/x" }], {});
    expect(enviadas[0]!.conteudos[0]!.botoes).toEqual([{ id: "b1", titulo: "Site", acao: "url", url: "https://ok.com/x" }]);
    expect(res.estado.historico.at(-1)!.detalhe).toBeUndefined();
  });
});
