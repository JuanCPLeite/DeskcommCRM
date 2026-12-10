---
impacto: capacidade_nova
secao: adicionado
titulo: Inbox: ordem da lista, filtro por agente de IA e por etapa do negócio; abas em ícone
---

No painel **Filtros** do Inbox: **ordem** da lista (mais recentes, mais antigas ou quem espera
resposta há mais tempo), **agente de IA** (para gerente em diante) e **negócio na etapa**
(agrupado por funil, para qualquer papel). As abas da faixa passaram a ícone com contagem; o
nome continua no tooltip e para leitores de tela. A API de conversas aceita `ordem`,
`agente_ia` e `etapa_id`, e há a rota leve `GET /api/v1/pipelines/etapas` (funis e etapas, leitura
para qualquer papel). Não há migration. Nenhuma ação é pedida a quem já instalou.
