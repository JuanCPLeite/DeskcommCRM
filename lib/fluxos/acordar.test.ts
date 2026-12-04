import { describe, expect, it } from "vitest";

import { acordarEsperas } from "./acordar";
import { bancoFalso } from "./banco-falso.test-util";
import { abrirExecucao, gravarEstado, type ExecucaoParada } from "./store";

const AGORA = new Date("2026-11-28T16:00:00.000Z");

async function esperando(b: ReturnType<typeof bancoFalso>, org: string, chave: string, esperaPor: "tempo" | "resposta" | "clique", acordarEm: Date | null) {
  const a = await abrirExecucao(b.db, org, {
    fluxoId: "f1",
    fluxoVersao: 1,
    contactId: "c1",
    contaId: "ig-1",
    eventoChave: chave,
    noAtual: "n1",
    contexto: {},
  });
  await gravarEstado(b.db, org, a.id!, { estado: "esperando", noAtual: "n1", esperaPor, acordarEm, historico: [], contexto: {} });
  return a.id!;
}

function deps(b: ReturnType<typeof bancoFalso>, paradas: string[] = []) {
  const acordadas: { id: string; porta: string }[] = [];
  return {
    acordadas,
    d: {
      db: b.db,
      agora: () => AGORA,
      limite: 50,
      orcamentoMs: 10_000,
      encerrarTravadas: async () => 0,
      orgsParadas: async () => paradas,
      acordar: async (e: ExecucaoParada, porta: "saida" | "tempo_esgotado") => void acordadas.push({ id: e.id, porta }),
    },
  };
}

describe("acordarEsperas (o cron)", () => {
  it("espera por TEMPO vencida acorda pela `saida`; a que ainda não venceu fica quieta", async () => {
    const b = bancoFalso();
    const vencida = await esperando(b, "org-A", "c:1", "tempo", new Date("2026-11-28T15:59:00.000Z"));
    await esperando(b, "org-A", "c:2", "tempo", new Date("2026-11-28T16:30:00.000Z"));
    const { d, acordadas } = deps(b);
    const r = await acordarEsperas(d);
    expect(acordadas).toEqual([{ id: vencida, porta: "saida" }]);
    expect(r).toMatchObject({ vencidas: 1, acordadas: 1, puladas: 0 });
  });

  it("espera por RESPOSTA ou por CLIQUE com prazo vencido sai por `tempo_esgotado`", async () => {
    const b = bancoFalso();
    const a = await esperando(b, "org-A", "c:1", "resposta", new Date("2026-11-28T15:00:00.000Z"));
    const c = await esperando(b, "org-A", "c:2", "clique", new Date("2026-11-28T15:00:00.000Z"));
    const { d, acordadas } = deps(b);
    await acordarEsperas(d);
    expect(acordadas).toEqual(expect.arrayContaining([{ id: a, porta: "tempo_esgotado" }, { id: c, porta: "tempo_esgotado" }]));
  });

  it("espera SEM prazo (clique sem limite) nunca é acordada pelo cron", async () => {
    const b = bancoFalso();
    await esperando(b, "org-A", "c:1", "clique", null);
    const { d, acordadas } = deps(b);
    await acordarEsperas(d);
    expect(acordadas).toEqual([]);
  });

  it("organização parada não é acordada e NÃO tira a vez das outras (a consulta já a exclui)", async () => {
    const b = bancoFalso();
    await esperando(b, "org-parada", "c:1", "tempo", new Date("2026-11-28T10:00:00.000Z"));
    const boa = await esperando(b, "org-boa", "c:2", "tempo", new Date("2026-11-28T15:00:00.000Z"));
    const { d, acordadas } = deps(b, ["org-parada"]);
    const r = await acordarEsperas({ ...d, limite: 1 });
    expect(acordadas).toEqual([{ id: boa, porta: "saida" }]);
    expect(r.vencidas).toBe(1);
  });

  it("para quando o orçamento de tempo acaba: o resto fica para a próxima rodada", async () => {
    const b = bancoFalso();
    await esperando(b, "org-A", "c:1", "tempo", new Date("2026-11-28T15:00:00.000Z"));
    await esperando(b, "org-A", "c:2", "tempo", new Date("2026-11-28T15:01:00.000Z"));
    const { d, acordadas } = deps(b);
    const r = await acordarEsperas({ ...d, orcamentoMs: 0 });
    expect(acordadas).toEqual([]);
    expect(r.interrompida).toBe(true);
  });

  it("uma execução que falha ao acordar não impede as outras", async () => {
    const b = bancoFalso();
    await esperando(b, "org-A", "c:1", "tempo", new Date("2026-11-28T15:00:00.000Z"));
    const segunda = await esperando(b, "org-A", "c:2", "tempo", new Date("2026-11-28T15:01:00.000Z"));
    const { d, acordadas } = deps(b);
    let n = 0;
    const r = await acordarEsperas({
      ...d,
      acordar: async (e, porta) => {
        if (n++ === 0) throw new Error("boom");
        acordadas.push({ id: e.id, porta });
      },
    });
    expect(acordadas).toEqual([{ id: segunda, porta: "saida" }]);
    expect(r.falhas).toBe(1);
  });

  it("encerra as execuções travadas na mesma rodada e informa quantas", async () => {
    const b = bancoFalso();
    const { d } = deps(b);
    const r = await acordarEsperas({ ...d, encerrarTravadas: async () => 2 });
    expect(r.travadas).toBe(2);
  });
});
