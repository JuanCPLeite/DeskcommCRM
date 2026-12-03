/**
 * ONDE SE CRIA CAMPO DO CONTATO (#4744) — a ficha diz, em vez de calar.
 *
 * Quem acabou de instalar abria "Novo contato" ou "Editar contato" procurando
 * onde acrescentar um campo e não achava nada: a caixa "Campos personalizados"
 * só existia quando já havia campo, e o lugar de criar (o funil padrão, em
 * Etapas do funil) não aparece na barra lateral. Hoje o campo do contato tem
 * tela própria (Configurações › Campos) e a leitura é a fonte única
 * (`useCamposDoContato`). Aqui se mede, nas duas janelas:
 *
 *   • gerente ou acima, leitura concluída e nenhum campo → a dica aparece, com o
 *     link para Configurações › Campos em outra aba;
 *   • a dica NÃO aparece quando a resposta seria falsa ou inútil: a leitura ainda
 *     não terminou (ou nem é feita, como na edição pela lista de contatos), o
 *     papel não consegue criar campo, ou já existe campo (a caixa de sempre);
 *   • em espanhol, a frase inteira sai em espanhol.
 */
import { createElement, type ReactElement } from "react";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { EditContactDialog } from "@/components/contacts/EditContactDialog";
import { NewContactDialog } from "@/components/contacts/NewContactDialog";
import type { CustomFieldDef } from "@/components/contacts/CustomFieldsEditor";
import { IdiomaProvider } from "@/lib/i18n/IdiomaProvider";
import type { Contact } from "@/lib/types/contacts";

const { org, leitura } = vi.hoisted(() => ({
  org: { role: "admin" as string },
  /** O que `useCamposDoContato` devolve: `isSuccess: false` = a leitura ainda corre. */
  leitura: { data: [] as unknown[], isSuccess: false },
}));

vi.mock("@/hooks/auth/AuthProvider", () => ({
  useActiveOrg: () => ({ orgId: "22222222-2222-4222-8222-222222222222", country: null, role: org.role }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/hooks/contacts/useUpdateContact", () => ({
  useUpdateContact: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/contacts/useCreateContact", () => ({
  useCreateContact: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/tags/useDefinirCorDaEtiqueta", () => ({
  useDefinirCorDaEtiqueta: () => ({ definirCor: vi.fn(async () => true) }),
}));
vi.mock("@/hooks/contacts/useContactTagVocabulary", () => ({
  useContactTagVocabulary: () => ({ data: [], isError: false }),
}));
vi.mock("@/hooks/contacts/useCamposDoContato", () => ({
  useCamposDoContato: () => ({ data: leitura.data, isSuccess: leitura.isSuccess }),
}));

const CAMPO_DO_CONTATO: CustomFieldDef = {
  key: "convenio",
  label: "Convênio",
  type: "text",
  escopo: "contato",
} as CustomFieldDef;

/** A frase inteira como quem administra lê. */
const DICA_PT = "Você pode criar campos do contato em Configurações › Campos. Abrir Configurações › Campos em outra aba";
const DICA_ES = "Puedes crear campos del contacto en Configuración › Campos. Abrir Configuración › Campos en otra pestaña";

const contato = {
  id: "33333333-3333-4333-8333-333333333333",
  organization_id: "22222222-2222-4222-8222-222222222222",
  name: "Ana",
  email: null,
  phone_number: null,
  birthdate: null,
  tags: [],
  custom_fields: {},
} as unknown as Contact;

function noIdioma(locale: "pt-BR" | "es", tela: ReactElement) {
  return render(createElement(IdiomaProvider, { locale, children: tela }));
}

function edicao(
  props: Partial<Parameters<typeof EditContactDialog>[0]> = {},
  locale: "pt-BR" | "es" = "pt-BR",
) {
  return noIdioma(
    locale,
    <EditContactDialog
      contact={contato}
      open
      onOpenChange={vi.fn()}
      customFieldDefs={[]}
      camposLidos
      {...props}
    />,
  );
}

function cadastro(locale: "pt-BR" | "es" = "pt-BR") {
  return noIdioma(locale, <NewContactDialog open onOpenChange={vi.fn()} />);
}

function leituraConcluida(campos: CustomFieldDef[] = []) {
  leitura.data = campos;
  leitura.isSuccess = true;
}

const dica = () => screen.queryByTestId("como-criar-campos-do-contato");

beforeEach(() => {
  org.role = "admin";
  leitura.data = [];
  leitura.isSuccess = false;
});

describe("Editar contato (a ficha)", () => {
  it("gerente, leitura concluída e nenhum campo: diz onde criar, com link em outra aba", () => {
    edicao();
    expect(dica()).toHaveTextContent(DICA_PT, { normalizeWhitespace: true });
    const link = screen.getByTestId("link-criar-campos-do-contato");
    expect(link).toHaveAttribute("href", "/app/settings/campos");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("em espanhol, a frase inteira sai em espanhol", () => {
    edicao({}, "es");
    expect(dica()).toHaveTextContent(DICA_ES, { normalizeWhitespace: true });
  });

  it("sem a leitura concluída (a lista de contatos, ou a leitura em curso) não afirma que falta campo", () => {
    edicao({ camposLidos: false });
    expect(dica()).toBeNull();
  });

  it("gerente vê a dica; atendente não: criar campo é de quem gerencia", () => {
    org.role = "agent";
    edicao();
    expect(dica()).toBeNull();
  });

  it("com campo do contato, a caixa de sempre e nenhuma dica", () => {
    edicao({ customFieldDefs: [CAMPO_DO_CONTATO] });
    expect(dica()).toBeNull();
    expect(screen.getByText("Campos definidos no funil padrão da organização.")).toBeInTheDocument();
  });
});

describe("Novo contato", () => {
  it("gerente, leitura concluída e nenhum campo do contato: diz onde criar", () => {
    leituraConcluida();
    org.role = "manager";
    cadastro();
    expect(dica()).toHaveTextContent(DICA_PT, { normalizeWhitespace: true });
  });

  it("enquanto a leitura não termina, nada pisca", () => {
    cadastro();
    expect(dica()).toBeNull();
  });

  it("atendente não vê a dica", () => {
    org.role = "agent";
    leituraConcluida();
    cadastro();
    expect(dica()).toBeNull();
  });

  it("com campo do contato, mostra o campo e nenhuma dica", () => {
    leituraConcluida([CAMPO_DO_CONTATO]);
    cadastro();
    expect(dica()).toBeNull();
    expect(screen.getByText("Campos personalizados")).toBeInTheDocument();
  });

  it("a dica não depende do funil: a fonte é a leitura única dos campos do contato", () => {
    leituraConcluida();
    cadastro();
    expect(dica()).toBeInTheDocument();
  });
});
