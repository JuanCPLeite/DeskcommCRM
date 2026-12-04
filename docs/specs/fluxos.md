# Fluxos — automação em grafo (Instagram primeiro)

> Estado (28/11/2026): fatia A implementada e no ar para teste: formato do grafo, executor com espera e clique, tabelas, disparo no webhook da Meta, cron das esperas, API, lista e canvas. Falta da fatia A: nada conhecido; falta da B e da C: ver §7. Mensagem com botão postback PARA e espera o clique (ver §3, Portas).
> Plano de execução: [`docs/superpowers/plans/2026-11-28-fluxos.md`](../superpowers/plans/2026-11-28-fluxos.md).
> Destino (doutrina de extensões): **núcleo**. Automatizar a resposta a quem escreve é parte do atendimento; sem Fluxos a operação comum continua, mas o canal Instagram nativo perde o que o diferencia.

## 1. Intenção

Um lugar único onde a pessoa monta, **num canvas**, o que acontece quando alguém interage: comenta num post, responde um Story, manda uma DM, é etiquetada, chega por HTTP, ou é escolhida à mão. O fluxo responde, pergunta, espera, decide, etiqueta, chama um agente de IA e inicia outros fluxos.

Origem das referências (prints e exportações em `Downloads/Prints DataCrazy` e `Downloads`): DataCrazy (179 automações reais) e ManyChat. Tomamos de cada um o que se repete no uso real e cortamos o resto.

**Por que separado.** O CRM já tem o motor de regras lineares (`automation_rules`) e o grafo de follow-up (`lib/followup`). Os Fluxos nascem **ao lado**, sem tocar nos dois. Se ficarem bons, os outros migram para cá depois (decisão do dono, 28/11/2026).

### Objetivos
- Instagram funcionando em tempo real: comentário → resposta pública + DM com botão → clique volta como evento → próximos passos (inclusive agente de IA).
- Montagem progressiva (a saída de um bloco oferece o próximo), configuração em frase, cor por tipo, preview de celular.
- Importar e exportar o fluxo como JSON.
- A regra de 24 horas da Meta é **proteção automática**, nunca um bloco que a pessoa lembra de pôr.

### Não-objetivos (por ora)
- Bloco de JavaScript (risco em multi-tenant self-host; o HTTP cobre o caso).
- Ações destrutivas (deletar lead, remover negócio), produtos, cupom, frete, Tray, Yampi, listas.
- Facebook, WhatsApp Flows, sequências, público de anúncios.
- Migrar follow-ups e regras para cá.

### Anti-objetivos (seria fracasso mesmo funcionando)
- Mandar DM a quem não interagiu, ou mais de uma resposta privada por comentário.
- Um fluxo travar para sempre porque a pessoa não respondeu.
- Duas execuções do mesmo comentário (a Meta reentrega webhook).

## 2. Regras da Meta que o desenho carrega

| Regra | Efeito no desenho |
|---|---|
| DM só dentro de 24 h da última mensagem da pessoa | O envio de DM confere a janela; fora dela o passo falha com motivo `fora_da_janela` e segue pela saída de erro |
| Comentário permite **1** resposta privada, em até 7 dias | Chave de idempotência por `comment_id`; o segundo envio é recusado antes de ir à Meta |
| A resposta privada abre a janela de 24 h | Depois dela, os próximos envios são DM comuns |
| Resposta a Story chega como DM | Gatilho `resposta_story`, janela de 24 h aberta |
| Live: comentário só durante a transmissão | Gatilho `live`; sem DM depois |
| Não existe disparo frio | A execução manual só roda para quem está dentro da janela e mostra a contagem |
| Botão `postback` volta como evento | Cada botão é uma **saída** do bloco; o clique acorda a execução parada |

## 3. Formato do fluxo (JSON, versão 1)

Um grafo: lista de nós e de ligações. É também o formato de importar e exportar.

