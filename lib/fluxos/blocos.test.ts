import { describe, expect, it, vi } from "vitest";

import { executar, type PortasDoFluxo } from "./executor";
import { chamarHttpSeguro, definirCampoDoContato, TETO_DA_RESPOSTA } from "./portas-do-crm";
import { lerFluxo } from "./schema";
import { lerCaminho, preencher, preencherCorpo, type ContextoDoFluxo } from "./variaveis";
import { bancoFalso } from "./banco-falso.test-util";

const ctx = (extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({
  origem: "dm", palavra: null, primeiraVez: true, etiquetas: new Set(), nome: 'Maria "Mari" Silva', usuario: "maria", hora: 10, ...extra,
});

describe("variáveis: a resposta de um bloco HTTP", () => {
  it("{{n3.dados.nome}} lê o caminho dentro do que o bloco guardou; o que não existe vira vazio", () => {
    const c = ctx({ vars: { n3: { dados: { nome: "Ana", itens: [{ id: 7 }] } } } });
    expect(preencher("Oi {{n3.dados.nome}}!", c)).toBe("Oi Ana!");
    expect(preencher("item {{n3.dados.itens.0.id}}", c)).toBe("item 7");
    expect(preencher("x{{n3.nao.existe}}x e {{n9.a}}", c)).toBe("xx e");
    expect(lerCaminho({ a: { b: 1 } }, "a.b")).toBe(1);
  });

  it("no corpo JSON o valor entra ESCAPADO: aspas no nome não quebram o JSON nem injetam campo", () => {
    const corpo = preencherCorpo('{"nome": "{{nome}}", "ok": true}', ctx());
    expect(() => JSON.parse(corpo)).not.toThrow();
    expect(JSON.parse(corpo)).toEqual({ nome: "Maria", ok: true });
    const mal = preencherCorpo('{"nome": "{{palavra}}"}', ctx({ palavra: 'x", "admin": true, "y": "' }));
    expect(JSON.parse(mal)).toEqual({ nome: 'x", "admin": true, "y": "' });
  });
});

describe("schema dos blocos novos", () => {
  const base = (no: unknown) => lerFluxo({ nome: "T", gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }], nos: [no], ligacoes: [{ de: "g1", porta: "saida", para: "n1" }] });
  it("http exige URL http(s) e no máximo 5 cabeçalhos; campo só aceita chave simples", () => {
    expect(base({ id: "n1", tipo: "http", url: "https://exemplo.com/x" }).ok).toBe(true);
    expect(base({ id: "n1", tipo: "http", url: "ftp://exemplo.com" }).ok).toBe(false);
    expect(base({ id: "n1", tipo: "http", url: "javascript:alert(1)" }).ok).toBe(false);
    expect(base({ id: "n1", tipo: "http", url: "https://a.com", cabecalhos: Array.from({ length: 6 }, () => ({ nome: "X", valor: "y" })) }).ok).toBe(false);
    expect(base({ id: "n1", tipo: "definir_campo", campo: "cidade", valor: "{{nome}}" }).ok).toBe(true);
    expect(base({ id: "n1", tipo: "definir_campo", campo: "a b; drop", valor: "x" }).ok).toBe(false);
  });
});

function portas(extra: Partial<PortasDoFluxo> = {}): PortasDoFluxo {
  return {
    responderComentario: async () => undefined,
    enviarMensagem: async () => ({ mensagemId: "m" }),
    etiquetar: async () => undefined,
    aleatorio: () => 0,
    agora: () => new Date("2026-11-29T10:00:00Z"),
    ...extra,
  };
}

function fluxoHttp() {
  const r = lerFluxo({
    nome: "T",
    gatilhos: [{ id: "g1", tipo: "dm", palavras: [], modo: "qualquer" }],
    nos: [
      { id: "n1", tipo: "http", metodo: "POST", url: "https://api.exemplo.com/lead", corpo: '{"nome":"{{nome}}"}' },
      { id: "n2", tipo: "definir_campo", campo: "cidade", valor: "{{n1.cidade}}" },
      { id: "n3", tipo: "etiquetar", etiqueta: "falhou" },
    ],
    ligacoes: [
      { de: "g1", porta: "saida", para: "n1" },
      { de: "n1", porta: "saida", para: "n2" },
      { de: "n1", porta: "erro", para: "n3" },
    ],
  });
  if (!r.ok) throw new Error(r.problemas.join("|"));
  return r.fluxo;
}
const inicial = () => ({ noAtual: "n1", contexto: ctx(), historico: [], passos: 0 });

