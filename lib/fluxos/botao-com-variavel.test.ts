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

  it("variável na AUTORIDADE (host) é recusada, seja qual for o valor", () => {
    expect(urlDoBotao("https://shop.com{{campo.x}}", ctx({ x: "@evil.com" }))).toBeNull();
    expect(urlDoBotao("https://{{campo.sub}}.shop.com/", ctx({ sub: "evil.com/x#" }))).toBeNull();
    expect(urlDoBotao("https://{{host}}/x", ctx({}, { palavra: "shop.com" }))).toBeNull();
    expect(urlDoBotao("https://shop.com:{{campo.porta}}/x", ctx({ porta: "443" }))).toBeNull();
    // Mesmo com valor inofensivo: variável no host nunca vale (a regra não depende do que o valor traz).
    expect(urlDoBotao("https://shop.com{{campo.x}}", ctx({ x: "" }))).toBeNull();
    expect(urlDoBotao("https://{{campo.sub}}.shop.com/", ctx({ sub: "loja" }))).toBeNull();
  });

  it("valor no caminho não escapa dele: / # ? @ saem codificados e o host continua o do modelo", () => {
    const u = urlDoBotao("https://shop.com/{{campo.v}}", ctx({ v: "a/b#c?d@e" }));
    expect(u).toBe("https://shop.com/a%2Fb%23c%3Fd%40e");
    expect(new URL(u!).hostname).toBe("shop.com");
    expect(urlDoBotao("https://shop.com/p#{{campo.v}}", ctx({ v: "x y" }))).toBe("https://shop.com/p#x%20y");
  });

  it("quebra de linha e espaço no valor: null", () => {
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://shop.com/p\r\nX: y" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://shop.com/p\n" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://shop.com/ p" }))).toBeNull();
  });

  it("espaço no texto LITERAL do modelo não derruba o botão: o new URL normaliza e ele sai (regressão)", () => {
    // Aceito pelo schema (`url().startsWith("https://")`) e enviado antes das variáveis existirem.
    expect(urlDoBotao("https://wa.me/55119?text=Quero saber mais", ctx())).toBe("https://wa.me/55119?text=Quero%20saber%20mais");
    expect(urlDoBotao("{{campo.link}}?text=Quero saber", ctx({ link: "https://wa.me/55119" }))).toBe("https://wa.me/55119?text=Quero%20saber");
  });

  it("espaço, CRLF ou controle no VALOR que entra cru continua null", () => {
    expect(urlDoBotao("{{campo.link}}?a=1", ctx({ link: "https://shop.com/p q" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://shop.com/p\r\nX: y" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://shop.com/p\u0000" }))).toBeNull();
    // Valor com espaço num lugar CODIFICADO não é lixo: vira %20.
    expect(urlDoBotao("https://wa.me/55119?text={{campo.t}}", ctx({ t: "Quero saber\r\nmais" }))).toBe(
      "https://wa.me/55119?text=Quero%20saber%0D%0Amais",
    );
  });

  it("valor que é `.` ou `..` como segmento inteiro do caminho não escapa dele: null", () => {
    expect(urlDoBotao("https://a.com/p/{{campo.x}}/y", ctx({ x: ".." }))).toBeNull();
    expect(urlDoBotao("https://a.com/p/{{campo.x}}/y", ctx({ x: "." }))).toBeNull();
    expect(urlDoBotao("https://a.com/p/{{campo.x}}", ctx({ x: ".." }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}/{{campo.x}}/y", ctx({ link: "https://a.com/p", x: ".." }))).toBeNull();
    // Ponto que NÃO é o segmento inteiro, na consulta ou escrito pelo autor, segue valendo.
    expect(urlDoBotao("https://a.com/p/{{campo.x}}", ctx({ x: "v1.2" }))).toBe("https://a.com/p/v1.2");
    expect(urlDoBotao("https://a.com/p?x={{campo.x}}", ctx({ x: ".." }))).toBe("https://a.com/p?x=..");
    expect(urlDoBotao("https://a.com/p/../q/{{campo.x}}", ctx({ x: "ok" }))).toBe("https://a.com/q/ok");
  });

  it("usuário e senha na URL: null, também quando a variável inicial traz a URL inteira", () => {
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://a@evil.com" }))).toBeNull();
    expect(urlDoBotao("{{campo.link}}", ctx({ link: "https://a:b@evil.com/x" }))).toBeNull();
    expect(urlDoBotao("https://user:pw@shop.com/x", ctx())).toBeNull();
  });

  it("variável inicial com a URL inteira segue valendo, e o resto do modelo é codificado", () => {
    expect(urlDoBotao("{{campo.link}}?utm_source={{campo.src}}", ctx({ link: "https://shop.com/p", src: "ig & fb" }))).toBe("https://shop.com/p?utm_source=ig%20%26%20fb");
  });

  it("devolve a URL normalizada (href), inclusive com caractere não ASCII", () => {
    expect(urlDoBotao("https://shop.com", ctx())).toBe("https://shop.com/");
    expect(urlDoBotao("https://shop.com/{{campo.v}}", ctx({ v: "promoção" }))).toBe("https://shop.com/promo%C3%A7%C3%A3o");
    expect(urlDoBotao("https://loja.com/ação", ctx())).toBe("https://loja.com/a%C3%A7%C3%A3o");
    expect(urlDoBotao("https://SHOP.com/x", ctx())).toBe("https://shop.com/x");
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
        { id: "b2", titulo: "Site", acao: "url", url: "https://ok.com/p" },
      ],
      { link: "javascript:alert(1)" },
    );
    expect(enviadas[0]!.conteudos[0]!.botoes).toEqual([{ id: "b2", titulo: "Site", acao: "url", url: "https://ok.com/p" }]);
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
