/**
 * FLUXOS (migration 9517) — ISOLAMENTO ENTRE ORGANIZAÇÕES E REGRAS DO BANCO, NO POSTGRES DE VERDADE.
 *
 * `fluxos` guarda o grafo; `fluxo_execucoes` guarda cada passagem de uma pessoa por ele. O que fica provado:
 *
 *   - quem é da organização A lê e grava os fluxos e as execuções da A, e NÃO enxerga os da B;
 *   - quem é da A não consegue inserir linha com `organization_id` da B (a RLS recusa);
 *   - o mesmo comentário (`evento_chave`) no mesmo fluxo só entra UMA vez (a Meta reentrega o webhook);
 *   - a mesma chave em OUTRO fluxo entra;
 *   - fluxo ativo sem publicado é recusado pelo banco.
 */
import { beforeAll, describe, expect, it } from "vitest";

import { sql } from "./gov-helpers";

const ORG_A = "f10a0000-0000-4000-8000-000000000001";
const ORG_B = "f10a0000-0000-4000-8000-000000000002";
const USER_A = "f10a0000-1111-4000-8000-000000000001";
const FLUXO_A = "f10a0000-2222-4000-8000-000000000001";
const FLUXO_A2 = "f10a0000-2222-4000-8000-000000000002";
const FLUXO_B = "f10a0000-2222-4000-8000-000000000003";
const CONTATO_A = "f10a0000-3333-4000-8000-000000000001";
const CONTATO_B = "f10a0000-3333-4000-8000-000000000002";

const comoA = (corpo: string) => `
  set role authenticated;
  select set_config('request.jwt.claims', '{"sub":"${USER_A}"}', false);
  ${corpo}
`;

beforeAll(() => {
  sql(`
    insert into auth.users (id, email) values ('${USER_A}', 'fluxos-a@invariant.test') on conflict do nothing;
    insert into public.organizations (id, slug, legal_name, display_name) values
      ('${ORG_A}', 'fluxos-a', 'Fluxos A', 'Fluxos A'),
      ('${ORG_B}', 'fluxos-b', 'Fluxos B', 'Fluxos B')
      on conflict do nothing;
    insert into public.user_organizations (user_id, organization_id, role, accepted_at)
      values ('${USER_A}', '${ORG_A}', 'manager', now()) on conflict do nothing;
    insert into public.contacts (id, organization_id, name) values
      ('${CONTATO_A}', '${ORG_A}', 'Contato A'),
      ('${CONTATO_B}', '${ORG_B}', 'Contato B') on conflict do nothing;
    insert into public.fluxos (id, organization_id, nome) values
      ('${FLUXO_A}', '${ORG_A}', 'Fluxo A'),
      ('${FLUXO_A2}', '${ORG_A}', 'Fluxo A2'),
      ('${FLUXO_B}', '${ORG_B}', 'Fluxo B') on conflict do nothing;
    insert into public.fluxo_execucoes (organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, evento_chave)
      values ('${ORG_B}', '${FLUXO_B}', 1, '${CONTATO_B}', 'ig-b', 'comment:b1') on conflict do nothing;
  `);
});

describe("fluxos e fluxo_execucoes: isolamento entre organizações", () => {
  it("quem é da A vê os fluxos da A e nenhum da B", () => {
    const ids = sql(comoA(`select id from public.fluxos where id in ('${FLUXO_A}', '${FLUXO_B}') order by id;`));
    expect(ids.trim().split("\n").filter(Boolean)).toEqual([FLUXO_A]);
  });

  it("quem é da A não vê a execução da B", () => {
    const n = sql(comoA(`select count(*) from public.fluxo_execucoes where organization_id = '${ORG_B}';`));
    expect(Number(n.trim().split("\n").pop())).toBe(0);
  });

  it("quem é da A não grava fluxo na organização B", () => {
    expect(() =>
      sql(comoA(`insert into public.fluxos (organization_id, nome) values ('${ORG_B}', 'invasor');`)),
    ).toThrow(/row-level security/i);
  });

  it("quem é da A grava execução na A", () => {
    const r = sql(
      comoA(`
        insert into public.fluxo_execucoes (organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, evento_chave)
        values ('${ORG_A}', '${FLUXO_A}', 1, '${CONTATO_A}', 'ig-a', 'comment:a1') returning evento_chave;
      `),
    );
    expect(r).toContain("comment:a1");
  });
});

describe("fluxo_execucoes: um evento, uma execução", () => {
  it("o mesmo evento_chave no mesmo fluxo é recusado (23505)", () => {
    expect(() =>
      sql(`
        insert into public.fluxo_execucoes (organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, evento_chave)
        values ('${ORG_A}', '${FLUXO_A}', 1, '${CONTATO_A}', 'ig-a', 'comment:a1');
      `),
    ).toThrow(/uq_fluxo_execucoes_evento|duplicate key/i);
  });

  it("a mesma chave em OUTRO fluxo da organização entra", () => {
    const r = sql(`
      insert into public.fluxo_execucoes (organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, evento_chave)
      values ('${ORG_A}', '${FLUXO_A2}', 1, '${CONTATO_A}', 'ig-a', 'comment:a1') returning id;
    `);
    expect(r.trim().length).toBeGreaterThan(0);
  });

  it("estado fora do vocabulário é recusado", () => {
    expect(() =>
      sql(`
        insert into public.fluxo_execucoes (organization_id, fluxo_id, fluxo_versao, contact_id, social_account_id, evento_chave, estado)
        values ('${ORG_A}', '${FLUXO_A}', 1, '${CONTATO_A}', 'ig-a', 'comment:a2', 'dormindo');
      `),
    ).toThrow(/fluxo_execucoes_estado_check/);
  });
});

describe("fluxos: ativo exige publicado", () => {
  it("ativar fluxo sem publicado é recusado pelo banco", () => {
    expect(() => sql(`update public.fluxos set ativo = true where id = '${FLUXO_A}';`)).toThrow(/fluxos_ativo_exige_publicado/);
  });

  it("com publicado, ativa", () => {
    const r = sql(`
      update public.fluxos set publicado = '{"versao":1}'::jsonb, versao = 1, ativo = true
      where id = '${FLUXO_A2}' returning ativo;
    `);
    expect(r).toContain("t");
  });
});
