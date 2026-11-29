import { describe, expect, it } from "vitest";

import { bancoFalso } from "./banco-falso.test-util";
import {
  abrirExecucao,
  arquivar,
  assumirExecucao,
  contarPorNo,
  reabrirParaRepetir,
  listarExecucoes,
  encerrarTravadas,
  contextoDoJson,
  contextoParaJson,
  criarFluxo,
  definirAtivo,
  execucaoEsperando,
  execucoesParaAcordar,
  gravarEstado,
  lerFluxoDaOrg,
  listarAtivosDaConta,
  publicar,
  salvarRascunho,
} from "./store";

const ORG = "org-A";
const OUTRA = "org-B";

const VALIDO = {
  versao: 1,
  nome: "Molde",
  gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["molde"], modo: "contem", conta: null }],
  nos: [{ id: "n1", tipo: "etiquetar", etiqueta: "x" }],
  ligacoes: [{ de: "g1", porta: "saida", para: "n1" }],
};

const SOLTO = { ...VALIDO, ligacoes: [] };

async function fluxoCriado(b: ReturnType<typeof bancoFalso>, rascunho: unknown = VALIDO, org = ORG) {
  const { id } = await criarFluxo(b.db, org, "user-1", "Molde", rascunho);
  return id;
}

describe("criar, ler e salvar o rascunho", () => {
  it("cria em rascunho, inativo e sem versão", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    const l = await lerFluxoDaOrg(b.db, ORG, id);
    expect(l).toMatchObject({ id, nome: "Molde", ativo: false, versao: 0, publicado: null });
  });

  it("salvar o rascunho NÃO mexe no publicado nem na versão", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    await publicar(b.db, ORG, id);
    await salvarRascunho(b.db, ORG, id, { ...VALIDO, nome: "Outro" });
    const l = await lerFluxoDaOrg(b.db, ORG, id);
    expect(l!.versao).toBe(1);
    expect((l!.publicado as { nome: string }).nome).toBe("Molde");
    expect((l!.rascunho as { nome: string }).nome).toBe("Outro");
  });

  it("organização de fora não lê o fluxo", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    expect(await lerFluxoDaOrg(b.db, OUTRA, id)).toBeNull();
  });
});

describe("publicar", () => {
  it("valida o grafo, sobe a versão e copia o rascunho", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    expect(await publicar(b.db, ORG, id)).toEqual({ ok: true, versao: 1 });
    expect(await publicar(b.db, ORG, id)).toEqual({ ok: true, versao: 2 });
  });

  it("recusa grafo inválido listando os problemas, sem subir a versão", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b, SOLTO);
    const r = await publicar(b.db, ORG, id);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.problemas.join(" ")).toMatch(/gatilho.*sem passo/);
    expect((await lerFluxoDaOrg(b.db, ORG, id))!.versao).toBe(0);
  });

  it("recusa JSON que nem é um fluxo", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b, { qualquer: "coisa" });
    expect((await publicar(b.db, ORG, id)).ok).toBe(false);
  });

  it("fluxo de outra organização: não publica", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    expect((await publicar(b.db, OUTRA, id)).ok).toBe(false);
  });
});

describe("ativar e arquivar", () => {
  it("ativar exige publicado", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    expect(await definirAtivo(b.db, ORG, id, true)).toBe("sem_publicado");
    await publicar(b.db, ORG, id);
    expect(await definirAtivo(b.db, ORG, id, true)).toBe("ok");
    expect((await lerFluxoDaOrg(b.db, ORG, id))!.ativo).toBe(true);
  });

  it("arquivar desativa e some da lista de ativos", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    await arquivar(b.db, ORG, id);
    expect(await listarAtivosDaConta(b.db, ORG, "ig-1")).toEqual([]);
  });
});

