// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { EscolhaDoPasso } from "./EscolhaDoPasso";

describe("EscolhaDoPasso", () => {
  it("fecha a lista ao clicar fora, sem escolher nada", () => {
    const onEscolher = vi.fn();
    render(
      <EscolhaDoPasso onEscolher={onEscolher}>
        <button type="button">mais</button>
      </EscolhaDoPasso>,
    );
    fireEvent.click(screen.getByText("mais"));
    expect(screen.getByTestId("escolha-do-passo")).toBeTruthy();
    fireEvent.click(screen.getByTestId("cortina-da-escolha"));
    expect(screen.queryByTestId("escolha-do-passo")).toBeNull();
    expect(onEscolher).not.toHaveBeenCalled();
  });
});