```json
{
  "versao": 1,
  "nome": "Molde por comentário",
  "gatilhos": [
    { "id": "g1", "tipo": "comentario", "palavras": ["molde"], "modo": "contem", "midia": null, "conta": "<social_account_id ou null = todas>" }
  ],
  "nos": [
    { "id": "n1", "tipo": "responder_comentario", "textos": ["Te mandei no privado, {{nome}}!"] },
    { "id": "n2", "tipo": "mensagem", "envio": "resposta_privada",
      "conteudos": [{ "tipo": "texto", "texto": "Oi {{nome}}! Qual você quer?",
        "botoes": [{ "id": "b1", "titulo": "Quero", "acao": "postback" }, { "id": "b2", "titulo": "Site", "acao": "url", "url": "https://exemplo.com" }] }] },
    { "id": "n3", "tipo": "etiquetar", "etiqueta": "quer-molde" }
  ],
  "ligacoes": [
    { "de": "g1", "porta": "saida", "para": "n1" },
    { "de": "n1", "porta": "saida", "para": "n2" },
    { "de": "n2", "porta": "botao:b1", "para": "n3" },
    { "de": "n2", "porta": "erro", "para": null }
  ],
  "layout": { "g1": { "x": 0, "y": 0 }, "n1": { "x": 320, "y": 0 } }
}
```

Regras: `id` único por fluxo; toda ligação aponta para nó existente (ou `null` = fim); toda porta existe no nó de origem; sem ciclo sem `esperar` no meio (o motor limita a 200 passos por execução e marca `falhou: laco`); campo desconhecido é recusado dizendo o caminho (Zod estrito).

### Portas
Todo nó de ação tem `saida` e `erro`. `condicao` tem `sim` e `nao`. `randomizador` tem uma por ramo. `mensagem` tem `saida`, `erro` e uma `botao:<id>` por botão `postback`. **Mensagem sem botão `postback` segue por `saida` na hora. Com botão `postback`, o fluxo PARA esperando a pessoa: o clique sai pela porta do botão, e uma resposta em texto sai por `saida`.** `esperar` tem `saida` e, quando espera resposta, `tempo_esgotado`. **Acompanhamento:** a `mensagem` pode declarar `acompanhamento: { aguardar_segundos }` (60 s a 30 dias); ela passa a ter a porta `sem_engajamento` e a espera ganha prazo — vencido sem clique nem resposta, o cron (que entrega `tempo_esgotado`) sai por `sem_engajamento`. Sem botão, a mensagem com acompanhamento também espera (uma resposta em texto sai por `saida`). Sem `acompanhamento` nada muda. **Resposta rápida:** o conteúdo da mensagem pode ter `respostas_rapidas` (até 13, título até 20), exclusivas com `botoes` no mesmo texto; cada uma tem a porta `rapida:<id>`; no Instagram saem como `quick_replies`, e o toque volta como DM com `quick_reply.payload` (`fluxo:<execução>:<id>`). **Repetição:** `repetir: { vezes: 1–3, mensagens[1–5] }` (só com botão de resposta ou resposta rápida): escrever em vez de clicar reenvia uma variação sorteada, com as mesmas opções e sempre como DM na janela; passado o limite sai por `sem_engajamento`; com repetição não existe a porta `saida`. O contador fica em `contexto.repeticoes`. **Origem:** Post e Reels são `comentario_publicacao` (os antigos `comentario_post`/`comentario_reel` continuam válidos na leitura e se normalizam). **Envio:** `automatico` (padrão de passo novo) sai como resposta privada se o fluxo nasceu de um comentário e ela ainda não foi usada (`contexto.respostaPrivadaUsada`), e como DM na janela nos demais casos; `dentro_da_janela` e `resposta_privada` são o modo forçado.

### Gatilhos (v1)
Instagram: `comentario` (post, Reel, anúncio, Live), `resposta_story`, `dm` (palavra ou qualquer), `live`. Sistema: `manual`, `http`, `tag_adicionada`, `iniciado_por_fluxo`, `agente_ferramenta` (o agente de IA chama o fluxo como ferramenta MCP).
A **origem** de cada evento vem automática (`comentario_post|reel|anuncio|live`, `resposta_story`, `dm`) e vale como condição e como variável.

