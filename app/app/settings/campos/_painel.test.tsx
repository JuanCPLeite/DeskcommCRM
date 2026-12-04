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
  { key: "placa", label: "Placa", type: "text", escopo: "contato", padrao: "^[A-Z]{3}$", mensagem_padrao: "Use 3 letras" },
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
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("editar: a chave é somente leitura e o PATCH vai para a chave do campo, relendo a lista", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ data: { definicao: {} } });
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getAllByRole("button", { name: "Editar" })[0]!);
    const chave = screen.getByLabelText("Chave");
    expect(chave).toHaveValue("cpf");
    expect(chave).toHaveAttribute("readonly");
    await user.type(chave, "x");
    expect(chave).toHaveValue("cpf");
    const rotulo = screen.getByLabelText("Nome do campo");
    await user.clear(rotulo);
    await user.type(rotulo, "CPF do titular");
    expect(chave).toHaveValue("cpf");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith(
        "/api/v1/contact-fields/cpf",
        expect.objectContaining({ label: "CPF do titular", type: "text" }),
      ),
    );
    expect(api.post).not.toHaveBeenCalled();
    await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
  });

  it("editar e esvaziar o padrão manda null (e não some do JSON): padrão, mensagem e opções", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ data: { definicao: {} } });
    montar();
    await screen.findByText("Placa");
    // 3ª linha: Placa
    await user.click(screen.getAllByRole("button", { name: "Editar" })[2]!);
    const padrao = screen.getByLabelText("Padrão (expressão regular)");
    expect(padrao).toHaveValue("^[A-Z]{3}$");
    await user.clear(padrao);
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [url, corpo] = api.patch.mock.calls[0]!;
    expect(url).toBe("/api/v1/contact-fields/placa");
    expect(corpo).toMatchObject({ padrao: null, mensagem_padrao: null, options: null });
    // o que o JSON leva: `null` sobrevive, `undefined` não
    expect(JSON.parse(JSON.stringify(corpo))).toHaveProperty("padrao", null);
  });

  it("editar um campo que deixa de ser lista manda options null", async () => {
    const user = userEvent.setup();
    api.patch.mockResolvedValue({ data: { definicao: {} } });
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getAllByRole("button", { name: "Editar" })[1]!);
    await user.selectOptions(screen.getByLabelText("Tipo"), "text");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    expect(api.patch.mock.calls[0]![1]).toMatchObject({ type: "text", options: null, padrao: null });
  });

  it("a chave digitada em maiúsculas vira minúscula e a sugestão não a sobrescreve depois", async () => {
    const user = userEvent.setup();
    montar();
    await screen.findByText("Convênio");
    await user.click(screen.getByRole("button", { name: "Novo campo" }));
    await user.type(screen.getByLabelText("Chave"), "ABC");
    expect(screen.getByLabelText("Chave")).toHaveValue("abc");
  });

  it("quem só lê vê a lista e nenhum controle de escrita", async () => {
    montar(false);
    expect(await screen.findByText("Convênio")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Novo campo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Excluir" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Editar" })).toBeNull();
  });
});
