import { describe, expect, it } from "vitest";

import { bancoFalso, type BancoFalso } from "./banco-falso.test-util";
import { dispararFluxos, retomarExecucao, type DepsDoDisparo, type EventoDeEntrada } from "./disparar";
import type { PortasDoFluxo } from "./executor";
import { criarFluxo, definirAtivo, execucaoEsperando, publicar } from "./store";

const ORG = "org-A";
const AGORA = new Date("2026-11-28T15:00:00.000Z");

/** O fluxo do spec: comentou "molde" → resposta pública → DM com botão → (clique) → etiqueta. */
const FLUXO_MOLDE = {
  versao: 1,
  nome: "Molde",
  gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem" }],
  nos: [
    { id: "n1", tipo: "responder_comentario", textos: ["Te mandei no privado, {{nome}}!"] },
    {
      id: "n2",
      tipo: "mensagem",
      envio: "resposta_privada",
      conteudos: [{ tipo: "texto", texto: "Qual?", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }] }],
    },
    { id: "n3", tipo: "etiquetar", etiqueta: "quer-molde" },
    { id: "n4", tipo: "etiquetar", etiqueta: "respondeu-texto" },
  ],
  ligacoes: [
    { de: "g1", porta: "saida", para: "n1" },
    { de: "n1", porta: "saida", para: "n2" },
    { de: "n2", porta: "botao:b1", para: "n3" },
    { de: "n2", porta: "saida", para: "n4" },
  ],
};

function cenario(rascunho: unknown = FLUXO_MOLDE) {
  const b: BancoFalso = bancoFalso();
  const chamadas: string[] = [];
  const falhas = { responder: false };
  const deps: DepsDoDisparo = {
    db: b.db,
    organizationId: ORG,
    agora: () => AGORA,
    hora: () => 14,
    async contato(e) {
      return { contactId: `contato-${e.participanteId}`, nome: "Maria Silva", usuario: "maria", etiquetas: [], campos: {} };
    },
    // Ao retomar, o nome e as etiquetas vêm do contato VIVO (a execução não os guarda).
    async contatoPorId() {
      return { nome: "Maria Silva", usuario: "maria", etiquetas: ["etiqueta-de-agora"], campos: {} };
    },
    portas(args): PortasDoFluxo {
      return {
        responderComentario: async (t) => {
          if (falhas.responder) throw new Error("A Meta recusou.");
          chamadas.push(`publico:${t}`);
        },
        enviarMensagem: async (m) => {
          chamadas.push(`dm:${m.envio}:${m.conteudos[0]!.texto}:exec=${args.execucaoId === "" ? "?" : "ok"}`);
          return { mensagemId: "mid-1" };
        },
        etiquetar: async (e, a) => void chamadas.push(`etiqueta:${a}:${e}`),
        aleatorio: () => 0,
        agora: () => AGORA,
      };
    },
  };
  const preparar = async (r: unknown = rascunho) => {
    const { id } = await criarFluxo(b.db, ORG, "u1", "Molde", r);
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    return id;
  };
  return { b, deps, chamadas, falhas, preparar };
}

const comentario = (extra: Partial<EventoDeEntrada> = {}): EventoDeEntrada => ({
  organizationId: ORG,
  contaId: "ig-1",
  participanteId: "pessoa-1",
  tipo: "comentario",
  texto: "quero o molde!",
  midiaId: "m1",
  produto: "REELS",
  aoVivo: false,
  comentarioId: "com-1",
  mid: "com-1",
  payload: null,
  enviadoEm: AGORA,
  ...extra,
});