### Nós (v1)
| Nó | O que faz |
|---|---|
| `mensagem` | Pilha de conteúdos: texto com botões, imagem, arquivo, áudio. `envio`: `dentro_da_janela` ou `resposta_privada` (Instagram) |
| `responder_comentario` | Resposta pública ao comentário de origem, com variações sorteadas |
| `condicao` | Campo + operador (igual, contém, existe, entre), mais os especiais: tem etiqueta, origem, primeira vez, janela aberta, segue a conta, horário. Várias condições com E/OU |
| `esperar` | Tempo (segundos a dias), horário na semana (no fuso do contato), data fixa, ou **até a pessoa responder** com `tempo_esgotado` |
| `etiquetar` | Adiciona ou remove etiqueta |
| `definir_campo` | Grava campo do contato ou do lead (valor com variáveis) |
| `randomizador` | A/B com percentuais |
| `http` | Chamada JSON; a resposta vira variável (`{{http1.campo}}`); retentativa; bloqueio de IP interno (reusa `lib/automation/outbound-url.ts`) |
| `agente_ia` | Passa a conversa a um agente publicado; o fluxo para ali (ou segue em `saida` quando o agente devolve) |
| `extrair_parametros` | IA tira nome, telefone, e-mail do texto da pessoa e grava em variáveis |
| `atendimento` | Atribuir atendente, trocar departamento, abrir ou fechar a conversa, pausar ou retomar a IA |
| `negocio` | Criar, mover, ganhar, perder, restaurar |
| `consentimento` | Registrar ou cancelar o consentimento de DM automática (Instagram) |
| `iniciar_fluxo` | Chama outro fluxo, passando parâmetros |
| `notificar` | Aviso à equipe |
| `retornar_ferramenta` | Devolve resultado ao agente que chamou (gatilho `agente_ferramenta`) |

### Variáveis do contato e URL de botão
- **`{{campo.chave}}`** lê o valor de um campo do contato (`contacts.custom_fields`), lido ao vivo a cada início e retomada (não fica guardado na execução). Só chave plana (`campo.a.b` não lê nada); campo sem valor vira vazio.
- **Definição dos campos:** uma lista por organização, na tabela `contact_field_definitions` (tela Configurações › Campos, rota `/api/v1/contact-fields`). Antes cada funil guardava a sua cópia em `pipeline.settings.fields`; a migration 9629 copiou as definições de escopo contato (o funil mais antigo vence chave repetida) e não mudou nenhum valor.
- **`definir_campo`** grava no contato e **atualiza o contexto**: o passo seguinte já enxerga o valor novo em `{{campo.chave}}`. O valor aceita variável, inclusive `{{campo.outra}}`.
- **URL do botão** (`acao: url`) aceita variável e é revalidada depois de preenchida (`urlDoBotao`, `lib/fluxos/variaveis.ts`): o modelo começa com `https://` ou com `{{`. Com host literal, variável no host (antes do primeiro `/`, `?` ou `#`) é recusada e o host final tem de ser o literal; todo valor depois dele entra codificado. Modelo que começa em variável deixa a primeira trazer a URL inteira, e o resto entra codificado. O resultado tem de ser `https:` bem formado, sem espaço nem quebra de linha e sem usuário/senha. URL inválida: o botão é omitido e o histórico da execução ganha o aviso «botão X sem link válido».
- **Editor:** o botão "Inserir variável" oferece as variáveis nos campos de texto do painel do nó, e o seletor de campo oferece "Criar «x»", que cria a **definição** do campo (tipo texto) antes de escolhê-lo.

## 4. Execução

Uma **execução** é uma linha: fluxo, versão publicada, contato, conta, nó atual, contexto e, se estiver parada, **quando acordar** ou **o que a acorda**.