describe("listarAtivosDaConta", () => {
  it("devolve só os ativos da organização, na ordem de criação, com os gatilhos da conta", async () => {
    const b = bancoFalso();
    const a = await fluxoCriado(b);
    const c = await fluxoCriado(b, {
      ...VALIDO,
      nome: "Só da conta 2",
      gatilhos: [{ id: "g1", tipo: "comentario", palavras: ["x"], modo: "contem", conta: "ig-2" }],
    });
    const de_fora = await fluxoCriado(b, VALIDO, OUTRA);
    for (const [id, org] of [[a, ORG], [c, ORG], [de_fora, OUTRA]] as const) {
      await publicar(b.db, org, id);
      await definirAtivo(b.db, org, id, true);
    }
    const lista = await listarAtivosDaConta(b.db, ORG, "ig-1");
    expect(lista.map((x) => x.id)).toEqual([a]);
    expect(lista[0]!.versao).toBe(1);
    const dois = await listarAtivosDaConta(b.db, ORG, "ig-2");
    expect(dois.map((x) => x.id)).toEqual([a, c]);
  });

  it("fluxo ativo com publicado corrompido é pulado, não derruba os outros", async () => {
    const b = bancoFalso();
    const bom = await fluxoCriado(b);
    await publicar(b.db, ORG, bom);
    await definirAtivo(b.db, ORG, bom, true);
    b.tabelas.fluxos!.push({ id: "ruim", organization_id: ORG, nome: "Ruim", ativo: true, archived_at: null, versao: 1, publicado: { lixo: 1 }, created_at: "2099-01-01" });
    expect((await listarAtivosDaConta(b.db, ORG, "ig-1")).map((x) => x.id)).toEqual([bom]);
  });
});

const EXEC = {
  fluxoId: "f1",
  fluxoVersao: 1,
  contactId: "c1",
  contaId: "ig-1",
  eventoChave: "comment:123",
  noAtual: "n1",
  contexto: contextoParaJson({
    origem: "comentario_reel",
    palavra: "molde",
    primeiraVez: true,
    etiquetas: new Set(["a"]),
    nome: "Maria",
    usuario: "maria",
    hora: 10,
  }),
};

describe("abrirExecucao (idempotente pelo evento)", () => {
  it("a segunda entrega do MESMO comentário não cria outra execução", async () => {
    const b = bancoFalso();
    const a = await abrirExecucao(b.db, ORG, EXEC);
    const c = await abrirExecucao(b.db, ORG, EXEC);
    expect(a.criada).toBe(true);
    expect(c).toEqual({ criada: false, id: null });
    expect(b.tabelas.fluxo_execucoes).toHaveLength(1);
  });

  it("outro comentário no mesmo fluxo abre outra execução", async () => {
    const b = bancoFalso();
    await abrirExecucao(b.db, ORG, EXEC);
    expect((await abrirExecucao(b.db, ORG, { ...EXEC, eventoChave: "comment:456" })).criada).toBe(true);
  });

  it("erro do banco que não é duplicata sobe (não vira 'já existia')", async () => {
    const b = bancoFalso();
    b.falharProxima("fluxo_execucoes", "XX000");
    await expect(abrirExecucao(b.db, ORG, EXEC)).rejects.toThrow(/XX000/);
  });
});

describe("contexto de ida e volta", () => {
  it("o que identifica a pessoa (nome, @, etiquetas) NÃO é gravado: volta do contato vivo, não da execução", () => {
    const json = contextoParaJson({ ...contextoDoJson(EXEC.contexto), nome: "Maria", usuario: "maria", etiquetas: new Set(["vip"]), palavra: "molde" });
    expect(JSON.stringify(json)).not.toMatch(/Maria|maria|vip/);
    const volta = contextoDoJson(JSON.parse(JSON.stringify(json)));
    expect(volta).toMatchObject({ palavra: "molde", origem: "comentario_reel", nome: null, usuario: null });
    expect([...volta.etiquetas]).toEqual([]);
  });
});

