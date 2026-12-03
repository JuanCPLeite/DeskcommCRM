/**
 * A CHAVE QUE A TELA SUGERE a partir do rótulo de um campo do contato.
 *
 * Minúsculas, sem acento, todo grupo de caracteres que não é letra nem número
 * vira um único `_`, começa por letra e cabe em 40. É a régua de
 * `chaveDeCampoDoFunilSchema` (lib/schemas/settings.ts): a sugestão nunca é
 * recusada pela API. Sem letra nem número no rótulo, devolve "" — a tela deixa o
 * campo da chave vazio em vez de inventar uma.
 */
const TAMANHO_MAXIMO = 40;

export function sugerirChaveDeCampo(rotulo: string): string {
  let chave = rotulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (chave === "") return "";
  if (!/^[a-z]/.test(chave)) chave = `campo_${chave}`;
  return chave.slice(0, TAMANHO_MAXIMO).replace(/_+$/g, "");
}