1. Chega o evento (webhook Meta, HTTP, ação manual). Resolve-se a organização pela conta (nunca pelo corpo).
2. Casa o gatilho do primeiro fluxo ativo que serve (um evento dispara **um** fluxo da conta; ordem da lista). Cria a execução com chave `evento_chave` (`comment:<id>`, `mid:<id>`): o `unique (organization_id, fluxo_id, evento_chave)` impede a duplicata.
3. O executor percorre os nós até parar (`esperar`, pergunta, agente) ou terminar. Falha de um nó segue a porta `erro`; sem ligação nela, a execução termina `falhou` com o motivo, e o resto do fluxo **não** roda.
4. Espera por tempo: o cron `fluxos-acordar` (a cada minuto) pega as execuções `esperando` com `acordar_em <= now()` e continua. Espera por resposta ou clique: o webhook seguinte do mesmo contato e conta acorda a execução; vencido o prazo, o cron sai por `tempo_esgotado`.
5. Sem consumidor ocioso: toda execução tem fim, ou espera com prazo.

Isolamento: toda tabela leva `organization_id`, RLS por `fn_user_org_ids()`, e o executor (service role) filtra a organização em toda consulta.

## 5. Dados

- `fluxos`: `id`, `organization_id`, `nome`, `ativo`, `rascunho jsonb`, `publicado jsonb`, `versao int`, `criado_por`, datas. Publicar copia o rascunho para o publicado e sobe a versão; ativar exige publicado válido.
- `fluxo_execucoes`: `id`, `organization_id`, `fluxo_id`, `fluxo_versao`, `contact_id`, `social_account_id`, `evento_chave`, `estado` (`rodando|esperando|concluida|falhou|cancelada`), `no_atual`, `contexto jsonb`, `acordar_em`, `espera_por` (`tempo|resposta|clique`), `historico jsonb` (relatório por nó), datas. `unique (organization_id, fluxo_id, evento_chave)`.
- Contadores por nó (Sucessos, Esperando, Erros) saem de `historico` agregado; tabela própria só se a consulta pesar.

## 6. Layout do canvas

Composição escolhida (28/11/2026):

- **ManyChat:** montagem progressiva — o cartão "Quando…" tem a saída "Então", que abre "Escolha o primeiro passo" agrupado em Conteúdo, IA e Lógica; cor por tipo de bloco; painel lateral com cabeçalho colorido e nome editável; **configuração em frase** ("Enviar [dentro da janela de 24 horas ▾]"); mensagem como pilha de conteúdos; atraso com fuso do contato; busca e "usados recentemente".
- **DataCrazy:** saída de erro em todo bloco; seletor de campos por categoria com busca; catálogo amplo de gatilhos e ações.
- **Nosso:** contadores clicáveis por bloco (abrem a lista de pessoas), preview de celular ao vivo, **teste simulado** sem enviar nada, avisos no bloco antes de publicar (botão sem destino, saída solta, janela de 24 h), rascunho × publicado com versões.

Base técnica: `@xyflow/react` (já no projeto). Telas: `/app/fluxos` (lista: ativar, duplicar, importar, exportar, execuções) e `/app/fluxos/[id]` (canvas). Item **Fluxos** no sidebar do grupo CRM (em espanhol, "Flujos").

## 7. Fatias

- **A — Instagram de ponta a ponta:** formato do grafo e validação; executor com espera e retomada; tabelas; disparo no webhook (comentário, DM, Story, clique de botão); portas Meta (resposta pública, resposta privada, DM com botões); nós `mensagem`, `responder_comentario`, `condicao`, `esperar`, `etiquetar`, `randomizador`; API; lista e canvas com montagem progressiva; importar e exportar.
- **B — Sistema e IA:** `http`, `definir_campo`, `agente_ia`, `extrair_parametros`, `atendimento`, `negocio`, `iniciar_fluxo`, `notificar`; gatilhos `manual`, `http`, `tag_adicionada`; execução manual com contagem da janela.
- **C — Acabamento:** contadores clicáveis, preview de celular, teste simulado, avisos, versões, gatilho `agente_ferramenta`, consentimento.

## 8. O que fica para o construtor decidir
Posição inicial dos nós novos; textos de erro; paleta exata das cores (tokens Sage existentes). Tudo o que muda comportamento está acima.