describe("esperas", () => {
  it("gravarEstado põe a execução para esperar e o cron a encontra quando vence", async () => {
    const b = bancoFalso();
    const { id } = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, id!, {
      estado: "esperando",
      noAtual: "e1",
      esperaPor: "tempo",
      acordarEm: new Date("2026-11-28T16:00:00.000Z"),
      historico: [],
      contexto: EXEC.contexto,
    });
    expect(await execucoesParaAcordar(b.db, new Date("2026-11-28T15:59:00.000Z"), 10)).toEqual([]);
    const vencidas = await execucoesParaAcordar(b.db, new Date("2026-11-28T16:00:01.000Z"), 10);
    expect(vencidas.map((x) => x.id)).toEqual([id]);
    expect(vencidas[0]).toMatchObject({ organizationId: ORG, noAtual: "e1", esperaPor: "tempo" });
  });

  it("execucaoEsperando acha a parada daquele contato naquela conta, e só ela", async () => {
    const b = bancoFalso();
    const { id } = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, id!, { estado: "esperando", noAtual: "n2", esperaPor: "clique", acordarEm: null, historico: [], contexto: EXEC.contexto });
    expect((await execucaoEsperando(b.db, ORG, "c1", "ig-1"))!.id).toBe(id);
    expect(await execucaoEsperando(b.db, ORG, "outro-contato", "ig-1")).toBeNull();
    expect(await execucaoEsperando(b.db, ORG, "c1", "ig-2")).toBeNull();
    expect(await execucaoEsperando(b.db, OUTRA, "c1", "ig-1")).toBeNull();
  });
});

describe("toda consulta leva o filtro de organização (menos a do cron, que varre as organizações de propósito)", () => {
  it("nenhuma consulta do store roda sem organization_id", async () => {
    const b = bancoFalso();
    const id = await fluxoCriado(b);
    await lerFluxoDaOrg(b.db, ORG, id);
    await salvarRascunho(b.db, ORG, id, VALIDO);
    await publicar(b.db, ORG, id);
    await definirAtivo(b.db, ORG, id, true);
    await listarAtivosDaConta(b.db, ORG, "ig-1");
    const ex = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, ex.id!, { estado: "concluida", noAtual: null, esperaPor: null, acordarEm: null, historico: [], contexto: EXEC.contexto });
    await execucaoEsperando(b.db, ORG, "c1", "ig-1");
    await arquivar(b.db, ORG, id);
    const semOrg = b.consultas.filter((c) => c.op !== "insert" && !c.filtros.some((f) => f.col === "organization_id"));
    expect(semOrg).toEqual([]);
  });
});

describe("assumirExecucao (duas entregas ao mesmo tempo não retomam a mesma execução duas vezes)", () => {
  it("só a primeira chamada assume a execução que está esperando", async () => {
    const b = bancoFalso();
    const { id } = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, id!, { estado: "esperando", noAtual: "n2", esperaPor: "clique", acordarEm: null, historico: [], contexto: EXEC.contexto });
    expect(await assumirExecucao(b.db, ORG, id!)).toBe(true);
    expect(await assumirExecucao(b.db, ORG, id!)).toBe(false);
    expect(b.tabelas.fluxo_execucoes![0]!.estado).toBe("rodando");
  });

  it("execução que não está esperando (ou de outra organização) não é assumida", async () => {
    const b = bancoFalso();
    const { id } = await abrirExecucao(b.db, ORG, EXEC);
    expect(await assumirExecucao(b.db, ORG, id!)).toBe(false);
    await gravarEstado(b.db, ORG, id!, { estado: "esperando", noAtual: "n2", esperaPor: "tempo", acordarEm: null, historico: [], contexto: EXEC.contexto });
    expect(await assumirExecucao(b.db, OUTRA, id!)).toBe(false);
  });
});

