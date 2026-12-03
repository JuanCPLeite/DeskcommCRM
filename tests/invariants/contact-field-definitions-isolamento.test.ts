/**
 * As definições de campo do contato são GLOBAIS por organização
 * (`contact_field_definitions`) e isoladas por tenant: quem é de A não lê nem grava em B,
 * `viewer` lê mas não escreve, e a chave é única dentro da organização.
 *
 * Roda só no CI e em `pnpm test:db` (precisa de Postgres).
 */
import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeEach, afterEach, describe, expect, it } from "vitest";

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
afterAll(() => pool.end());

let db: pg.PoolClient;
let orgA: string, orgB: string, gerenteA: string, leitorA: string;

const definicao = (key: string) => JSON.stringify({ key, label: key.toUpperCase(), type: "text" });

beforeEach(async () => {
  db = await pool.connect();
  await db.query("begin");
  [orgA, orgB, gerenteA, leitorA] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  for (const id of [orgA, orgB])
    await db.query(
      "insert into organizations(id,slug,legal_name,display_name) values($1::uuid,$1::text,'Campos','Campos')",
      [id],
    );
  for (const id of [gerenteA, leitorA])
    await db.query("insert into auth.users(id,email) values($1,$2)", [id, `qa-${id}@invariant.test`]);
  await db.query(
    "insert into user_organizations(organization_id,user_id,role,accepted_at) values($1,$2,'manager',now()),($1,$3,'viewer',now())",
    [orgA, gerenteA, leitorA],
  );
  // Como o servidor (service role / dono): um `cpf` em cada tenant.
  for (const org of [orgA, orgB])
    await db.query(
      "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'cpf',0,$2::jsonb)",
      [org, definicao("cpf")],
    );
});
afterEach(async () => {
  try {
    await db.query("rollback");
  } finally {
    db.release();
  }
});

async function comoUsuario(id: string) {
  await db.query("select set_config('request.jwt.claims',$1,true)", [JSON.stringify({ sub: id })]);
  await db.query("set local role authenticated");
}

describe("contact_field_definitions: isolamento por tenant", () => {
  it("o usuário do tenant A lê só o `cpf` de A", async () => {
    await comoUsuario(gerenteA);
    const r = await db.query("select organization_id, key from contact_field_definitions");
    expect(r.rows).toEqual([{ organization_id: orgA, key: "cpf" }]);
  });

  it("inserir com o organization_id de B é recusado", async () => {
    await comoUsuario(gerenteA);
    await db.query("savepoint s");
    await expect(
      db.query(
        "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'rg',1,$2::jsonb)",
        [orgB, definicao("rg")],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await db.query("rollback to savepoint s");
  });

  it("manager escreve na própria organização", async () => {
    await comoUsuario(gerenteA);
    const r = await db.query(
      "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'rg',1,$2::jsonb) returning key",
      [orgA, definicao("rg")],
    );
    expect(r.rowCount).toBe(1);
  });

  it("viewer lê, mas não escreve", async () => {
    await comoUsuario(leitorA);
    const lidos = await db.query("select key from contact_field_definitions");
    expect(lidos.rows).toEqual([{ key: "cpf" }]);
    await db.query("savepoint s");
    await expect(
      db.query(
        "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'rg',1,$2::jsonb)",
        [orgA, definicao("rg")],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await db.query("rollback to savepoint s");
    const alterados = await db.query(
      "update contact_field_definitions set position=9 where organization_id=$1 returning id",
      [orgA],
    );
    expect(alterados.rowCount).toBe(0);
  });

  it("anon não alcança a tabela", async () => {
    await db.query("set local role anon");
    await expect(db.query("select 1 from contact_field_definitions")).rejects.toMatchObject({
      code: "42501",
    });
  });
});

describe("contact_field_definitions: contrato da linha", () => {
  it("a segunda `cpf` do mesmo tenant é recusada com 23505", async () => {
    await expect(
      db.query(
        "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'cpf',5,$2::jsonb)",
        [orgA, definicao("cpf")],
      ),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("definicao->>'key' diferente da coluna `key` é recusada (23514)", async () => {
    await expect(
      db.query(
        "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'rg',1,$2::jsonb)",
        [orgA, definicao("outra")],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });

  it("escopo diferente de 'contato' é recusado (23514); ausente vale contato", async () => {
    await expect(
      db.query(
        "insert into contact_field_definitions(organization_id,key,position,definicao) values($1,'rg',1,$2::jsonb)",
        [orgA, JSON.stringify({ key: "rg", label: "RG", type: "text", escopo: "negocio" })],
      ),
    ).rejects.toMatchObject({ code: "23514" });
  });
});
