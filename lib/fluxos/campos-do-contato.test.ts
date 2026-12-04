import { describe, expect, it } from "vitest";

import { bancoFalso } from "./banco-falso.test-util";
import { dispararFluxos, retomarExecucao, type DepsDoDisparo, type EventoDeEntrada } from "./disparar";
import { executar, primeiroNo, type EstadoDaExecucao, type PortasDoFluxo } from "./executor";
import { lerFluxo, type Fluxo } from "./schema";
import { contextoParaJson, criarFluxo, definirAtivo, publicar } from "./store";
import { preencher, VARIAVEIS_DISPONIVEIS, type ContextoDoFluxo } from "./variaveis";

const ORG = "org-A";
const AGORA = new Date("2026-11-28T15:00:00.000Z");

const ctx = (extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({
  origem: "dm",
  palavra: null,
  primeiraVez: true,
  etiquetas: new Set(),
  nome: "Maria",
  usuario: "maria",
  hora: 10,
  ...extra,
});

function fluxo(nos: unknown[], ligacoes: unknown[]): Fluxo {
  const r = lerFluxo({
    nome: "T",
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem" }],
    nos,
    ligacoes: [{ de: "g1", porta: "saida", para: (nos[0] as { id: string }).id }, ...ligacoes],
  });
  if (!r.ok) throw new Error(`fluxo de teste inválido: ${r.problemas.join(" | ")}`);
  return r.fluxo;
}

function rodar(f: Fluxo, campos: Record<string, unknown>, extra: Partial<PortasDoFluxo> = {}) {
  const chamadas: string[] = [];
  const gravados: Record<string, unknown> = { ...campos };
  const p: PortasDoFluxo = {
    responderComentario: async (t) => void chamadas.push(`publico:${t}`),
    enviarMensagem: async (m) => {
      chamadas.push(`dm:${m.conteudos.map((c) => c.texto).join("|")}`);
      return { mensagemId: "m1" };
    },
    etiquetar: async () => {},
    definirCampo: async (c, v) => void (gravados[c] = v),
    limparCampo: async (c) => void delete gravados[c],
    aleatorio: () => 0,
    agora: () => AGORA,
    ...extra,
  };
  const estado: EstadoDaExecucao = { noAtual: primeiroNo(f, "g1"), contexto: ctx({ campos }), historico: [], passos: 0 };
  return { estado, p, chamadas, gravados, rodar: () => executar(f, estado, p) };
}

describe("{{campo.chave}}", () => {
  it("entra o valor do campo; sem a chave, some (nunca o texto undefined)", () => {
    expect(preencher("CPF {{campo.cpf}}", ctx({ campos: { cpf: "123" } }))).toBe("CPF 123");
    expect(preencher("CPF {{campo.cpf}}", ctx({ campos: {} }))).toBe("CPF");
    expect(preencher("CPF {{campo.cpf}}", ctx())).toBe("CPF");
    expect(preencher("CPF {{campo.cpf}}", ctx({ campos: { cpf: null } }))).toBe("CPF");
    expect(preencher("x {{campo.cpf}}", ctx({ campos: {} }))).not.toContain("undefined");
  });

  it("número e booleano viram texto; objeto e lista viram JSON", () => {
    const c = ctx({ campos: { idade: 30, vip: false, lista: ["a", "b"], obj: { k: 1 } } });
    expect(preencher("{{campo.idade}}", c)).toBe("30");
    expect(preencher("{{campo.vip}}", c)).toBe("false");
    expect(preencher("{{campo.lista}}", c)).toBe('["a","b"]');
    expect(preencher("{{campo.obj}}", c)).toBe('{"k":1}');
  });

  it("chave com ponto a mais não lê nada", () => {
    // `vars.campo.a.b` existe: se a chave caísse no ramo genérico de caminho com ponto, imprimiria "x".
    expect(preencher("[{{campo.a.b}}]", ctx({ campos: { a: { b: "x" } }, vars: { campo: { a: { b: "x" } } } }))).toBe("[]");
  });

  it("chave em maiúsculas (como foi gravada) também resolve; ponto continua não lendo nada", () => {
    expect(preencher("{{campo.CPF}}", ctx({ campos: { CPF: "999" } }))).toBe("999");
    expect(preencher("[{{campo.CPF.x}}]", ctx({ campos: { CPF: "999" } }))).toBe("[]");
  });

  it("n3.campo e var.nome continuam resolvendo", () => {
    const c = ctx({ vars: { n3: { campo: "da-url" }, var: { nome: "da-var" } }, campos: { campo: "nao" } });
    expect(preencher("{{n3.campo}} {{var.nome}}", c)).toBe("da-url da-var");
  });

  it("está na lista de variáveis da tela", () => {
    expect(VARIAVEIS_DISPONIVEIS).toContainEqual({ chave: "campo.chave", descricao: "O valor de um campo do contato" });
  });
});

describe("gravação que atualiza o contexto", () => {
  it("definir_campo (ações) e a mensagem seguinte já enxerga o valor novo", async () => {
    const f = fluxo(
      [
        { id: "n1", tipo: "acoes", lista: [{ tipo: "definir_campo", campo: "plano", valor: "ouro" }] },
        { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "{{campo.plano}}" }] },
      ],
      [{ de: "n1", porta: "saida", para: "n2" }],
    );
    const t = rodar(f, {});
    await t.rodar();
    expect(t.chamadas).toEqual(["dm:ouro"]);
  });

  it("nó definir_campo isolado também atualiza", async () => {
    const f = fluxo(
      [
        { id: "n1", tipo: "definir_campo", campo: "plano", valor: "prata" },
        { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "{{campo.plano}}" }] },
      ],
      [{ de: "n1", porta: "saida", para: "n2" }],
    );
    const t = rodar(f, {});
    await t.rodar();
    expect(t.chamadas).toEqual(["dm:prata"]);
  });

  it("copia de um campo para outro", async () => {
    const f = fluxo(
      [{ id: "n1", tipo: "definir_campo", campo: "apelido", valor: "{{campo.nome_social}}" }],
      [],
    );
    const t = rodar(f, { nome_social: "Mari" });
    const r = await t.rodar();
    expect(t.gravados.apelido).toBe("Mari");
    expect(r.estado.contexto.campos?.apelido).toBe("Mari");
  });

  it("gravação que falha NÃO atualiza o contexto", async () => {
    const f = fluxo([{ id: "n1", tipo: "definir_campo", campo: "plano", valor: "ouro" }], []);
    const t = rodar(f, { plano: "velho" }, {
      definirCampo: async () => {
        throw new Error("banco fora");
      },
    });
    const r = await t.rodar();
    expect(r.fim).toBe("falhou");
    expect(r.estado.contexto.campos).toEqual({ plano: "velho" });
  });

  it("definir_campo que falha DENTRO de ações também não atualiza o contexto", async () => {
    const f = fluxo([{ id: "n1", tipo: "acoes", lista: [{ tipo: "definir_campo", campo: "plano", valor: "ouro" }] }], []);
    const t = rodar(f, { plano: "velho" }, {
      definirCampo: async () => {
        throw new Error("banco fora");
      },
    });
    const r = await t.rodar();
    expect(r.fim).toBe("falhou");
    expect(r.estado.contexto.campos).toEqual({ plano: "velho" });
  });

  it("limpar_campo tira a chave: o passo seguinte vê vazio", async () => {
    const f = fluxo(
      [
        { id: "n1", tipo: "acoes", lista: [{ tipo: "limpar_campo", campo: "plano" }] },
        { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "[{{campo.plano}}]" }] },
      ],
      [{ de: "n1", porta: "saida", para: "n2" }],
    );
    const t = rodar(f, { plano: "ouro" });
    const r = await t.rodar();
    expect(t.chamadas).toEqual(["dm:[]"]);
    expect(r.estado.contexto.campos).toEqual({});
  });
});

