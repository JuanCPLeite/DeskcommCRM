// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api/types";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api/client", () => ({ apiClient: api }));

import { CampoDeTextoComVariaveis, ContextoDeVariaveis } from "./CampoDeTextoComVariaveis";
import { SeletorDeCampo } from "./SeletorDeExistentes";
import { SeletorDeVariavel } from "./SeletorDeVariavel";

let definicoes: { key: string; label: string }[];

function comProvider(ui: React.ReactNode, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return { qc, ...render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>) };
}

beforeEach(() => {
  definicoes = [{ key: "cpf", label: "CPF" }];
  api.get.mockReset().mockImplementation(async () => ({ data: { definicoes } }));
  api.post.mockReset();
});
afterEach(cleanup);

describe("SeletorDeVariavel", () => {
  const abrir = () => fireEvent.click(screen.getByRole("button", { name: "Inserir variável" }));

  it("abre com os quatro grupos, nesta ordem", async () => {
    comProvider(<SeletorDeVariavel onEscolher={() => undefined} variaveisDoFluxo={[]} />);
    abrir();
    await screen.findByRole("group", { name: "Campos do contato" });
    const nomes = screen.getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(nomes).toEqual(["Do sistema", "Campos do contato", "Só neste fluxo", "Respostas de URL"]);
  });

  it("escolher um campo do contato devolve {{campo.chave}}; o do sistema não repete var.* nem n3.*", async () => {
    const onEscolher = vi.fn();
    comProvider(<SeletorDeVariavel onEscolher={onEscolher} variaveisDoFluxo={[]} />);
    abrir();
    const campos = await screen.findByRole("group", { name: "Campos do contato" });
    await within(campos).findByText("{{campo.cpf}}");
    const sistema = screen.getByRole("group", { name: "Do sistema" });
    expect(within(sistema).getByText("{{nome}}")).toBeTruthy();
    expect(within(sistema).queryByText("{{var.nome}}")).toBeNull();
    expect(within(sistema).queryByText("{{n3.campo}}")).toBeNull();
    expect(within(sistema).queryByText("{{campo.chave}}")).toBeNull();
    fireEvent.click(within(campos).getByText("{{campo.cpf}}"));
    expect(onEscolher).toHaveBeenCalledWith("{{campo.cpf}}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("var.total só aparece se alguma ação a define; resposta de URL pelo id do passo", async () => {
    const { unmount } = comProvider(<SeletorDeVariavel onEscolher={() => undefined} variaveisDoFluxo={[]} />);
    abrir();
    await screen.findByText("{{campo.cpf}}");
    expect(screen.queryByText("{{var.total}}")).toBeNull();
    unmount();
    const onEscolher = vi.fn();
    comProvider(<SeletorDeVariavel onEscolher={onEscolher} variaveisDoFluxo={["total"]} respostasDeUrl={[{ id: "n7", rotulo: "POST https://x.com" }]} />);
    abrir();
    fireEvent.click(await screen.findByText("{{var.total}}"));
    expect(onEscolher).toHaveBeenCalledWith("{{var.total}}");
    abrir();
    fireEvent.click(await screen.findByText("{{n7.campo}}"));
    expect(onEscolher).toHaveBeenLastCalledWith("{{n7.campo}}");
  });

  it("fecha pela cortina e por Esc, sem ouvir o documento", async () => {
    const espiao = vi.spyOn(document, "addEventListener");
    comProvider(<SeletorDeVariavel onEscolher={() => undefined} variaveisDoFluxo={[]} />);
    abrir();
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByTestId("cortina-da-variavel"));
    expect(screen.queryByRole("dialog")).toBeNull();
    abrir();
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    const tipos = espiao.mock.calls.map((c) => c[0]);
    expect(tipos).not.toContain("pointerdown");
    expect(tipos).not.toContain("mousedown");
    espiao.mockRestore();
  });
});

