import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { bancoFalso } from "@/lib/fluxos/banco-falso.test-util";

import { despacharUltimaDm } from "./fluxos-ligacao";

const ORG = "org-A";
const agora = Date.now();
const msg = (id: string, extra: Record<string, unknown> = {}) => ({
  id, organization_id: ORG, contact_id: "c1", direction: "inbound", conversation_id: "cv1", channel_session_id: "s1",
  created_at: new Date(agora - 30_000).toISOString(), ...extra,
});

function comEventos(tabelas: Record<string, Record<string, unknown>[]>) {
  const b = bancoFalso(tabelas);
  const eventos: Record<string, unknown>[] = [];
  const db = new Proxy(b.db, {
    get: (alvo, prop) => (prop === "rpc" ? async (_n: string, args: Record<string, unknown>) => (eventos.push(args), { error: null }) : (alvo as never)[prop as never]),
  }) as SupabaseClient;
  return { db, eventos };
}

describe("despacharUltimaDm: a vez volta ao agente", () => {
  it("acorda o agente para a DM de agora, com o mesmo evento da ingestão", async () => {
    const { db, eventos } = comEventos({ messages: [msg("m1")] });
    await despacharUltimaDm(db, ORG, "c1");
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ p_event_type: "ai_agent.dispatch_requested", p_entity_id: "m1", p_payload: expect.objectContaining({ inbound_message_id: "m1", contact_id: "c1" }) });
  });

  it("DM antiga (já atendida ou fora da hora), de outra pessoa ou outra organização não é despachada", async () => {
    const { db, eventos } = comEventos({
      messages: [msg("velha", { created_at: new Date(agora - 10 * 60_000).toISOString() }), msg("outra-pessoa", { contact_id: "c2" }), msg("outra-org", { organization_id: "org-B" }), msg("saida", { direction: "outbound" })],
    });
    await despacharUltimaDm(db, ORG, "c1");
    expect(eventos).toHaveLength(0);
  });

  it("nunca lança", async () => {
    const quebrado = { from: () => { throw new Error("banco fora"); } } as unknown as SupabaseClient;
    await expect(despacharUltimaDm(quebrado, ORG, "c1")).resolves.toBeUndefined();
  });
});
