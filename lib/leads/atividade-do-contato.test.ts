import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { LeadCandidate } from "@/lib/leads/active-lead";

import { negocioParaAtividade, registrarAtividadeDoContato } from "./atividade-do-contato";

const ORG = "org-A";
const lead = (id: string, status: LeadCandidate["status"], quando: string, pipeline = "p1"): LeadCandidate => ({
  id,
  organization_id: ORG,
  pipeline_id: pipeline,
  status,
  last_activity_at: quando,
  created_at: quando,
  via: "principal",
});

describe("negocioParaAtividade: em qual negócio a linha cai", () => {
  it("sem negócio nenhum não há onde escrever", () => {
    expect(negocioParaAtividade([])).toEqual({ leadId: null });
  });

  it("um aberto é o negócio da pessoa", () => {
    expect(negocioParaAtividade([lead("a", "open", "2026-11-01")])).toEqual({ leadId: "a", via: "aberto" });
  });

  it("vários abertos, um mais recente: a regra decide", () => {
    const r = negocioParaAtividade([lead("a", "open", "2026-11-01", "p1"), lead("b", "open", "2026-11-20", "p2")]);
    expect(r).toEqual({ leadId: "b", via: "aberto" });
  });

  it("empate no mesmo instante: a regra recusa adivinhar e a linha vai para um deles (a timeline do contato soma todos)", () => {
    const r = negocioParaAtividade([lead("a", "open", "2026-11-20", "p1"), lead("b", "open", "2026-11-20", "p2")]);
    expect(r).toMatchObject({ via: "aberto_mais_recente" });
  });

  it("só fechados: o mais recente, ganho ou perdido", () => {
    const r = negocioParaAtividade([lead("a", "lost", "2026-10-01"), lead("b", "won", "2026-11-01")]);
    expect(r).toEqual({ leadId: "b", via: "ultimo_negocio" });
  });
});

function dbFalso(leads: LeadCandidate[], insercaoFalha = false) {
  const inseridas: Record<string, unknown>[] = [];
  const eventos: Record<string, unknown>[] = [];
  const db = {
    from(tabela: string) {
      if (tabela === "crm_leads") {
        const q: Record<string, unknown> = {};
        q.select = () => q;
        q.eq = () => q;
        q.then = (ok: (v: unknown) => unknown) => ok({ data: leads, error: null });
        return q;
      }
      return {
        insert: async (linha: Record<string, unknown>) => {
          if (insercaoFalha) return { error: { code: "23503", message: "fk" } };
          inseridas.push(linha);
          return { error: null };
        },
      };
    },
    rpc: async (_n: string, args: Record<string, unknown>) => {
      eventos.push(args);
      return { error: null };
    },
  } as unknown as SupabaseClient;
  return { db, inseridas, eventos };
}

const base = { organizationId: ORG, contactId: "c1", type: "tag_added" as const, reason: 'Etiqueta "x" adicionada', sourceModule: "fluxos", sourceId: "e1" };

describe("registrarAtividadeDoContato", () => {
  it("automação grava como 'rule' (Automação na tela), no negócio aberto", async () => {
    const f = dbFalso([lead("a", "open", "2026-11-01")]);
    const r = await registrarAtividadeDoContato(f.db, { ...base, ator: { tipo: "automacao" } });
    expect(r.gravada).toBe(true);
    expect(f.inseridas[0]).toMatchObject({ lead_id: "a", contact_id: "c1", actor_kind: "rule", organization_id: ORG, type: "tag_added" });
  });

  it("pessoa assina com o próprio id", async () => {
    const f = dbFalso([lead("a", "open", "2026-11-01")]);
    await registrarAtividadeDoContato(f.db, { ...base, ator: { tipo: "pessoa", userId: "u1" } });
    expect(f.inseridas[0]).toMatchObject({ actor_kind: "user", performed_by_user_id: "u1" });
  });

  it("contato sem negócio: não grava e deixa o aviso auditável no event_log", async () => {
    const f = dbFalso([]);
    const r = await registrarAtividadeDoContato(f.db, { ...base, ator: { tipo: "automacao" } });
    expect(r.gravada).toBe(false);
    expect(f.inseridas).toHaveLength(0);
    expect(f.eventos[0]).toMatchObject({ p_event_type: "agent.activity_unrouted", p_entity_id: "c1" });
  });

  it("falha ao gravar nunca lança", async () => {
    const f = dbFalso([lead("a", "open", "2026-11-01")], true);
    await expect(registrarAtividadeDoContato(f.db, { ...base, ator: { tipo: "automacao" } })).resolves.toEqual({ gravada: false });
  });
});