describe("CampoDeTextoComVariaveis", () => {
  function Controlado({ inicial, multilinha = false }: { inicial: string; multilinha?: boolean }) {
    const [v, setV] = useState(inicial);
    return (
      <ContextoDeVariaveis.Provider value={{ variaveis: [], respostasDeUrl: [] }}>
        <CampoDeTextoComVariaveis valor={v} onChange={setV} multilinha={multilinha} aria-label="Texto" />
      </ContextoDeVariaveis.Provider>
    );
  }

  it.each([false, true])("insere no cursor, no meio do texto, e deixa o cursor depois do token (multilinha=%s)", async (multilinha) => {
    comProvider(<Controlado inicial="abcdef" multilinha={multilinha} />);
    const campo = screen.getByLabelText("Texto") as HTMLInputElement;
    campo.focus();
    campo.setSelectionRange(3, 3);
    fireEvent.click(screen.getByRole("button", { name: "Inserir variável" }));
    fireEvent.click(await screen.findByText("{{campo.cpf}}"));
    await waitFor(() => expect(campo.value).toBe("abc{{campo.cpf}}def"));
    await waitFor(() => expect(campo.selectionStart).toBe(3 + "{{campo.cpf}}".length));
    expect(campo.selectionEnd).toBe(3 + "{{campo.cpf}}".length);
  });

  it("troca o trecho selecionado pelo token", async () => {
    comProvider(<Controlado inicial="oi XXX tchau" />);
    const campo = screen.getByLabelText("Texto") as HTMLInputElement;
    campo.focus();
    campo.setSelectionRange(3, 6);
    fireEvent.click(screen.getByRole("button", { name: "Inserir variável" }));
    fireEvent.click(await screen.findByText("{{nome}}"));
    await waitFor(() => expect(campo.value).toBe("oi {{nome}} tchau"));
  });

  it("não passa do limite de caracteres do campo", async () => {
    const onChange = vi.fn();
    comProvider(<CampoDeTextoComVariaveis valor="abc" maxLength={8} onChange={onChange} aria-label="Texto" />);
    fireEvent.click(screen.getByRole("button", { name: "Inserir variável" }));
    fireEvent.click(await screen.findByText("{{campo.cpf}}"));
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe("SeletorDeCampo: Criar «x»", () => {
  async function criarCampo(texto: string, qc?: QueryClient, onChange = vi.fn()) {
    const ctx = comProvider(<SeletorDeCampo valor="" onChange={onChange} />, qc);
    fireEvent.click(screen.getByRole("button", { name: "Campo do contato" }));
    await screen.findByRole("option", { name: /CPF/ });
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: texto } });
    fireEvent.click(screen.getByText(/Criar/));
    return { onChange, ...ctx };
  }

  it("cria a definição (chave sugerida, tipo texto), invalida a lista e só então escolhe", async () => {
    api.post.mockImplementation(async () => {
      definicoes = [...definicoes, { key: "data_de_nascimento", label: "Data de nascimento" }];
      return { data: { definicao: {} } };
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidar = vi.spyOn(qc, "invalidateQueries");
    const { onChange } = await criarCampo("Data de nascimento", qc);
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("data_de_nascimento"));
    expect(api.post).toHaveBeenCalledWith("/api/v1/contact-fields", { key: "data_de_nascimento", label: "Data de nascimento", type: "text" });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: ["contact-fields"] });
    await waitFor(() => expect(api.get.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it("o campo criado aparece no seletor de variável sem recarregar a página", async () => {
    api.post.mockImplementation(async () => {
      definicoes = [...definicoes, { key: "plano", label: "Plano" }];
      return { data: {} };
    });
    const ctx = comProvider(
      <>
        <SeletorDeCampo valor="" onChange={() => undefined} />
        <SeletorDeVariavel onEscolher={() => undefined} variaveisDoFluxo={[]} />
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Campo do contato" }));
    await screen.findByRole("option", { name: /CPF/ });
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "Plano" } });
    fireEvent.click(screen.getByText(/Criar/));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    fireEvent.click(screen.getByRole("button", { name: "Inserir variável" }));
    await screen.findByText("{{campo.plano}}");
    ctx.unmount();
  });

  it("409 (a chave já existe): escolhe a existente, sem mensagem de erro", async () => {
    api.post.mockRejectedValue(new ApiError(409, "custom_field_key_taken", undefined, "r1", "Já existe"));
    const { onChange } = await criarCampo("Cpf novo");
    await waitFor(() => expect(onChange).toHaveBeenCalledWith("cpf_novo"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("falha: mostra a mensagem e NÃO escolhe nada", async () => {
    api.post.mockRejectedValue(new ApiError(500, "internal_error", undefined, "r2", "boom"));
    const { onChange } = await criarCampo("Renda");
    const alerta = await screen.findByRole("alert");
    expect(alerta.textContent).toContain("Não foi possível criar o campo");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("sem permissão (403): diz quem pode criar", async () => {
    api.post.mockRejectedValue(new ApiError(403, "forbidden", undefined, "r3", "no"));
    const { onChange } = await criarCampo("Renda");
    expect((await screen.findByRole("alert")).textContent).toContain("gerente ou administrador");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("nome sem letra nem número: não chama a API nem escolhe", async () => {
    const { onChange } = await criarCampo("???");
    expect((await screen.findByRole("alert")).textContent).toContain("ao menos uma letra");
    expect(api.post).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });
});
