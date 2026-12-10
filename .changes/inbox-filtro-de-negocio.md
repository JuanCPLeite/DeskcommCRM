---
impacto: capacidade_nova
secao: adicionado
titulo: Inbox: filtrar conversas de contatos com ou sem negócio aberto
---

A barra de filtros do Inbox ganha o seletor **Com negócio aberto / Sem negócio
aberto**, que se combina com os demais. A API aceita ainda `etapa_id` (só contatos
com negócio aberto naquela etapa do funil). Como a resposta vem do CRM como lista de
contatos, há um teto de 300: acima dele a rota responde 422 `filtro_amplo_demais`
em vez de devolver uma lista incompleta. Não há migration. Nenhuma ação é pedida a
quem já instalou.
