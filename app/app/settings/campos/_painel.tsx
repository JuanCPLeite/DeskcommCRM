"use client";

/**
 * O painel de Configurações › Campos: as definições de campo do CONTATO da
 * organização (`/api/v1/contact-fields`), a fonte que a ficha, o cadastro e o MCP
 * leem. Lista (nome, chave, tipo), cria, edita e exclui.
 *
 * ── Decisões que a tela carrega ──────────────────────────────────────────────
 *
 * - A CHAVE é a identidade e a chave dos valores em `contacts.custom_fields`:
 *   sugerida a partir do nome enquanto se cria, editável só ali, somente leitura
 *   depois. Mudar a chave deixaria os valores já gravados órfãos.
 * - EXCLUIR não apaga valor: a confirmação diz isso com todas as letras, porque
 *   "excluir" lê como "perder os dados".
 * - O PADRÃO (regex) é conferido aqui antes de enviar e a recusa sai na tela: a
 *   rota só o guarda, e a regex quebrada só denunciaria na hora de gravar contato.
 * - Quem não é gerente nem chega aqui (a página redireciona); `podeEscrever`
 *   existe para a tela nunca desenhar controle que a rota recusaria.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCamposDoContato } from "@/hooks/contacts/useCamposDoContato";
import { useT } from "@/hooks/i18n/useT";
import { apiClient } from "@/lib/api/client";
import { ApiError } from "@/lib/api/types";
import { sugerirChaveDeCampo } from "@/lib/contact-fields/sugerir-chave";
import type { CustomFieldDef } from "@/lib/schemas/settings";

type Tipo = CustomFieldDef["type"];
type Opcao = NonNullable<CustomFieldDef["options"]>[number];

/** Os 13 tipos de `customFieldSchema.type`, com o nome que a pessoa lê. */
const TIPOS: ReadonlyArray<{ valor: Tipo; nome: string }> = [
  { valor: "text", nome: "Texto curto" },
  { valor: "textarea", nome: "Texto longo" },
  { valor: "number", nome: "Número" },
  { valor: "currency", nome: "Moeda" },
  { valor: "date", nome: "Data" },
  { valor: "select", nome: "Lista de opções" },
  { valor: "multiselect", nome: "Várias opções" },
  { valor: "searchable_select", nome: "Lista com busca" },
  { valor: "boolean", nome: "Sim ou não" },
  { valor: "email", nome: "E-mail" },
  { valor: "phone", nome: "Telefone" },
  { valor: "url", nome: "Link" },
  { valor: "file", nome: "Arquivo" },
];

const TIPOS_COM_OPCOES: readonly Tipo[] = ["select", "multiselect", "searchable_select"];
const TIPOS_COM_PADRAO: readonly Tipo[] = ["text", "textarea", "email", "phone", "url"];

type Rascunho = {
  /** `null` = criando; a chave do campo = editando. */
  editando: string | null;
  label: string;
  key: string;
  chaveTocada: boolean;
  type: Tipo;
  options: Opcao[];
  padrao: string;
  mensagem_padrao: string;
};

const RASCUNHO_VAZIO: Rascunho = {
  editando: null,
  label: "",
  key: "",
  chaveTocada: false,
  type: "text",
  options: [],
  padrao: "",
  mensagem_padrao: "",
};

function rascunhoDe(def: CustomFieldDef): Rascunho {
  return {
    editando: def.key,
    label: def.label,
    key: def.key,
    chaveTocada: true,
    type: def.type,
    options: def.options ?? [],
    padrao: def.padrao ?? "",
    mensagem_padrao: def.mensagem_padrao ?? "",
  };
}

function regexValida(padrao: string): boolean {
  try {
    new RegExp(padrao);
    return true;
  } catch {
    return false;
  }
}

