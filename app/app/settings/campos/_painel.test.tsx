/**
 * A tela Configurações › Campos: lista, cria (com chave sugerida), mostra a recusa
 * de chave repetida, exclui com confirmação e não dá controle de escrita a quem
 * só lê.
 */
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { ApiError } from "@/lib/api/types";

import { PainelDeCampos } from "./_painel";

const { api } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

vi.mock("@/lib/api/client", () => ({ apiClient: api }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const DEFINICOES = [
  { key: "cpf", label: "CPF", type: "text", escopo: "contato" },
  { key: "convenio", label: "Convênio", type: "select", escopo: "contato", options: [{ value: "a", label: "A" }] },
];

function montar(podeEscrever = true) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PainelDeCampos podeEscrever={podeEscrever} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockResolvedValue({ data: { definicoes: DEFINICOES } });
});

describe("PainelDeCampos", () => {
  it("lista rótulo, chave e tipo de cada campo", async () => {
    montar();
    expect(await screen.findByText("Convênio")).toBeInTheDocument();
    expect(screen.getByText("convenio")).toBeInTheDocument();
    expect(screen.getByText("Lista de opções")).toBeInTheDocument();
    expect(screen.getByText("cpf")).toBeInTheDocument();
  });

  it("digitar o rótulo sugere a chave", async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getByRole("button", { name: "Novo campo" }));
    const rotulo = screen.getByLabelText("Nome do campo");
    await user.type(rotulo, "CPF");
    expect(screen.getByLabelText("Chave")).toHaveValue("cpf");
    await user.clear(rotulo);
    await user.type(rotulo, "Código do cliente");
    expect(screen.getByLabelText("Chave")).toHaveValue("codigo_do_cliente");
  });

  it("cria o campo pela API e atualiza a lista", async () => {
    const user = userEvent.setup();
    api.post.mockResolvedValue({ data: { definicao: { key: "rg", label: "RG", type: "text" } } });
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getByRole("button", { name: "Novo campo" }));
    await user.type(screen.getByLabelText("Nome do campo"), "RG");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith(
        "/api/v1/contact-fields",
        expect.objectContaining({ key: "rg", label: "RG", type: "text" }),
      ),
    );
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("chave repetida (409) mostra a mensagem", async () => {
    const user = userEvent.setup();
    api.post.mockRejectedValue(
      new ApiError(409, "custom_field_key_taken", undefined, "r1", "Já existe um campo do contato com essa chave."),
    );
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getByRole("button", { name: "Novo campo" }));
    await user.type(screen.getByLabelText("Nome do campo"), "CPF");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Já existe um campo do contato com essa chave.");
  });

  it("padrão que não é regex válida é recusado antes de enviar", async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getByRole("button", { name: "Novo campo" }));
    await user.type(screen.getByLabelText("Nome do campo"), "Placa");
    await user.type(screen.getByLabelText("Padrão (expressão regular)"), "^(");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O padrão não é uma expressão regular válida.");
    expect(api.post).not.toHaveBeenCalled();
  });

  it("excluir pede confirmação e só então chama DELETE", async () => {
    const user = userEvent.setup();
    api.delete.mockResolvedValue({ data: { excluido: true } });
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getAllByRole("button", { name: "Excluir" })[0]!);
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.getByText(/os valores já gravados nos contatos ficam guardados/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirmar" }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/api/v1/contact-fields/cpf"));
  });

  it("quem só lê vê a lista e nenhum controle de escrita", async () => {
    montar(false);
    expect(await screen.findByText("Convênio")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Novo campo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
  });
});
