import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * AS CREDENCIAIS DO APP META SOCIAL (Instagram/Facebook) DA INSTALAÇÃO.
 *
 * Mesmas três propriedades de `app-da-meta-credencial-do-banco.test.ts`, para o
 * app do canal DIRETO: banco primeiro; `.env` como piso de rollback; e o par
 * (chave secreta + token de verificação) sai INTEIRO de uma fonte só — a chave
 * de um app com o token de outro faz o handshake passar e toda entrega morrer
 * em 401. Os dois identificadores (app e configuração do login) são públicos e
 * resolvem campo a campo.
 */

const ORIGINAL = { ...process.env };

type Linha = {
  app_id: string | null;
  login_config_id: string | null;
  app_secret_encrypted: string | null;
  verify_token_encrypted: string | null;
};

let linhaDoBanco: Linha | null = null;
let linhaDaVaga2: Linha | null = null;
let idsLidos: unknown[] = [];
let erroDaLeitura: { code: string; message: string } | null = null;
let estoura: Error | null = null;
let leituras = 0;
let decifrado: Record<string, string | null> = {};

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => ({
        eq: (_coluna: string, id: unknown) => ({
          abortSignal: () => ({
            maybeSingle: async () => {
              leituras += 1;
              idsLidos.push(id);
              if (estoura) throw estoura;
              return { data: id === 2 ? linhaDaVaga2 : linhaDoBanco, error: erroDaLeitura };
            },
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/webhooks/secrets", () => ({
  decryptWebhookSecret: async (_admin: unknown, cifrado: string) => decifrado[cifrado] ?? null,
}));

const NO_ENV = {
  META_SOCIAL_APP_ID: "app-do-env",
  META_SOCIAL_LOGIN_CONFIG_ID: "config-do-env",
  META_SOCIAL_APP_SECRET: "segredo-do-env",
  META_SOCIAL_VERIFY_TOKEN: "token-do-env",
};

const SEM_ENV = {
  META_SOCIAL_APP_ID: undefined,
  META_SOCIAL_LOGIN_CONFIG_ID: undefined,
  META_SOCIAL_APP_SECRET: undefined,
  META_SOCIAL_VERIFY_TOKEN: undefined,
};

async function importarComEnv(vars: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(vars)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  const mod = await import("@/lib/channels/meta-social/app");
  // O memo mora no `globalThis`: `resetModules` não o limpa.
  mod.invalidarAppSocialDaMeta();
  return mod;
}

const LINHA_CHEIA: Linha = {
  app_id: "app-do-banco",
  login_config_id: "config-do-banco",
  app_secret_encrypted: "\\xSEGREDO",
  verify_token_encrypted: "\\xTOKEN",
};

beforeEach(() => {
  linhaDoBanco = null;
  linhaDaVaga2 = null;
  idsLidos = [];
  erroDaLeitura = null;
  estoura = null;
  leituras = 0;
  decifrado = { "\\xSEGREDO": "segredo-do-banco", "\\xTOKEN": "token-do-banco" };
});

afterEach(() => {
  process.env = { ...ORIGINAL };
});

describe("appSocialDaMeta — precedência", () => {
  it("o banco vence o .env, nos quatro campos", async () => {
    linhaDoBanco = LINHA_CHEIA;
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    expect(await appSocialDaMeta()).toEqual({
      appId: "app-do-banco",
      loginConfigId: "config-do-banco",
      appSecret: "segredo-do-banco",
      verifyToken: "token-do-banco",
    });
  });

  it("sem linha no banco, vale o .env", async () => {
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    expect(await appSocialDaMeta()).toEqual({
      appId: "app-do-env",
      loginConfigId: "config-do-env",
      appSecret: "segredo-do-env",
      verifyToken: "token-do-env",
    });
  });

  it("instalação sem nada configurado devolve tudo nulo, sem lançar", async () => {
    const { appSocialDaMeta } = await importarComEnv(SEM_ENV);
    expect(await appSocialDaMeta()).toEqual({
      appId: null,
      loginConfigId: null,
      appSecret: null,
      verifyToken: null,
    });
  });

  it("vazio ou só espaços no .env é ausente", async () => {
    const { appSocialDaMeta } = await importarComEnv({ ...NO_ENV, META_SOCIAL_APP_SECRET: "   ", META_SOCIAL_APP_ID: "" });
    const r = await appSocialDaMeta();
    expect(r.appSecret).toBeNull();
    expect(r.appId).toBeNull();
  });

  it("os identificadores públicos resolvem campo a campo (banco só com o ID do app)", async () => {
    linhaDoBanco = { ...LINHA_CHEIA, login_config_id: null, app_secret_encrypted: null, verify_token_encrypted: null };
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    const r = await appSocialDaMeta();
    expect(r.appId).toBe("app-do-banco");
    expect(r.loginConfigId).toBe("config-do-env");
  });
});

describe("appSocialDaMeta — o par de segredos não se mistura", () => {
  it("só a chave no banco (sem token): cai INTEIRO para o .env", async () => {
    linhaDoBanco = { ...LINHA_CHEIA, verify_token_encrypted: null };
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    const r = await appSocialDaMeta();
    expect(r.appSecret).toBe("segredo-do-env");
    expect(r.verifyToken).toBe("token-do-env");
  });

  it("o par do banco que não decifra (chave mestra trocada): cai inteiro para o .env", async () => {
    linhaDoBanco = LINHA_CHEIA;
    decifrado = {};
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    const r = await appSocialDaMeta();
    expect(r.appSecret).toBe("segredo-do-env");
    expect(r.verifyToken).toBe("token-do-env");
  });
});

describe("appSocialDaMeta — nunca lança (é chamada a cada entrega da Meta)", () => {
  it("erro devolvido pelo banco (tabela ausente) → vale o .env", async () => {
    erroDaLeitura = { code: "42P01", message: "relation does not exist" };
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    expect((await appSocialDaMeta()).appSecret).toBe("segredo-do-env");
  });

  it("leitura que estoura → vale o .env", async () => {
    estoura = new Error("rede caiu");
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    expect((await appSocialDaMeta()).appSecret).toBe("segredo-do-env");
  });
});

describe("appSocialDaMeta — memo", () => {
  it("duas chamadas seguidas consultam o banco uma vez; invalidar força nova leitura", async () => {
    linhaDoBanco = LINHA_CHEIA;
    const { appSocialDaMeta, invalidarAppSocialDaMeta } = await importarComEnv(SEM_ENV);
    await appSocialDaMeta();
    await appSocialDaMeta();
    expect(leituras).toBe(1);
    invalidarAppSocialDaMeta();
    await appSocialDaMeta();
    expect(leituras).toBe(2);
  });
});

describe("duas vagas de app (1 em uso, 2 de teste do login novo)", () => {
  const LINHA_2: Linha = { app_id: "app-2", login_config_id: "config-2", app_secret_encrypted: "\\xSEGREDO2", verify_token_encrypted: "\\xTOKEN2" };

  beforeEach(() => {
    decifrado = { ...decifrado, "\\xSEGREDO2": "segredo-2", "\\xTOKEN2": "token-2" };
  });

  it("sem argumento é a vaga 1: lê o id 1 e nada muda para quem não usa a vaga 2", async () => {
    linhaDoBanco = LINHA_CHEIA;
    linhaDaVaga2 = LINHA_2;
    const { appSocialDaMeta } = await importarComEnv(SEM_ENV);
    expect((await appSocialDaMeta()).appId).toBe("app-do-banco");
    expect(idsLidos).toEqual([1]);
  });

  it("a vaga 2 lê o id 2 e traz as credenciais dela", async () => {
    linhaDoBanco = LINHA_CHEIA;
    linhaDaVaga2 = LINHA_2;
    const { appSocialDaMeta } = await importarComEnv(SEM_ENV);
    expect(await appSocialDaMeta(2)).toEqual({ appId: "app-2", loginConfigId: "config-2", appSecret: "segredo-2", verifyToken: "token-2" });
    expect(idsLidos).toEqual([2]);
  });

  it("a vaga 2 NUNCA herda o .env: ele descreve o app 1", async () => {
    linhaDaVaga2 = null;
    const { appSocialDaMeta } = await importarComEnv(NO_ENV);
    expect(await appSocialDaMeta(2)).toEqual({ appId: null, loginConfigId: null, appSecret: null, verifyToken: null });
    expect((await appSocialDaMeta(1)).appId).toBe("app-do-env");
  });

  it("o memo é por vaga: ler uma não devolve a outra, e invalidar limpa as duas", async () => {
    linhaDoBanco = LINHA_CHEIA;
    linhaDaVaga2 = LINHA_2;
    const { appSocialDaMeta, invalidarAppSocialDaMeta } = await importarComEnv(SEM_ENV);
    expect((await appSocialDaMeta(1)).appId).toBe("app-do-banco");
    expect((await appSocialDaMeta(2)).appId).toBe("app-2");
    await appSocialDaMeta(1);
    await appSocialDaMeta(2);
    expect(leituras).toBe(2);
    invalidarAppSocialDaMeta();
    await appSocialDaMeta(1);
    await appSocialDaMeta(2);
    expect(leituras).toBe(4);
  });

  it("appsSociaisDaMeta traz o app 1 sempre e o 2 só quando alguma credencial dele existe", async () => {
    linhaDoBanco = LINHA_CHEIA;
    const { appsSociaisDaMeta } = await importarComEnv(SEM_ENV);
    expect((await appsSociaisDaMeta()).map((a) => a.vaga)).toEqual([1]);
    linhaDaVaga2 = LINHA_2;
    const outra = await importarComEnv(SEM_ENV);
    expect((await outra.appsSociaisDaMeta()).map((a) => a.vaga)).toEqual([1, 2]);
  });

  it("vagaDoTexto: só '2' é a vaga 2; qualquer outra coisa é a vaga 1", async () => {
    const { vagaDoTexto } = await importarComEnv(SEM_ENV);
    expect([vagaDoTexto("2"), vagaDoTexto(2), vagaDoTexto("1"), vagaDoTexto(undefined), vagaDoTexto("x")]).toEqual([2, 2, 1, 1, 1]);
  });
});