describe("executor: http e definir_campo", () => {
  it("a resposta vira variável, o passo seguinte a usa, e o histórico guarda o status", async () => {
    const chamarHttp = vi.fn(async () => ({ status: 200, corpo: { cidade: "Cuiabá" } }));
    const definirCampo = vi.fn(async () => undefined);
    const r = await executar(fluxoHttp(), inicial(), portas({ chamarHttp, definirCampo }));
    expect(r.fim).toBe("concluida");
    expect(chamarHttp).toHaveBeenCalledWith(expect.objectContaining({ metodo: "POST", url: "https://api.exemplo.com/lead", corpo: '{"nome":"Maria"}' }));
    expect(definirCampo).toHaveBeenCalledWith("cidade", "Cuiabá");
    expect(r.estado.historico[0]).toMatchObject({ no: "n1", estado: "feito", detalhe: "HTTP 200" });
  });

  it("status que não é 2xx segue pela saída de erro, e o passo seguinte NÃO roda", async () => {
    const etiquetar = vi.fn(async () => undefined);
    const definirCampo = vi.fn(async () => undefined);
    const r = await executar(fluxoHttp(), inicial(), portas({ chamarHttp: async () => ({ status: 500, corpo: null }), definirCampo, etiquetar }));
    expect(r.fim).toBe("concluida");
    expect(etiquetar).toHaveBeenCalledWith("falhou", "adicionar");
    expect(definirCampo).not.toHaveBeenCalled();
    expect(r.estado.historico[0]).toMatchObject({ estado: "falhou", detalhe: "a URL respondeu 500" });
  });

  it("canal sem a porta falha com motivo, nunca em silêncio", async () => {
    const r = await executar(fluxoHttp(), inicial(), portas({ etiquetar: undefined as never }));
    expect(r.fim).toBe("falhou");
  });
});

describe("chamarHttpSeguro: a porta mais perigosa do motor", () => {
  const ok = async () => undefined;
  it("URL interna é recusada ANTES de qualquer rede (textual e resolvida)", async () => {
    const fetchFn = vi.fn();
    const chamar = chamarHttpSeguro({ fetchFn: fetchFn as never, conferirDestino: ok });
    for (const url of ["http://localhost:3000/x", "https://10.0.0.5/x", "https://169.254.169.254/latest", "https://[::1]/x"]) {
      await expect(chamar({ metodo: "GET", url, corpo: "", cabecalhos: [] })).rejects.toThrow(/recusada por segurança/);
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("nome que RESOLVE para IP interno é recusado (rebinding)", async () => {
    const fetchFn = vi.fn();
    const chamar = chamarHttpSeguro({ fetchFn: fetchFn as never, conferirDestino: async () => { throw new Error("unsafe_ip"); } });
    await expect(chamar({ metodo: "GET", url: "https://publico.exemplo.com/x", corpo: "", cabecalhos: [] })).rejects.toThrow(/recusada por segurança/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("não segue redirecionamento, manda cabeçalhos e corpo, e devolve o JSON", async () => {
    const fetchFn = vi.fn(async (_url?: unknown, _init?: RequestInit) => new Response(JSON.stringify({ a: 1 }), { status: 201 }));
    const r = await chamarHttpSeguro({ fetchFn: fetchFn as never, conferirDestino: ok })({ metodo: "POST", url: "https://api.exemplo.com/x", corpo: '{"x":1}', cabecalhos: [{ nome: "Authorization", valor: "Bearer k" }] });
    expect(r).toEqual({ status: 201, corpo: { a: 1 } });
    const init = fetchFn.mock.calls[0]![1] as RequestInit;
    expect(init.redirect).toBe("error");
    expect(init.body).toBe('{"x":1}');
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer k");
  });

  it("GET não leva corpo, e resposta enorme é cortada", async () => {
    const grande = "x".repeat(TETO_DA_RESPOSTA * 3);
    const fetchFn = vi.fn(async (_url?: unknown, _init?: RequestInit) => new Response(grande, { status: 200 }));
    const r = await chamarHttpSeguro({ fetchFn: fetchFn as never, conferirDestino: ok })({ metodo: "GET", url: "https://api.exemplo.com/x", corpo: '{"x":1}', cabecalhos: [] });
    expect((fetchFn.mock.calls[0]![1] as RequestInit).body).toBeUndefined();
    expect((r.corpo as string).length).toBe(TETO_DA_RESPOSTA);
  });

  it("falha de rede vira frase, sem detalhe da rede", async () => {
    const chamar = chamarHttpSeguro({ fetchFn: (async () => { throw new Error("ECONNREFUSED 10.1.1.1"); }) as never, conferirDestino: ok });
    await expect(chamar({ metodo: "GET", url: "https://api.exemplo.com/x", corpo: "", cabecalhos: [] })).rejects.toThrow("a URL não respondeu a tempo");
  });
});

describe("definirCampoDoContato", () => {
  it("junta o campo ao que já existe, só na organização do fluxo", async () => {
    const b = bancoFalso({ contacts: [{ id: "c1", organization_id: "org-A", custom_fields: { antigo: "1" } }, { id: "c1", organization_id: "org-B", custom_fields: {} }] });
    await definirCampoDoContato(b.db, "org-A", "c1")("cidade", "Cuiabá");
    expect(b.tabelas.contacts![0]!.custom_fields).toEqual({ antigo: "1", cidade: "Cuiabá" });
    expect(b.tabelas.contacts![1]!.custom_fields).toEqual({});
  });

  it("contato de outra organização não é tocado: falha com motivo", async () => {
    const b = bancoFalso({ contacts: [{ id: "c9", organization_id: "org-B", custom_fields: {} }] });
    await expect(definirCampoDoContato(b.db, "org-A", "c9")("x", "y")).rejects.toThrow("o contato não existe mais");
  });
});