describe("dispararFluxos: começa pelo gatilho", () => {
  it("o comentário com a palavra abre a execução, roda os nós e PARA esperando o clique", async () => {
    const c = cenario();
    await c.preparar();
    const r = await dispararFluxos(c.deps, comentario());
    expect(r.acao).toBe("iniciada");
    expect(c.chamadas).toEqual(["publico:Te mandei no privado, Maria!", "dm:resposta_privada:Qual?:exec=ok"]);
    const parada = await execucaoEsperando(c.b.db, ORG, "contato-pessoa-1", "ig-1");
    expect(parada).toMatchObject({ noAtual: "n2", esperaPor: "clique" });
  });

  it("o MESMO comentário entregue duas vezes não repete nenhum envio", async () => {
    const c = cenario();
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    const antes = c.chamadas.length;
    const r = await dispararFluxos(c.deps, comentario());
    expect(r.acao).toBe("duplicado");
    expect(c.chamadas).toHaveLength(antes);
    expect(c.b.tabelas.fluxo_execucoes).toHaveLength(1);
  });

  it("comentário sem a palavra do gatilho não abre execução", async () => {
    const c = cenario();
    await c.preparar();
    const r = await dispararFluxos(c.deps, comentario({ texto: "lindo demais", mid: "com-2", comentarioId: "com-2" }));
    expect(r.acao).toBe("nenhum_fluxo");
    expect(c.b.tabelas.fluxo_execucoes ?? []).toHaveLength(0);
  });

  it("o comentário da PRÓPRIA conta (a resposta pública que o fluxo deu) não dispara nada: sem laço", async () => {
    const c = cenario();
    await c.preparar();
    const r = await dispararFluxos(c.deps, comentario({ participanteId: "ig-1" }));
    expect(r.acao).toBe("ignorado");
    expect(c.chamadas).toEqual([]);
  });

  it("gatilho amarrado a outra conta não dispara nesta", async () => {
    const c = cenario();
    await c.preparar({ ...FLUXO_MOLDE, gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", conta: "ig-2" }] });
    expect((await dispararFluxos(c.deps, comentario())).acao).toBe("nenhum_fluxo");
  });

  it("fluxo inativo não dispara", async () => {
    const c = cenario();
    const id = await c.preparar();
    await definirAtivo(c.b.db, ORG, id, false);
    expect((await dispararFluxos(c.deps, comentario())).acao).toBe("nenhum_fluxo");
  });

  it("falha de envio sem ligação na porta de erro termina a execução como falhou, com o motivo", async () => {
    const c = cenario();
    await c.preparar();
    c.falhas.responder = true;
    const r = await dispararFluxos(c.deps, comentario());
    expect(r).toMatchObject({ acao: "iniciada", fim: "falhou", motivo: "A Meta recusou." });
    expect(c.b.tabelas.fluxo_execucoes![0]).toMatchObject({ estado: "falhou", motivo: "A Meta recusou." });
    expect(c.chamadas).toEqual([]);
  });
});

describe("dispararFluxos: retomada pelo clique e pela resposta", () => {
  async function esperandoClique() {
    const c = cenario();
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    c.chamadas.length = 0;
    const exec = c.b.tabelas.fluxo_execucoes![0]!;
    return { c, execId: exec.id as string };
  }

  const clique = (execId: string, botao = "b1", extra: Partial<EventoDeEntrada> = {}): EventoDeEntrada => ({
    ...comentario(),
    tipo: "postback",
    texto: "Quero",
    comentarioId: null,
    midiaId: null,
    produto: null,
    mid: "pb-1",
    payload: `fluxo:${execId}:${botao}`,
    ...extra,
  });

  it("o clique no botão acorda a execução e segue pela porta do botão", async () => {
    const { c, execId } = await esperandoClique();
    const r = await dispararFluxos(c.deps, clique(execId));
    expect(r.acao).toBe("retomada");
    expect(c.chamadas).toEqual(["etiqueta:adicionar:quer-molde"]);
    expect(c.b.tabelas.fluxo_execucoes![0]!.estado).toBe("concluida");
  });

  it("o segundo clique (entrega repetida ou duplo toque) não roda de novo", async () => {
    const { c, execId } = await esperandoClique();
    await dispararFluxos(c.deps, clique(execId));
    c.chamadas.length = 0;
    const r = await dispararFluxos(c.deps, clique(execId, "b1", { mid: "pb-2" }));
    expect(r.acao).toBe("ignorado");
    expect(c.chamadas).toEqual([]);
  });

  it("clique de OUTRA pessoa, ou com o id de outra execução, é ignorado e a execução segue esperando", async () => {
    const { c, execId } = await esperandoClique();
    const outraPessoa = await dispararFluxos(c.deps, clique(execId, "b1", { participanteId: "pessoa-2" }));
    expect(outraPessoa.acao).toBe("ignorado");
    const idErrado = await dispararFluxos(c.deps, clique("exec-que-nao-existe"));
    expect(idErrado.acao).toBe("ignorado");
    expect(c.chamadas).toEqual([]);
    expect(c.b.tabelas.fluxo_execucoes![0]!.estado).toBe("esperando");
  });

  it("payload que não é de fluxo (outro app, menu antigo) não inicia nem retoma nada", async () => {
    const { c } = await esperandoClique();
    const r = await dispararFluxos(c.deps, clique("x", "b1", { payload: "menu:ajuda" }));
    expect(r.acao).toBe("ignorado");
  });

  it("resposta em TEXTO enquanto espera o clique segue pela `saida` do nó, e não começa outro fluxo", async () => {
    const { c } = await esperandoClique();
    const r = await dispararFluxos(c.deps, { ...comentario(), tipo: "dm", texto: "quero molde sim", comentarioId: null, produto: null, mid: "dm-5" });
    expect(r.acao).toBe("retomada");
    expect(c.chamadas).toEqual(["etiqueta:adicionar:respondeu-texto"]);
  });

  it("fluxo desativado enquanto a pessoa não clicava: a execução é CANCELADA com motivo, sem enviar nada", async () => {
    const { c, execId } = await esperandoClique();
    const idDoFluxo = c.b.tabelas.fluxos![0]!.id as string;
    await definirAtivo(c.b.db, ORG, idDoFluxo, false);
    const r = await dispararFluxos(c.deps, clique(execId));
    expect(r.acao).toBe("retomada");
    expect(c.b.tabelas.fluxo_execucoes![0]).toMatchObject({ estado: "cancelada", motivo: "fluxo_desativado" });
    expect(c.chamadas).toEqual([]);
  });

  it("fluxo republicado SEM o nó em que a pessoa parou: falha com o motivo, sem enviar nada", async () => {
    const { c, execId } = await esperandoClique();
    const idDoFluxo = c.b.tabelas.fluxos![0]!.id as string;
    const semMensagem = {
      ...FLUXO_MOLDE,
      nos: [{ id: "n9", tipo: "etiquetar", etiqueta: "novo" }],
      ligacoes: [{ de: "g1", porta: "saida", para: "n9" }],
    };
    c.b.tabelas.fluxos![0]!.rascunho = semMensagem;
    await publicar(c.b.db, ORG, idDoFluxo);
    const r = await dispararFluxos(c.deps, clique(execId));
    expect(r).toMatchObject({ acao: "retomada", fim: "falhou" });
    expect(r.motivo).toMatch(/n2/);
    expect(c.chamadas).toEqual([]);
  });
});

describe("esperas por tempo e por resposta (o cron)", () => {
  const COM_ESPERA = {
    ...FLUXO_MOLDE,
    nos: [
      { id: "n1", tipo: "esperar", espera: { tipo: "tempo", segundos: 3600 } },
      { id: "n2", tipo: "etiquetar", etiqueta: "depois-de-1h" },
    ],
    ligacoes: [
      { de: "g1", porta: "saida", para: "n1" },
      { de: "n1", porta: "saida", para: "n2" },
    ],
  };

  it("o fluxo dorme com a hora de acordar; acordado pelo cron, segue", async () => {
    const c = cenario();
    await c.preparar(COM_ESPERA);
    await dispararFluxos(c.deps, comentario());
    const linha = c.b.tabelas.fluxo_execucoes![0]!;
    expect(linha).toMatchObject({ estado: "esperando", espera_por: "tempo", acordar_em: "2026-11-28T16:00:00.000Z" });
    const exec = {
      id: linha.id as string,
      organizationId: ORG,
      fluxoId: linha.fluxo_id as string,
      fluxoVersao: 1,
      contactId: linha.contact_id as string,
      contaId: "ig-1",
      noAtual: "n1",
      esperaPor: "tempo" as const,
      contexto: linha.contexto,
      historico: [],
    };
    const r = await retomarExecucao(c.deps, exec, { porta: "saida" });
    expect(r.fim).toBe("concluida");
    expect(c.chamadas).toEqual(["etiqueta:adicionar:depois-de-1h"]);
  });

  it("esperar resposta vencida sai por tempo_esgotado", async () => {
    const c = cenario();
    await c.preparar({
      ...FLUXO_MOLDE,
      nos: [
        { id: "n1", tipo: "esperar", espera: { tipo: "resposta", limite_segundos: 600 } },
        { id: "n2", tipo: "etiquetar", etiqueta: "respondeu" },
        { id: "n3", tipo: "etiquetar", etiqueta: "sumiu" },
      ],
      ligacoes: [
        { de: "g1", porta: "saida", para: "n1" },
        { de: "n1", porta: "saida", para: "n2" },
        { de: "n1", porta: "tempo_esgotado", para: "n3" },
      ],
    });
    await dispararFluxos(c.deps, comentario());
    const linha = c.b.tabelas.fluxo_execucoes![0]!;
    expect(linha).toMatchObject({ espera_por: "resposta", acordar_em: "2026-11-28T15:10:00.000Z" });
    const exec = { id: linha.id as string, organizationId: ORG, fluxoId: linha.fluxo_id as string, fluxoVersao: 1, contactId: linha.contact_id as string, contaId: "ig-1", noAtual: "n1", esperaPor: "resposta" as const, contexto: linha.contexto, historico: [] };
    await retomarExecucao(c.deps, exec, { porta: "tempo_esgotado" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:sumiu"]);
  });
});

describe("a execução não guarda dado da pessoa", () => {
  it("nome e @ não aparecem no contexto gravado, e a retomada usa o contato vivo (nome e etiquetas de agora)", async () => {
    const c = cenario();
    await c.preparar({
      ...FLUXO_MOLDE,
      nos: [
        { id: "n1", tipo: "esperar", espera: { tipo: "tempo", segundos: 60 } },
        { id: "n2", tipo: "condicao", condicoes: [{ campo: "tem_etiqueta", op: "igual", valor: "etiqueta-de-agora" }], combinar: "e" },
        { id: "n3", tipo: "responder_comentario", textos: ["Oi {{nome}}"] },
      ],
      ligacoes: [
        { de: "g1", porta: "saida", para: "n1" },
        { de: "n1", porta: "saida", para: "n2" },
        { de: "n2", porta: "sim", para: "n3" },
      ],
    });
    await dispararFluxos(c.deps, comentario());
    const linha = c.b.tabelas.fluxo_execucoes![0]!;
    expect(JSON.stringify(linha.contexto)).not.toMatch(/Maria|maria/);
    const exec = { id: linha.id as string, organizationId: ORG, fluxoId: linha.fluxo_id as string, fluxoVersao: 1, contactId: linha.contact_id as string, contaId: "ig-1", noAtual: "n1", esperaPor: "tempo" as const, contexto: linha.contexto, historico: [] };
    await retomarExecucao(c.deps, exec, { porta: "saida" });
    expect(c.chamadas).toEqual(["publico:Oi Maria"]);
  });
});

describe("resposta pública configurada no gatilho de comentário", () => {
  const SO_MENSAGEM = {
    ...FLUXO_MOLDE,
    gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", resposta_publica: ["Te mandei no privado, {{nome}}!"] }],
    nos: [{ id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Oi!", botoes: [] }] }],
    ligacoes: [{ de: "g1", porta: "saida", para: "n2" }],
  };

  it("responde em público uma vez, ANTES da DM", async () => {
    const c = cenario();
    await c.preparar(SO_MENSAGEM);
    await dispararFluxos(c.deps, comentario());
    expect(c.chamadas).toEqual(["publico:Te mandei no privado, Maria!", "dm:resposta_privada:Oi!:exec=ok"]);
  });

  it("o gatilho que casou é o que decide: outro gatilho do mesmo fluxo, sem a opção, não responde", async () => {
    const c = cenario();
    await c.preparar({
      ...SO_MENSAGEM,
      gatilhos: [
        { id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", resposta_publica: ["só o g1 responde"] },
        { id: "g2", tipo: "comentario", palavras: ["tecido"], modo: "contem" },
      ],
      ligacoes: [{ de: "g1", porta: "saida", para: "n2" }, { de: "g2", porta: "saida", para: "n2" }],
    });
    await dispararFluxos(c.deps, comentario({ texto: "quero o tecido", mid: "com-7", comentarioId: "com-7" }));
    expect(c.chamadas).toEqual(["dm:resposta_privada:Oi!:exec=ok"]);
  });

  it("falha na resposta pública não impede a DM", async () => {
    const c = cenario();
    await c.preparar(SO_MENSAGEM);
    c.falhas.responder = true;
    const r = await dispararFluxos(c.deps, comentario());
    expect(r).toMatchObject({ acao: "iniciada", fim: "parada" === r.fim ? "parada" : "concluida" });
    expect(c.chamadas).toEqual(["dm:resposta_privada:Oi!:exec=ok"]);
  });
});

describe("tentar de novo (repetir o nó que falhou)", () => {
  it("repetir roda o PRÓPRIO nó em que a execução parou, não o seguinte", async () => {
    const c = cenario();
    await c.preparar({
      ...FLUXO_MOLDE,
      nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "primeiro" }, { id: "n2", tipo: "etiquetar", etiqueta: "segundo" }],
      ligacoes: [{ de: "g1", porta: "saida", para: "n1" }, { de: "n1", porta: "saida", para: "n2" }],
    });
    const idFluxo = c.b.tabelas.fluxos![0]!.id as string;
    await dispararFluxos(c.deps, comentario());
    c.chamadas.length = 0;
    const linha = c.b.tabelas.fluxo_execucoes![0]!;
    Object.assign(linha, { estado: "esperando", no_atual: "n2" });
    const exec = { id: linha.id as string, organizationId: ORG, fluxoId: idFluxo, fluxoVersao: 1, contactId: linha.contact_id as string, contaId: "ig-1", noAtual: "n2", esperaPor: null, contexto: linha.contexto, historico: [] };
    await retomarExecucao(c.deps, exec, { porta: "repetir" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:segundo"]);
  });
});

describe("a timeline do contato recebe o rastro do fluxo", () => {
  function comTimeline() {
    const c = cenario();
    const linhas: { contactId: string; execucaoId: string; tipos: string[]; razoes: string[] }[] = [];
    c.deps.registrarTimeline = async (contactId, execucaoId, atividades) => {
      linhas.push({ contactId, execucaoId, tipos: atividades.map((a) => a.type), razoes: atividades.map((a) => a.reason) });
    };
    return { c, linhas };
  }

  it("a primeira rodada deixa 'entrou' e as duas ações; o clique deixa a etiqueta e o fim", async () => {
    const { c, linhas } = comTimeline();
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    expect(linhas[0]).toMatchObject({ contactId: "contato-pessoa-1", tipos: ["flow_started", "flow_action", "flow_action"] });

    const execId = c.b.tabelas.fluxo_execucoes![0]!.id as string;
    await dispararFluxos(c.deps, { ...comentario(), tipo: "postback", texto: "Quero", comentarioId: null, midiaId: null, produto: null, mid: "pb-1", payload: `fluxo:${execId}:b1` });
    expect(linhas[1]!.tipos).toEqual(["tag_added", "flow_finished"]);
    expect(linhas[1]!.razoes[0]).toBe('Etiqueta "quer-molde" adicionada pelo fluxo "Molde"');
  });

  it("o mesmo comentário entregue duas vezes não repete a linha", async () => {
    const { c, linhas } = comTimeline();
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    await dispararFluxos(c.deps, comentario());
    expect(linhas).toHaveLength(1);
  });

  it("a timeline quebrada não muda o resultado do fluxo", async () => {
    const c = cenario();
    c.deps.registrarTimeline = async () => {
      throw new Error("banco fora");
    };
    await c.preparar();
    const r = await dispararFluxos(c.deps, comentario());
    expect(r.acao).toBe("iniciada");
    expect(c.chamadas).toHaveLength(2);
  });
});

describe("dispararFluxos: o toque numa resposta rápida", () => {
  const FLUXO_RAPIDA = {
    ...FLUXO_MOLDE,
    nos: [
      FLUXO_MOLDE.nos[0],
      { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Quer o molde?", respostas_rapidas: [{ id: "r1", titulo: "Sim" }] }] },
      FLUXO_MOLDE.nos[2],
      FLUXO_MOLDE.nos[3],
    ],
    ligacoes: [
      { de: "g1", porta: "saida", para: "n1" },
      { de: "n1", porta: "saida", para: "n2" },
      { de: "n2", porta: "rapida:r1", para: "n3" },
      { de: "n2", porta: "saida", para: "n4" },
    ],
  };

  const dm = (payload: string | null, extra: Partial<EventoDeEntrada> = {}): EventoDeEntrada => ({
    ...comentario(),
    tipo: "dm",
    texto: "Sim",
    comentarioId: null,
    midiaId: null,
    produto: null,
    mid: "dm-1",
    payload,
    ...extra,
  });

  it("o chip abre a porta rapida:<id> da execução, não a de resposta em texto", async () => {
    const c = cenario(FLUXO_RAPIDA);
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    c.chamadas.length = 0;
    const execId = c.b.tabelas.fluxo_execucoes![0]!.id as string;
    const r = await dispararFluxos(c.deps, dm(`fluxo:${execId}:r1`));
    expect(r).toMatchObject({ acao: "retomada", fim: "concluida" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:quer-molde"]);
  });

  it("texto digitado (sem payload) segue por 'saida'", async () => {
    const c = cenario(FLUXO_RAPIDA);
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    c.chamadas.length = 0;
    await dispararFluxos(c.deps, dm(null));
    expect(c.chamadas).toEqual(["etiqueta:adicionar:respondeu-texto"]);
  });

  it("chip de uma execução que já não existe cai no caminho comum de DM: não quebra nem retoma outra", async () => {
    const c = cenario(FLUXO_RAPIDA);
    await c.preparar();
    await dispararFluxos(c.deps, comentario());
    c.chamadas.length = 0;
    const r = await dispararFluxos(c.deps, dm("fluxo:00000000-0000-0000-0000-000000000000:r1"));
    // Há execução esperando esta pessoa: a DM vira resposta em texto dela.
    expect(r.acao).toBe("retomada");
    expect(c.chamadas).toEqual(["etiqueta:adicionar:respondeu-texto"]);
  });
});
