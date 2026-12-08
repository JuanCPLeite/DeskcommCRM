import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A FAIXA PRETA EMBAIXO DA INBOX (08/12/2026).
 *
 * O `<aside>` da ficha do contato rola (`overflow-y-auto`), mas era
 * `position: static`. O `sr-only` das peças de dentro — o `<p>` da barra de
 * etapas, por exemplo — é `position: absolute`, e o bloco de contenção dele é o
 * ancestral POSICIONADO mais próximo: a grade da Inbox, que está FORA do corte
 * do painel. O texto escapava do `overflow`, caía na altura da ficha rolada
 * (medido: y≈944 numa grade de 785px) e esticava a rolagem do `<main>` em
 * 436px: a página rolava e sobrava uma faixa preta abaixo da conversa.
 *
 * O teste é de fonte porque o jsdom não faz layout: não há como medir o
 * estouro aqui. O que ele vigia é a CAUSA — o painel que rola tem de ser o
 * bloco de contenção do que é absoluto dentro dele.
 */
describe("CRMSidePanel — contêiner que rola é o bloco de contenção", () => {
  const fonte = readFileSync(join(__dirname, "CRMSidePanel.tsx"), "utf8");

  it("o <aside> que rola é `relative`", () => {
    const aside = fonte.match(/<aside\s+className="([^"]*overflow-y-auto[^"]*)"/);
    expect(aside, "o <aside> com overflow-y-auto sumiu — atualize este teste").not.toBeNull();
    const classes = (aside?.[1] ?? "").split(/\s+/);
    expect(classes).toContain("relative");
  });
});