describe("persistência e retomada", () => {
  it("contextoParaJson não leva os campos (dado pessoal)", () => {
    const json = contextoParaJson(ctx({ campos: { cpf: "123.456.789-00" } }));
    expect(JSON.stringify(json)).not.toContain("123.456");
    expect(json).not.toHaveProperty("campos");
  });

  it("a retomada usa o valor ATUAL do campo, não o do disparo", async () => {
    const b = bancoFalso();
    const chamadas: string[] = [];
    const deps: DepsDoDisparo = {
      db: b.db,
      organizationId: ORG,
      agora: () => AGORA,
      hora: () => 14,
      async contato(e) {
        return { contactId: `c-${e.participanteId}`, nome: "Maria", usuario: "maria", etiquetas: [], campos: { plano: "antigo" } };
      },
      async contatoPorId() {
        return { nome: "Maria", usuario: "maria", etiquetas: [], campos: { plano: "novo" } };
      },
      portas: () => ({
        responderComentario: async (t) => void chamadas.push(`publico:${t}`),
        enviarMensagem: async () => ({ mensagemId: "m" }),
        etiquetar: async () => {},
        aleatorio: () => 0,
        agora: () => AGORA,
      }),
    };
    const { id } = await criarFluxo(b.db, ORG, "u1", "F", {
      versao: 1,
      nome: "F",
      gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem" }],
      nos: [
        { id: "n1", tipo: "esperar", espera: { tipo: "tempo", segundos: 60 } },
        { id: "n2", tipo: "responder_comentario", textos: ["Plano {{campo.plano}}"] },
      ],
      ligacoes: [
        { de: "g1", porta: "saida", para: "n1" },
        { de: "n1", porta: "saida", para: "n2" },
      ],
    });
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    const e: EventoDeEntrada = {
      organizationId: ORG,
      contaId: "ig-1",
      participanteId: "p1",
      tipo: "comentario",
      texto: "molde",
      midiaId: "m1",
      produto: "REELS",
      aoVivo: false,
      comentarioId: "com-1",
      mid: "com-1",
      payload: null,
      enviadoEm: AGORA,
    };
    await dispararFluxos(deps, e);
    const linha = b.tabelas.fluxo_execucoes![0]!;
    expect(JSON.stringify(linha.contexto)).not.toContain("antigo");
    const exec = { id: linha.id as string, organizationId: ORG, fluxoId: linha.fluxo_id as string, fluxoVersao: 1, contactId: linha.contact_id as string, contaId: "ig-1", noAtual: "n1", esperaPor: "tempo" as const, contexto: linha.contexto, historico: [] };
    await retomarExecucao(deps, exec, { porta: "saida" });
    expect(chamadas).toEqual(["publico:Plano novo"]);
  });
});