export function PainelDeCampos({ podeEscrever }: { podeEscrever: boolean }) {
  const t = useT();
  const queryClient = useQueryClient();
  const { data: campos = [], isSuccess } = useCamposDoContato();
  const [rascunho, setRascunho] = useState<Rascunho | null>(null);
  const [aExcluir, setAExcluir] = useState<CustomFieldDef | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const nomeDoTipo = (tipo: Tipo) => t(TIPOS.find((x) => x.valor === tipo)?.nome ?? tipo);

  function abrirNovo() {
    setAExcluir(null);
    setErro(null);
    setRascunho({ ...RASCUNHO_VAZIO });
  }

  function mudar(parcial: Partial<Rascunho>) {
    setRascunho((atual) => (atual ? { ...atual, ...parcial } : atual));
  }

  function mudarRotulo(label: string) {
    if (!rascunho) return;
    // Enquanto a chave não foi mexida à mão (e só ao criar), ela acompanha o nome.
    mudar(
      rascunho.editando === null && !rascunho.chaveTocada
        ? { label, key: sugerirChaveDeCampo(label) }
        : { label },
    );
  }

  function mudarOpcao(indice: number, parcial: Partial<Opcao>) {
    if (!rascunho) return;
    mudar({
      options: rascunho.options.map((o, i) => {
        if (i !== indice) return o;
        const proxima = { ...o, ...parcial };
        // O valor acompanha o texto enquanto os dois eram iguais (ou o valor estava vazio).
        if (parcial.label !== undefined && (o.value === "" || o.value === o.label)) {
          proxima.value = parcial.label;
        }
        return proxima;
      }),
    });
  }

  function mensagemDoErro(e: unknown): string {
    if (e instanceof ApiError) {
      if (e.code === "custom_field_key_taken") return t("Já existe um campo do contato com essa chave.");
      if (e.code === "validation_failed") {
        // A rota manda `details` como lista de { path, message }; o padrão tem frase própria.
        const detalhes = e.details as unknown;
        if (Array.isArray(detalhes) && detalhes.some((d) => (d as { path?: string })?.path === "padrao"))
          return t("O padrão não é uma expressão regular válida.");
        return t("Confira a chave, o nome e o tipo do campo.");
      }
      if (e.code === "forbidden") return t("Só um gerente ou administrador da organização pode mudar os campos.");
      if (e.code === "mfa_required") return t("Confirme o segundo fator para mudar os campos.");
      if (!e.semEnvelope && e.message && e.status < 500) return e.message;
    }
    return t("Não foi possível concluir agora. Tente de novo.");
  }

  async function salvar() {
    if (!rascunho) return;
    const criando = rascunho.editando === null;
    const padrao = rascunho.padrao.trim();
    if (padrao !== "" && !regexValida(padrao)) {
      setErro(t("O padrão não é uma expressão regular válida."));
      return;
    }
    const comOpcoes = TIPOS_COM_OPCOES.includes(rascunho.type);
    const comPadrao = TIPOS_COM_PADRAO.includes(rascunho.type);
    const opcoes = rascunho.options.filter((o) => o.value.trim() !== "" && o.label.trim() !== "");
    if (comOpcoes && opcoes.length === 0) {
      setErro(t("Informe ao menos uma opção."));
      return;
    }
    const temPadrao = comPadrao && padrao !== "";
    const mensagem = rascunho.mensagem_padrao.trim();
    const corpo = {
      label: rascunho.label.trim(),
      type: rascunho.type,
      // Criar: o que não existe não viaja. Editar: o que a pessoa esvaziou (ou o
      // tipo deixou de usar) viaja como `null` — o PATCH só substitui o que vem,
      // e `undefined` some no JSON, deixando a chave antiga na definição.
      ...(comOpcoes ? { options: opcoes } : criando ? {} : { options: null }),
      ...(temPadrao ? { padrao } : criando ? {} : { padrao: null }),
      ...(temPadrao && mensagem !== "" ? { mensagem_padrao: mensagem } : criando ? {} : { mensagem_padrao: null }),
    };
    setOcupado(true);
    setErro(null);
    try {
      if (criando) {
        await apiClient.post("/api/v1/contact-fields", { key: rascunho.key, ...corpo });
      } else {
        await apiClient.patch(`/api/v1/contact-fields/${encodeURIComponent(rascunho.editando!)}`, corpo);
      }
      await queryClient.invalidateQueries({ queryKey: ["contact-fields"] });
      toast.success(criando ? t("Campo criado.") : t("Campo atualizado."));
      setRascunho(null);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  async function excluir() {
    if (!aExcluir) return;
    setOcupado(true);
    setErro(null);
    try {
      await apiClient.delete(`/api/v1/contact-fields/${encodeURIComponent(aExcluir.key)}`);
      await queryClient.invalidateQueries({ queryKey: ["contact-fields"] });
      toast.success(t("Campo excluído."));
      setAExcluir(null);
    } catch (e) {
      setErro(mensagemDoErro(e));
    } finally {
      setOcupado(false);
    }
  }

  const salvarDesligado =
    ocupado ||
    !rascunho ||
    rascunho.label.trim() === "" ||
    rascunho.key === "" ||
    !/^[a-z][a-z0-9_]*$/.test(rascunho.key);

  return (
    <div className="flex flex-col gap-4">
      {podeEscrever && !rascunho && (
        <div>
          <Button onClick={abrirNovo}>{t("Novo campo")}</Button>
        </div>
      )}

      {isSuccess && campos.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          {t("Nenhum campo do contato ainda. Crie o primeiro para ele aparecer na ficha e no cadastro.")}
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t("Campos do contato da organização")}</caption>
              <thead className="bg-muted/50 text-left">
                <tr>
                  <th className="p-3 font-medium">{t("Nome do campo")}</th>
                  <th className="p-3 font-medium">{t("Chave")}</th>
                  <th className="p-3 font-medium">{t("Tipo")}</th>
                  {podeEscrever && <th className="p-3 font-medium">{t("Ações")}</th>}
                </tr>
              </thead>
              <tbody>
                {campos.map((campo) => (
                  <tr key={campo.key} className="border-t border-border/60">
                    <td className="p-3">{campo.label}</td>
                    <td className="p-3">
                      <code className="text-xs">{campo.key}</code>
                    </td>
                    <td className="p-3">{nomeDoTipo(campo.type)}</td>
                    {podeEscrever && (
                      <td className="flex flex-wrap gap-2 p-3">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setAExcluir(null);
                            setErro(null);
                            setRascunho(rascunhoDe(campo));
                          }}
                        >
                          {t("Editar")}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setRascunho(null);
                            setErro(null);
                            setAExcluir(campo);
                          }}
                        >
                          {t("Excluir")}
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {podeEscrever && aExcluir && (
        <Card className="flex flex-col gap-4 p-4">
          <p className="text-sm">
            {t("Excluir o campo")} <strong>{aExcluir.label}</strong>
            {"? "}
            {t("Os valores já gravados nos contatos ficam guardados.")}
          </p>
          {erro && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
              {erro}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="destructive" onClick={excluir} disabled={ocupado}>
              {ocupado ? t("Aplicando...") : t("Confirmar")}
            </Button>
            <Button variant="ghost" onClick={() => setAExcluir(null)} disabled={ocupado}>
              {t("Cancelar")}
            </Button>
          </div>
        </Card>
      )}

      {podeEscrever && rascunho && (
        <Card className="flex flex-col gap-4 p-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="campo-nome">{t("Nome do campo")}</Label>
            <Input
              id="campo-nome"
              value={rascunho.label}
              maxLength={80}
              onChange={(e) => mudarRotulo(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="campo-chave">{t("Chave")}</Label>
            <Input
              id="campo-chave"
              value={rascunho.key}
              maxLength={40}
              readOnly={rascunho.editando !== null}
              onChange={(e) => mudar({ key: e.target.value.toLowerCase(), chaveTocada: true })}
            />
            <p className="text-xs text-muted-foreground">
              {rascunho.editando !== null
                ? t("A chave não muda depois de criada: ela identifica os valores gravados nos contatos.")
                : t("Só letras, números e sublinhado; começa por letra. Depois de criada, não muda.")}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="campo-tipo">{t("Tipo")}</Label>
            <select
              id="campo-tipo"
              className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              value={rascunho.type}
              onChange={(e) => mudar({ type: e.target.value as Tipo })}
            >
              {TIPOS.map((tipo) => (
                <option key={tipo.valor} value={tipo.valor}>
                  {t(tipo.nome)}
                </option>
              ))}
            </select>
          </div>

          {TIPOS_COM_OPCOES.includes(rascunho.type) && (
            <div className="flex flex-col gap-2">
              <Label>{t("Opções")}</Label>
              {rascunho.options.map((opcao, i) => (
                <div key={i} className="flex flex-wrap items-center gap-2">
                  <Input
                    aria-label={t("Texto da opção")}
                    placeholder={t("Texto da opção")}
                    value={opcao.label}
                    onChange={(e) => mudarOpcao(i, { label: e.target.value })}
                    className="w-56"
                  />
                  <Input
                    aria-label={t("Valor gravado")}
                    placeholder={t("Valor gravado")}
                    value={opcao.value}
                    onChange={(e) => mudarOpcao(i, { value: e.target.value })}
                    className="w-56"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => mudar({ options: rascunho.options.filter((_, j) => j !== i) })}
                  >
                    {t("Remover opção")}
                  </Button>
                </div>
              ))}
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => mudar({ options: [...rascunho.options, { value: "", label: "" }] })}
                >
                  {t("Adicionar opção")}
                </Button>
              </div>
            </div>
          )}

          {TIPOS_COM_PADRAO.includes(rascunho.type) && (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="campo-padrao">{t("Padrão (expressão regular)")}</Label>
                <Input
                  id="campo-padrao"
                  value={rascunho.padrao}
                  onChange={(e) => mudar({ padrao: e.target.value })}
                  placeholder="^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$"
                />
                <p className="text-xs text-muted-foreground">
                  {t("Opcional. Quem digitar fora desse formato não consegue gravar o contato.")}
                </p>
              </div>
              {rascunho.padrao.trim() !== "" && (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="campo-mensagem-padrao">{t("Mensagem quando fugir do padrão")}</Label>
                  <Input
                    id="campo-mensagem-padrao"
                    value={rascunho.mensagem_padrao}
                    onChange={(e) => mudar({ mensagem_padrao: e.target.value })}
                  />
                </div>
              )}
            </>
          )}

          {erro && (
            <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
              {erro}
            </p>
          )}

          <div className="flex gap-2">
            <Button onClick={salvar} disabled={salvarDesligado}>
              {ocupado ? t("Aplicando...") : t("Salvar")}
            </Button>
            <Button variant="ghost" onClick={() => setRascunho(null)} disabled={ocupado}>
              {t("Cancelar")}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
