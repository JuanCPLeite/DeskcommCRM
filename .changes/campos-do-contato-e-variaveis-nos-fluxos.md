---
impacto: capacidade_nova
secao: adicionado
titulo: Campos do contato com tela própria e variáveis nos Fluxos
---
Os campos do contato agora têm uma tela própria (Configurações › Campos), uma lista só para a organização inteira. Os campos que viviam dentro de cada funil foram copiados para ela, e nenhum valor guardado nos contatos foi alterado. Quando o mesmo campo existia em vários funis com regras diferentes (rótulo, opções, padrão), a tela passa a ter uma definição só por chave: a do funil mais antigo. Vale conferir esses campos em Configurações › Campos. Apagar um campo ali o apaga em todo lugar; a cópia que ficou dentro do funil aparece só para leitura e pode ser removida. As etiquetas também podem ser criadas direto na tela de Etiquetas.

Nos Fluxos, qualquer texto aceita `{{campo.chave}}` com o valor de um campo do contato, e o passo **Definir campo** grava um valor que o passo seguinte já enxerga. O link de um botão aceita variáveis (se o resultado não for um endereço `https://` seguro, o botão é omitido e o histórico da execução avisa), e os campos de texto ganharam o botão **Inserir variável**. No seletor de campo, "Criar «x»" cria o campo de verdade, para aparecer em todo lugar.

Quem já tem instalação atualiza como sempre: o `update.sh` aplica a mudança de banco sozinho, sem nenhuma ação manual.
