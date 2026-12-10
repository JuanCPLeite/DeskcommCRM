import { describe, expect, it } from "vitest";

import { canalDaConexao, nomeDaConexao } from "./RotuloDeConexao";

const t = (s: string) => s;

describe("rótulo de conexão", () => {
  it("número de WhatsApp (waha ou oficial) leva o ícone do WhatsApp", () => {
    expect(canalDaConexao({ provider: "waha", display_name: "Comercial" })).toBe("whatsapp");
    expect(canalDaConexao({ provider: "meta_cloud", display_name: null })).toBe("whatsapp");
  });
  it("rede social diz a rede no começo do nome", () => {
    expect(canalDaConexao({ provider: "meta_social", display_name: "Instagram · loja" })).toBe("instagram");
    expect(canalDaConexao({ provider: "meta_social", display_name: "Facebook · loja" })).toBe("facebook");
  });
  it("o nome da rede social perde o prefixo; o de WhatsApp fica como está", () => {
    const base = { phone_number: null, waha_session_name: null };
    expect(nomeDaConexao({ ...base, provider: "meta_social", display_name: "Instagram · @americo" }, t)).toBe("@americo");
    expect(nomeDaConexao({ ...base, provider: "waha", display_name: "Instagram Vendas" }, t)).toBe("Instagram Vendas");
  });
});
