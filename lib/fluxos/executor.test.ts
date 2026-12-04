import { describe, expect, it } from "vitest";

import { executar, primeiroNo, type EstadoDaExecucao, type PortasDoFluxo } from "./executor";
import { lerFluxo, type Fluxo } from "./schema";
import type { ContextoDoFluxo } from "./variaveis";

const AGORA = new Date("2026-11-28T15:00:00.000Z");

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

const contexto = (extra: Partial<ContextoDoFluxo> = {}): ContextoDoFluxo => ({
  origem: "comentario_reel",
  palavra: "molde",
  primeiraVez: true,
  etiquetas: new Set(),
  nome: "Maria Silva",
  usuario: "maria.silva",
  hora: 14,
  ...extra,
});

function estadoInicial(f: Fluxo, extra: Partial<ContextoDoFluxo> = {}): EstadoDaExecucao {
  return { noAtual: primeiroNo(f, "g1"), contexto: contexto(extra), historico: [], passos: 0 };
}

function portas(sorteio = 0) {
  const chamadas: string[] = [];
  const p: PortasDoFluxo = {
    responderComentario: async (t) => void chamadas.push(`publico:${t}`),
    enviarMensagem: async (i) => {
      chamadas.push(`dm:${i.envio}:${i.conteudos.map((c) => c.texto + c.botoes.map((b) => `[${b.titulo}]`).join("")).join("|")}`);
      return { mensagemId: "mid-1" };
    },
    etiquetar: async (e, acao) => void chamadas.push(`etiqueta:${acao}:${e}`),
    aleatorio: () => sorteio,
    agora: () => AGORA,
  };
  return { p, chamadas };
}

const MSG_SIMPLES = { id: "n2", tipo: "mensagem", envio: "resposta_privada", conteudos: [{ tipo: "texto", texto: "Oi {{nome}}!" }] };
const MSG_COM_BOTAO = {
  id: "n2",
  tipo: "mensagem",
  envio: "dentro_da_janela",
  conteudos: [{ tipo: "texto", texto: "Qual?", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }] }],
};

