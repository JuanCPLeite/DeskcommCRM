// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SeletorDeExistentes } from "./SeletorDeExistentes";

const opcoes = [
  { valor: "vip", rotulo: "vip" },
  { valor: "lead-frio", rotulo: "lead-frio" },
];

function abrir(props: Partial<Parameters<typeof SeletorDeExistentes>[0]> = {}) {
  const onChange = vi.fn();
  render(<SeletorDeExistentes valor="" opcoes={opcoes} onChange={onChange} rotulo="Etiqueta" {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Etiqueta" }));
  return onChange;
}

describe("SeletorDeExistentes", () => {
  it("lista as existentes e escolhe uma", () => {
    const onChange = abrir();
    fireEvent.click(screen.getByRole("option", { name: "vip" }));
    expect(onChange).toHaveBeenCalledWith("vip");
  });

  it("cria uma nova no mesmo campo quando o texto não casa", () => {
    const onChange = abrir();
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "novidade" } });
    fireEvent.click(screen.getByText(/Criar/));
    expect(onChange).toHaveBeenCalledWith("novidade");
  });

  it("ao remover, só mostra o que existe: sem opção de criar", () => {
    abrir({ permitirNovo: false });
    fireEvent.change(screen.getByLabelText("Buscar"), { target: { value: "novidade" } });
    expect(screen.queryByText(/Criar/)).toBeNull();
  });
});
