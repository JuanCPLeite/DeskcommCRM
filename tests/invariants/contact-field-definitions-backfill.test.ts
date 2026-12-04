/**
 * O BACKFILL da migration 9629: os campos de CONTATO que viviam em
 * `crm_pipelines.settings.fields` são copiados UMA vez para `contact_field_definitions`.
 *
 *  - chave repetida entre funis: o funil mais antigo vence;
 *  - `position` densa (0, 1, 2…) na ordem funil mais antigo → posição dentro do funil;
 *  - item sem `key` ou sem `label` de texto, e item de escopo `negocio`, são pulados;
 *  - `settings` JSON `null` (ou sem `fields`) não derruba nada;
 *  - rodar de novo é no-op: o campo que a pessoa apagou NÃO ressuscita (o apêndice do
 *    baseline reaplica a migration a cada update).
 *
 * A tabela é derrubada DENTRO da transação do teste (rollback no fim) para que a migration a
 * recrie e dispare o backfill — o que ela só faz quando a tabela é nova. As asserções olham só
 * as organizações criadas aqui: o backfill varre todos os funis do banco.
 *
 * Roda só no CI e em `pnpm test:db` (precisa de Postgres).
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

const MIGRATION = readFileSync("supabase/migrations/20261203120000_9629_contact_field_definitions.sql", "utf8");

const pool = new pg.Pool({
  connectionString: `postgresql://postgres:postgres@127.0.0.1:${process.env.TEST_DB_PORT ?? 54329}/postgres`,
  max: 3,
});
afterAll(() => pool.end());

let db: pg.PoolClient;
let orgA: string, orgB: string;

const campo = (key: string, label: string, escopo: "contato" | "negocio" = "contato") => ({
  key,
  label,
  type: "text",
  escopo,
});

async function funil(org: string, nome: string, criadoEm: string, settings: unknown) {
  await db.query(
    "insert into crm_pipelines(organization_id,name,slug,settings,created_at) values($1,$2,$3,$4::jsonb,$5::timestamptz)",
    [org, nome, `${nome}-${randomUUID().slice(0, 8)}`, JSON.stringify(settings), criadoEm],
  );
}

const lerDoOrg = async (org: string) =>
  (
    await db.query<{ key: string; position: number; label: string }>(
      "select key, position, definicao->>'label' as label from contact_field_definitions where organization_id=$1 order by position",
      [org],
    )
  ).rows;

beforeEach(async () => {
  db = await pool.connect();
  await db.query("begin");
  [orgA, orgB] = [randomUUID(), randomUUID()];
  for (const id of [orgA, orgB])
    await db.query(
      "insert into organizations(id,slug,legal_name,display_name) values($1::uuid,$1::text,'Backfill','Backfill')",
      [id],
    );
  // O mais antigo primeiro de propósito invertido na inserção: a ordem vem de `created_at`, não do insert.
  await funil(orgA, "recente", "2021-01-01T00:00:00Z", {
    fields: [campo("cpf", "CPF novo"), campo("email2", "E-mail 2")],
  });
  await funil(orgA, "antigo", "2020-01-01T00:00:00Z", {
    fields: [
      campo("cpf", "CPF antigo"),
      campo("rg", "RG"),
      { key: "sem_label", type: "text", escopo: "contato" },
      { label: "Sem chave", type: "text", escopo: "contato" },
      { key: 7, label: "Chave não é texto", type: "text", escopo: "contato" },
      campo("pedido", "Pedido", "negocio"),
      "lixo",
    ],
  });
  // `settings` JSON null: o `->` devolve null e o `case` cai no array vazio.
  await funil(orgB, "nulo", "2020-01-01T00:00:00Z", null);
  // A tabela some: a migration a recria como NOVA e faz o backfill.
  await db.query("drop table public.contact_field_definitions");
});
afterEach(async () => {
  try {
    await db.query("rollback");
  } finally {
    db.release();
  }
});

describe("migration 9629: backfill de contact_field_definitions", () => {
  it("copia o escopo contato, o funil mais antigo vence a chave repetida, position densa, itens ruins pulados", async () => {
    await db.query(MIGRATION);
    expect(await lerDoOrg(orgA)).toEqual([
      { key: "cpf", position: 0, label: "CPF antigo" },
      { key: "rg", position: 1, label: "RG" },
      { key: "email2", position: 2, label: "E-mail 2" },
    ]);
  });

  it("organização com `settings` JSON null não ganha linha e não derruba a migration", async () => {
    await db.query(MIGRATION);
    expect(await lerDoOrg(orgB)).toEqual([]);
  });

  it("rodar de novo é no-op: nada duplica e o campo apagado não ressuscita", async () => {
    await db.query(MIGRATION);
    await db.query("delete from contact_field_definitions where organization_id=$1 and key='rg'", [orgA]);
    await db.query(MIGRATION);
    expect((await lerDoOrg(orgA)).map((d) => d.key)).toEqual(["cpf", "email2"]);
  });
});