describe("executar", () => {
  it("percorre em ordem, preenche as variáveis e conclui", async () => {
    const f = fluxo(
      [
        { id: "n1", tipo: "responder_comentario", textos: ["Te mandei no privado, {{nome}}!"] },
        MSG_SIMPLES,
        { id: "n3", tipo: "etiquetar", etiqueta: "quer-molde" },
      ],
      [
        { de: "n1", porta: "saida", para: "n2" },
        { de: "n2", porta: "saida", para: "n3" },
      ],
    );
    const { p, chamadas } = portas();
    const r = await executar(f, estadoInicial(f), p);
    expect(chamadas).toEqual(["publico:Te mandei no privado, Maria!", "dm:resposta_privada:Oi Maria!", "etiqueta:adicionar:quer-molde"]);
    expect(r.fim).toBe("concluida");
    expect(r.estado.historico.map((h) => h.estado)).toEqual(["feito", "feito", "feito"]);
    expect(r.estado.noAtual).toBeNull();
  });

  it("condição segue sim ou não pelo que o contexto diz", async () => {
    const f = fluxo(
      [
        { id: "c1", tipo: "condicao", condicoes: [{ campo: "origem", op: "igual", valor: "comentario_reel" }], combinar: "e" },
        { id: "n2", tipo: "etiquetar", etiqueta: "reel" },
        { id: "n3", tipo: "etiquetar", etiqueta: "outro" },
      ],
      [
        { de: "c1", porta: "sim", para: "n2" },
        { de: "c1", porta: "nao", para: "n3" },
      ],
    );
    const a = portas();
    await executar(f, estadoInicial(f), a.p);
    expect(a.chamadas).toEqual(["etiqueta:adicionar:reel"]);
    const b = portas();
    await executar(f, estadoInicial(f, { origem: "dm" }), b.p);
    expect(b.chamadas).toEqual(["etiqueta:adicionar:outro"]);
  });

  it("combinar 'ou' basta uma condição verdadeira; 'e' exige todas", async () => {
    const nos = (combinar: string) => [
      {
        id: "c1",
        tipo: "condicao",
        condicoes: [
          { campo: "origem", op: "igual", valor: "dm" },
          { campo: "palavra", op: "igual", valor: "molde" },
        ],
        combinar,
      },
      { id: "n2", tipo: "etiquetar", etiqueta: "sim" },
    ];
    const lig = [{ de: "c1", porta: "sim", para: "n2" }];
    const ou = portas();
    await executar(fluxo(nos("ou"), lig), estadoInicial(fluxo(nos("ou"), lig)), ou.p);
    expect(ou.chamadas).toEqual(["etiqueta:adicionar:sim"]);
    const e = portas();
    await executar(fluxo(nos("e"), lig), estadoInicial(fluxo(nos("e"), lig)), e.p);
    expect(e.chamadas).toEqual([]);
  });

  it("a etiqueta posta por um nó vale para a condição seguinte", async () => {
    const f = fluxo(
      [
        { id: "n1", tipo: "etiquetar", etiqueta: "vip" },
        { id: "c1", tipo: "condicao", condicoes: [{ campo: "tem_etiqueta", op: "igual", valor: "vip" }], combinar: "e" },
        { id: "n3", tipo: "etiquetar", etiqueta: "viu-vip" },
      ],
      [
        { de: "n1", porta: "saida", para: "c1" },
        { de: "c1", porta: "sim", para: "n3" },
      ],
    );
    const { p, chamadas } = portas();
    await executar(f, estadoInicial(f), p);
    expect(chamadas).toEqual(["etiqueta:adicionar:vip", "etiqueta:adicionar:viu-vip"]);
  });

  it("mensagem com botão postback PARA esperando o clique; o clique segue pela porta do botão", async () => {
    const f = fluxo(
      [MSG_COM_BOTAO, { id: "n3", tipo: "etiquetar", etiqueta: "clicou" }, { id: "n4", tipo: "etiquetar", etiqueta: "respondeu-texto" }],
      [
        { de: "n2", porta: "botao:b1", para: "n3" },
        { de: "n2", porta: "saida", para: "n4" },
      ],
    );
    const a = portas();
    const parou = await executar(f, estadoInicial(f), a.p);
    expect(a.chamadas).toEqual(["dm:dentro_da_janela:Qual?[Quero]"]);
    expect(parou.fim).toBe("parada");
    expect(parou.parada).toEqual({ tipo: "esperar_clique", ate: null });
    expect(parou.estado.noAtual).toBe("n2");

    const b = portas();
    const clicou = await executar(f, parou.estado, b.p, { porta: "botao:b1" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:clicou"]);
    expect(clicou.fim).toBe("concluida");

    // Responder com texto em vez de clicar segue pela `saida` do mesmo nó.
    const c = portas();
    await executar(f, parou.estado, c.p, { porta: "saida" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:respondeu-texto"]);
  });

  it("acompanhamento: a mensagem com botão espera com prazo e o prazo vencido sai por sem_engajamento", async () => {
    const msg = { ...MSG_COM_BOTAO, acompanhamento: { aguardar_segundos: 3600 } };
    const f = fluxo(
      [msg, { id: "n3", tipo: "etiquetar", etiqueta: "clicou" }, { id: "n4", tipo: "etiquetar", etiqueta: "sumiu" }],
      [
        { de: "n2", porta: "botao:b1", para: "n3" },
        { de: "n2", porta: "sem_engajamento", para: "n4" },
      ],
    );
    const a = portas();
    const parou = await executar(f, estadoInicial(f), a.p);
    expect(parou.parada).toEqual({ tipo: "esperar_clique", ate: new Date(AGORA.getTime() + 3600_000) });

    // O cron entrega o sinal comum de prazo vencido (`tempo_esgotado`); na mensagem ele é "sem engajamento".
    const b = portas();
    const vencido = await executar(f, parou.estado, b.p, { porta: "tempo_esgotado" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:sumiu"]);
    expect(vencido.fim).toBe("concluida");

    // Quem clica a tempo segue pelo botão, como antes.
    const c = portas();
    await executar(f, parou.estado, c.p, { porta: "botao:b1" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:clicou"]);
  });

  it("acompanhamento: a mensagem SEM botão também espera (a resposta de texto segue por saida)", async () => {
    const msg = { ...MSG_SIMPLES, envio: "dentro_da_janela", acompanhamento: { aguardar_segundos: 600 } };
    const f = fluxo(
      [msg, { id: "n3", tipo: "etiquetar", etiqueta: "respondeu" }, { id: "n4", tipo: "etiquetar", etiqueta: "sumiu" }],
      [
        { de: "n2", porta: "saida", para: "n3" },
        { de: "n2", porta: "sem_engajamento", para: "n4" },
      ],
    );
    const a = portas();
    const parou = await executar(f, estadoInicial(f), a.p);
    expect(parou.parada).toEqual({ tipo: "esperar_resposta", ate: new Date(AGORA.getTime() + 600_000) });
    const b = portas();
    await executar(f, parou.estado, b.p, { porta: "saida" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:respondeu"]);
  });

  it("sem acompanhamento nada muda: mensagem sem botão segue na hora, com botão espera sem prazo", async () => {
    const f = fluxo([MSG_SIMPLES, { id: "n3", tipo: "etiquetar", etiqueta: "x" }], [{ de: "n2", porta: "saida", para: "n3" }]);
    expect((await executar(f, estadoInicial(f), portas().p)).fim).toBe("concluida");
    const g = fluxo([MSG_COM_BOTAO], []);
    expect((await executar(g, estadoInicial(g), portas().p)).parada).toEqual({ tipo: "esperar_clique", ate: null });
  });

  it("esperar por tempo para com a hora de acordar; acordada, segue", async () => {
    const f = fluxo(
      [{ id: "e1", tipo: "esperar", espera: { tipo: "tempo", segundos: 3600 } }, { id: "n2", tipo: "etiquetar", etiqueta: "depois" }],
      [{ de: "e1", porta: "saida", para: "n2" }],
    );
    const a = portas();
    const r = await executar(f, estadoInicial(f), a.p);
    expect(r.fim).toBe("parada");
    expect(r.parada).toEqual({ tipo: "esperar_tempo", acordarEm: new Date("2026-11-28T16:00:00.000Z") });
    expect(a.chamadas).toEqual([]);
    const b = portas();
    const acordou = await executar(f, r.estado, b.p, { porta: "saida" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:depois"]);
    expect(acordou.fim).toBe("concluida");
  });

  it("esperar resposta tem prazo e sai por tempo_esgotado quando vence", async () => {
    const f = fluxo(
      [
        { id: "e1", tipo: "esperar", espera: { tipo: "resposta", limite_segundos: 600 } },
        { id: "n2", tipo: "etiquetar", etiqueta: "respondeu" },
        { id: "n3", tipo: "etiquetar", etiqueta: "sumiu" },
      ],
      [
        { de: "e1", porta: "saida", para: "n2" },
        { de: "e1", porta: "tempo_esgotado", para: "n3" },
      ],
    );
    const r = await executar(f, estadoInicial(f), portas().p);
    expect(r.parada).toEqual({ tipo: "esperar_resposta", ate: new Date("2026-11-28T15:10:00.000Z") });
    const b = portas();
    await executar(f, r.estado, b.p, { porta: "tempo_esgotado" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:sumiu"]);
  });

  it("falha SEM ligação na porta erro termina falhou, e o resto não roda", async () => {
    const f = fluxo(
      [{ id: "n1", tipo: "responder_comentario", textos: ["x"] }, { id: "n2", tipo: "etiquetar", etiqueta: "nao-deve-rodar" }],
      [{ de: "n1", porta: "saida", para: "n2" }],
    );
    const { p, chamadas } = portas();
    p.responderComentario = async () => {
      throw new Error("A Meta recusou.");
    };
    const r = await executar(f, estadoInicial(f), p);
    expect(r.fim).toBe("falhou");
    expect(r.motivo).toBe("A Meta recusou.");
    expect(chamadas).toEqual([]);
    expect(r.estado.historico).toEqual([expect.objectContaining({ no: "n1", estado: "falhou", detalhe: "A Meta recusou." })]);
  });

  it("falha COM ligação na porta erro desvia e o fluxo segue", async () => {
    const f = fluxo(
      [{ id: "n1", tipo: "responder_comentario", textos: ["x"] }, { id: "n2", tipo: "etiquetar", etiqueta: "plano-b" }],
      [{ de: "n1", porta: "erro", para: "n2" }],
    );
    const { p, chamadas } = portas();
    p.responderComentario = async () => {
      throw new Error("fora_da_janela");
    };
    const r = await executar(f, estadoInicial(f), p);
    expect(chamadas).toEqual(["etiqueta:adicionar:plano-b"]);
    expect(r.fim).toBe("concluida");
  });

  it("ciclo sem espera para em 200 passos com motivo laco", async () => {
    const f = fluxo([{ id: "n1", tipo: "etiquetar", etiqueta: "x" }], [{ de: "n1", porta: "saida", para: "n1" }]);
    const { p, chamadas } = portas();
    const r = await executar(f, estadoInicial(f), p);
    expect(r.fim).toBe("falhou");
    expect(r.motivo).toBe("laco");
    expect(chamadas).toHaveLength(200);
  });

  it("randomizador usa o sorteio injetado, respeitando os percentuais", async () => {
    const nos = [
      {
        id: "r1",
        tipo: "randomizador",
        ramos: [
          { id: "a", nome: "A", percentual: 30 },
          { id: "b", nome: "B", percentual: 70 },
        ],
      },
      { id: "n2", tipo: "etiquetar", etiqueta: "caiu-a" },
      { id: "n3", tipo: "etiquetar", etiqueta: "caiu-b" },
    ];
    const lig = [
      { de: "r1", porta: "ramo:a", para: "n2" },
      { de: "r1", porta: "ramo:b", para: "n3" },
    ];
    const f = fluxo(nos, lig);
    const a = portas(0.1);
    await executar(f, estadoInicial(f), a.p);
    expect(a.chamadas).toEqual(["etiqueta:adicionar:caiu-a"]);
    const b = portas(0.5);
    await executar(f, estadoInicial(f), b.p);
    expect(b.chamadas).toEqual(["etiqueta:adicionar:caiu-b"]);
  });

  it("retomar um nó que não existe mais (fluxo republicado) falha com motivo claro, sem rodar nada", async () => {
    const f = fluxo([{ id: "n1", tipo: "etiquetar", etiqueta: "x" }], []);
    const { p, chamadas } = portas();
    const r = await executar(f, { ...estadoInicial(f), noAtual: "sumiu" }, p);
    expect(r.fim).toBe("falhou");
    expect(r.motivo).toMatch(/sumiu/);
    expect(chamadas).toEqual([]);
  });

  it("retomar por uma porta quando o nó em que parou não existe mais falha, sem seguir adiante", async () => {
    const f = fluxo([{ id: "n1", tipo: "etiquetar", etiqueta: "x" }], []);
    const { p, chamadas } = portas();
    const r = await executar(f, { ...estadoInicial(f), noAtual: "sumiu" }, p, { porta: "saida" });
    expect(r.fim).toBe("falhou");
    expect(r.motivo).toMatch(/sumiu/);
    expect(chamadas).toEqual([]);
  });
});

describe("resposta pública do gatilho (opção, não passo)", () => {
  const f = () => fluxo([{ id: "n2", tipo: "etiquetar", etiqueta: "x" }], []);

  it("roda ANTES do primeiro passo, com as variáveis preenchidas, e fica no histórico", async () => {
    const flx = f();
    const { p, chamadas } = portas();
    const r = await executar(flx, estadoInicial(flx), p, undefined, { respostaPublica: { gatilhoId: "g1", textos: ["Te mandei, {{nome}}!"] } });
    expect(chamadas).toEqual(["publico:Te mandei, Maria!", "etiqueta:adicionar:x"]);
    expect(r.estado.historico[0]).toMatchObject({ no: "g1", tipo: "responder_comentario", estado: "feito" });
  });

  it("se a resposta pública falha, o fluxo SEGUE (a DM é o que importa) e o histórico diz o motivo", async () => {
    const flx = f();
    const { p, chamadas } = portas();
    p.responderComentario = async () => {
      throw new Error("A Meta recusou.");
    };
    const r = await executar(flx, estadoInicial(flx), p, undefined, { respostaPublica: { gatilhoId: "g1", textos: ["x"] } });
    expect(chamadas).toEqual(["etiqueta:adicionar:x"]);
    expect(r.fim).toBe("concluida");
    expect(r.estado.historico[0]).toMatchObject({ no: "g1", estado: "falhou", detalhe: "A Meta recusou." });
  });

  it("não roda de novo ao RETOMAR uma execução (só no começo)", async () => {
    const flx = fluxo([{ id: "e1", tipo: "esperar", espera: { tipo: "tempo", segundos: 60 } }, { id: "n2", tipo: "etiquetar", etiqueta: "x" }], [{ de: "e1", porta: "saida", para: "n2" }]);
    const { p, chamadas } = portas();
    const parou = await executar(flx, estadoInicial(flx), p, undefined, { respostaPublica: { gatilhoId: "g1", textos: ["oi"] } });
    chamadas.length = 0;
    await executar(flx, parou.estado, p, { porta: "saida" }, { respostaPublica: { gatilhoId: "g1", textos: ["oi"] } });
    expect(chamadas).toEqual(["etiqueta:adicionar:x"]);
  });

  it("sem textos não chama a Meta", async () => {
    const flx = f();
    const { p, chamadas } = portas();
    await executar(flx, estadoInicial(flx), p, undefined, { respostaPublica: { gatilhoId: "g1", textos: [] } });
    expect(chamadas).toEqual(["etiqueta:adicionar:x"]);
  });
});

describe("primeiroNo com vários gatilhos", () => {
  it("o gatilho sem ligação própria começa pelo destino do primeiro", () => {
    const r = lerFluxo({
      nome: "T",
      gatilhos: [
        { id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem" },
        { id: "g2", tipo: "dm", palavras: ["x"], modo: "contem" },
      ],
      nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "x" }],
      ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
    });
    if (!r.ok) throw new Error("inválido");
    expect(primeiroNo(r.fluxo, "g1")).toBe("n1");
    expect(primeiroNo(r.fluxo, "g2")).toBe("n1");
  });
});

describe("executar: respostas rápidas", () => {
  const MSG_RAPIDA = {
    id: "n2",
    tipo: "mensagem",
    envio: "dentro_da_janela",
    conteudos: [{ tipo: "texto", texto: "Quer?", respostas_rapidas: [{ id: "r1", titulo: "Sim" }] }],
  };

  it("a mensagem entrega os chips ao canal e PARA esperando; o toque sai pela porta do chip", async () => {
    const f = fluxo(
      [MSG_RAPIDA, { id: "n3", tipo: "etiquetar", etiqueta: "quis" }, { id: "n4", tipo: "etiquetar", etiqueta: "escreveu" }],
      [
        { de: "n2", porta: "rapida:r1", para: "n3" },
        { de: "n2", porta: "saida", para: "n4" },
      ],
    );
    const enviadas: unknown[] = [];
    const a = portas();
    const original = a.p.enviarMensagem;
    a.p.enviarMensagem = async (m) => {
      enviadas.push(m.conteudos[0]!.respostasRapidas);
      return original(m);
    };
    const parou = await executar(f, estadoInicial(f), a.p);
    expect(enviadas).toEqual([[{ id: "r1", titulo: "Sim" }]]);
    expect(parou.parada).toEqual({ tipo: "esperar_clique", ate: null });

    const b = portas();
    await executar(f, parou.estado, b.p, { porta: "rapida:r1" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:quis"]);
  });

  it("com acompanhamento, o prazo vencido sai por sem_engajamento", async () => {
    const f = fluxo(
      [{ ...MSG_RAPIDA, acompanhamento: { aguardar_segundos: 3600 } }, { id: "n4", tipo: "etiquetar", etiqueta: "sumiu" }],
      [{ de: "n2", porta: "sem_engajamento", para: "n4" }],
    );
    const parou = await executar(f, estadoInicial(f), portas().p);
    expect(parou.parada).toEqual({ tipo: "esperar_clique", ate: new Date(AGORA.getTime() + 3600_000) });
    const b = portas();
    await executar(f, parou.estado, b.p, { porta: "tempo_esgotado" });
    expect(b.chamadas).toEqual(["etiqueta:adicionar:sumiu"]);
  });
});

describe("executar: repetição", () => {
  const MSG = (extra: Record<string, unknown> = {}) => ({
    id: "n2",
    tipo: "mensagem",
    envio: "resposta_privada",
    conteudos: [{ tipo: "texto", texto: "Quer o molde?", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }] }],
    repetir: { vezes: 2, mensagens: ["Não entendi. Toque em Quero.", "Ainda aí? Toque em Quero."] },
    acompanhamento: { aguardar_segundos: 3600 },
    ...extra,
  });
  const f = () =>
    fluxo(
      [MSG(), { id: "n3", tipo: "etiquetar", etiqueta: "clicou" }, { id: "n4", tipo: "etiquetar", etiqueta: "desistiu" }],
      [
        { de: "n2", porta: "botao:b1", para: "n3" },
        { de: "n2", porta: "sem_engajamento", para: "n4" },
      ],
    );

  it("escrever em vez de clicar reenvia a pergunta (variação sorteada, mesmas opções, DENTRO da janela) e segue esperando", async () => {
    const fl = f();
    const primeira = await executar(fl, estadoInicial(fl), portas().p);
    const a = portas(0);
    const r1 = await executar(fl, primeira.estado, a.p, { porta: "saida" });
    expect(a.chamadas).toEqual(["dm:dentro_da_janela:Não entendi. Toque em Quero.[Quero]"]);
    expect(r1.fim).toBe("parada");
    expect(r1.parada).toEqual({ tipo: "esperar_clique", ate: new Date(AGORA.getTime() + 3600_000) });
    expect(r1.estado.contexto.repeticoes).toEqual({ n2: 1 });
    expect(r1.estado.historico.at(-1)?.detalhe).toBe("repetição 1 de 2");

    // Sorteio diferente escolhe a outra variação.
    const b = portas(0.99);
    const r2 = await executar(fl, r1.estado, b.p, { porta: "saida" });
    expect(b.chamadas).toEqual(["dm:dentro_da_janela:Ainda aí? Toque em Quero.[Quero]"]);
    expect(r2.estado.contexto.repeticoes).toEqual({ n2: 2 });
  });

  it("depois de N repetições, escrever de novo desiste por sem_engajamento", async () => {
    const fl = f();
    let est = (await executar(fl, estadoInicial(fl), portas().p)).estado;
    for (let i = 0; i < 2; i += 1) est = (await executar(fl, est, portas().p, { porta: "saida" })).estado;
    const fim = portas();
    const r = await executar(fl, est, fim.p, { porta: "saida" });
    expect(fim.chamadas).toEqual(["etiqueta:adicionar:desistiu"]);
    expect(r.fim).toBe("concluida");
  });

  it("clicar a qualquer momento segue pelo botão, mesmo depois de repetir", async () => {
    const fl = f();
    const primeira = await executar(fl, estadoInicial(fl), portas().p);
    const rep = await executar(fl, primeira.estado, portas().p, { porta: "saida" });
    const c = portas();
    await executar(fl, rep.estado, c.p, { porta: "botao:b1" });
    expect(c.chamadas).toEqual(["etiqueta:adicionar:clicou"]);
  });

  it("o prazo vencido depois de repetir também desiste por sem_engajamento", async () => {
    const fl = f();
    const primeira = await executar(fl, estadoInicial(fl), portas().p);
    const rep = await executar(fl, primeira.estado, portas().p, { porta: "saida" });
    const d = portas();
    await executar(fl, rep.estado, d.p, { porta: "tempo_esgotado" });
    expect(d.chamadas).toEqual(["etiqueta:adicionar:desistiu"]);
  });

  it("falha ao repetir cai na saída de erro e o desvio não herda a repetição", async () => {
    const fl = fluxo(
      [MSG(), { id: "n5", tipo: "etiquetar", etiqueta: "erro-tratado" }],
      [{ de: "n2", porta: "erro", para: "n5" }],
    );
    const primeira = await executar(fl, estadoInicial(fl), portas().p);
    const g = portas();
    g.p.enviarMensagem = async () => {
      throw new Error("A Meta recusou.");
    };
    await executar(fl, primeira.estado, g.p, { porta: "saida" });
    expect(g.chamadas).toEqual(["etiqueta:adicionar:erro-tratado"]);
  });
});

describe("executar: envio automático", () => {
  const msg = (id: string, texto: string, extra: Record<string, unknown> = {}) => ({ id, tipo: "mensagem", envio: "automatico", conteudos: [{ tipo: "texto", texto }], ...extra });

  it("comentário: a primeira mensagem sai como resposta privada e as seguintes como DM na janela", async () => {
    const f = fluxo([msg("n2", "Oi"), msg("n3", "Segue o link")], [{ de: "n2", porta: "saida", para: "n3" }]);
    const { p, chamadas } = portas();
    const r = await executar(f, estadoInicial(f, { origem: "comentario_publicacao" }), p);
    expect(chamadas).toEqual(["dm:resposta_privada:Oi", "dm:dentro_da_janela:Segue o link"]);
    expect(r.estado.contexto.respostaPrivadaUsada).toBe(true);
  });

  it("DM e Story: tudo sai como DM na janela", async () => {
    const f = fluxo([msg("n2", "Oi")], []);
    for (const origem of ["dm", "resposta_story"] as const) {
      const { p, chamadas } = portas();
      await executar(f, estadoInicial(f, { origem }), p);
      expect(chamadas).toEqual(["dm:dentro_da_janela:Oi"]);
    }
  });

  it("depois de um clique (retomada) a resposta privada já foi usada: o envio automático vai como DM", async () => {
    const f = fluxo(
      [msg("n2", "Quer?", { conteudos: [{ tipo: "texto", texto: "Quer?", botoes: [{ id: "b1", titulo: "Quero", acao: "postback" }] }] }), msg("n3", "Aqui está")],
      [{ de: "n2", porta: "botao:b1", para: "n3" }],
    );
    const a = portas();
    const parou = await executar(f, estadoInicial(f, { origem: "comentario_post" }), a.p);
    expect(a.chamadas).toEqual(["dm:resposta_privada:Quer?[Quero]"]);
    const b = portas();
    await executar(f, parou.estado, b.p, { porta: "botao:b1" });
    expect(b.chamadas).toEqual(["dm:dentro_da_janela:Aqui está"]);
  });

  it("o valor forçado de antes continua respeitado, e uma resposta privada forçada também conta como usada", async () => {
    const f = fluxo(
      [{ ...msg("n2", "Oi"), envio: "dentro_da_janela" }, { ...msg("n3", "Privada"), envio: "resposta_privada" }, msg("n4", "Auto")],
      [
        { de: "n2", porta: "saida", para: "n3" },
        { de: "n3", porta: "saida", para: "n4" },
      ],
    );
    const { p, chamadas } = portas();
    await executar(f, estadoInicial(f, { origem: "comentario_publicacao" }), p);
    expect(chamadas).toEqual(["dm:dentro_da_janela:Oi", "dm:resposta_privada:Privada", "dm:dentro_da_janela:Auto"]);
  });
});
