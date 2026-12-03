/**
 * O portão da página Configurações › Campos: abaixo de `manager` redireciona
 * para /403 (mesmo critério da rota, que recusa escrita ali) e sem organização
 * ativa volta para /app. Nenhum dos dois chega a desenhar o painel.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { sessao } = vi.hoisted(() => ({
  sessao: { org: { role: "manager" } as { role: string } | null },
}));

class Redirecionou extends Error {
  constructor(public destino: string) {
    super(`redirect:${destino}`);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Redirecionou(destino);
  },
}));
vi.mock("@/lib/auth/server", () => ({
  requireAuth: async () => ({ id: "u1", idioma: "pt-BR" }),
  resolveActiveOrg: async () => sessao.org,
}));
vi.mock("@/components/settings/CabecalhoDaSubTela", () => ({ CabecalhoDaSubTela: () => null }));
vi.mock("./_painel", () => ({ PainelDeCampos: () => null }));

import CamposPage from "./page";

beforeEach(() => {
  sessao.org = { role: "manager" };
});

describe("página de Campos", () => {
  it.each(["viewer", "agent"])("%s é redirecionado para /403", async (role) => {
    sessao.org = { role };
    await expect(CamposPage()).rejects.toMatchObject({ destino: "/403" });
  });

  it("sem organização ativa volta para /app", async () => {
    sessao.org = null;
    await expect(CamposPage()).rejects.toMatchObject({ destino: "/app" });
  });

  it.each(["manager", "admin"])("%s abre a tela", async (role) => {
    sessao.org = { role };
    await expect(CamposPage()).resolves.toBeTruthy();
  });
});