describe("encerrarTravadas (a execução que caiu no meio não fica 'rodando' para sempre)", () => {
  it("encerra como falhou, com o motivo, só a que está rodando há mais que o limite", async () => {
    const b = bancoFalso();
    const velha = await abrirExecucao(b.db, ORG, EXEC);
    const nova = await abrirExecucao(b.db, ORG, { ...EXEC, eventoChave: "comment:2" });
    const espera = await abrirExecucao(b.db, ORG, { ...EXEC, eventoChave: "comment:3" });
    await gravarEstado(b.db, ORG, espera.id!, { estado: "esperando", noAtual: "n1", esperaPor: "tempo", acordarEm: null, historico: [], contexto: EXEC.contexto });
    const linhas = b.tabelas.fluxo_execucoes!;
    linhas.find((l) => l.id === velha.id)!.updated_at = "2026-11-28T14:00:00.000Z";
    linhas.find((l) => l.id === nova.id)!.updated_at = "2026-11-28T15:55:00.000Z";
    linhas.find((l) => l.id === espera.id)!.updated_at = "2026-11-28T10:00:00.000Z";
    const n = await encerrarTravadas(b.db, new Date("2026-11-28T16:00:00.000Z"), 10);
    expect(n).toBe(1);
    expect(linhas.find((l) => l.id === velha.id)).toMatchObject({ estado: "falhou", motivo: "interrompida" });
    expect(linhas.find((l) => l.id === nova.id)!.estado).toBe("rodando");
    expect(linhas.find((l) => l.id === espera.id)!.estado).toBe("esperando");
  });
});

describe("contarPorNo (o contador de cada node)", () => {
  const h = (no: string, estado: "feito" | "falhou" | "esperando") => ({ no, tipo: "etiquetar" as const, estado, em: "x" });
  it("conta quem passou (feito), quem falhou e quem está parado ali agora", () => {
    const c = contarPorNo([
      { estado: "concluida", noAtual: null, historico: [h("n1", "feito"), h("n2", "feito")] },
      { estado: "falhou", noAtual: "n2", historico: [h("n1", "feito"), h("n2", "falhou")] },
      { estado: "esperando", noAtual: "n3", historico: [h("n1", "feito"), h("n3", "esperando")] },
    ]);
    expect(c.n1).toEqual({ passaram: 3, esperando: 0, falhas: 0 });
    expect(c.n2).toEqual({ passaram: 1, esperando: 0, falhas: 1 });
    expect(c.n3).toEqual({ passaram: 0, esperando: 1, falhas: 0 });
  });
  it("histórico que não é lista (linha antiga) não quebra", () => {
    expect(contarPorNo([{ estado: "concluida", noAtual: null, historico: null as never }])).toEqual({});
  });
});

describe("reabrirParaRepetir (tentar de novo depois do ajuste)", () => {
  it("só uma execução FALHADA do fluxo e da organização reabre; vira esperando e devolve o nó em que parou", async () => {
    const b = bancoFalso();
    const a = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, a.id!, { estado: "falhou", noAtual: "n2", esperaPor: null, acordarEm: null, historico: [], contexto: EXEC.contexto, motivo: "fora_da_janela" });
    expect(await reabrirParaRepetir(b.db, OUTRA, "f1", a.id!)).toBeNull();
    expect(await reabrirParaRepetir(b.db, ORG, "outro-fluxo", a.id!)).toBeNull();
    const r = await reabrirParaRepetir(b.db, ORG, "f1", a.id!);
    expect(r).toMatchObject({ id: a.id, noAtual: "n2" });
    expect(b.tabelas.fluxo_execucoes![0]).toMatchObject({ estado: "esperando", motivo: null });
    expect(await reabrirParaRepetir(b.db, ORG, "f1", a.id!)).toBeNull();
  });
});

describe("listarExecucoes traz o caminho e o nome da pessoa", () => {
  it("devolve o histórico e o nome do contato, só da organização", async () => {
    const b = bancoFalso({ contacts: [{ id: "c1", organization_id: ORG, name: "Maria", display_name: "@maria" }, { id: "c1", organization_id: OUTRA, name: "Intrusa", display_name: null }] });
    const a = await abrirExecucao(b.db, ORG, EXEC);
    await gravarEstado(b.db, ORG, a.id!, { estado: "concluida", noAtual: null, esperaPor: null, acordarEm: null, historico: [{ no: "n1", tipo: "etiquetar", estado: "feito", em: "x" }], contexto: EXEC.contexto });
    const l = await listarExecucoes(b.db, ORG, "f1", 10);
    expect(l[0]).toMatchObject({ contatoNome: "Maria", historico: [expect.objectContaining({ no: "n1" })] });
  });
});
