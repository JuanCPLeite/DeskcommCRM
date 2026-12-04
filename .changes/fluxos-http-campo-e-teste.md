---
impacto: capacidade_nova
secao: adicionado
titulo: Fluxos — chame uma URL, grave um campo, passe ao agente de IA e teste o fluxo sem enviar nada
---
Dois passos novos nos Fluxos: **Chamar uma URL** envia dados a outro sistema (n8n, Make, o seu sistema) e guarda a resposta, que os passos seguintes usam como `{{n3.campo}}` — a URL nunca alcança a rede interna do servidor, e se responder com erro o fluxo segue por "Se der erro". **Definir campo** grava um dado no cadastro do contato, com o nome da pessoa ou o dado de uma chamada anterior. **Passar ao agente de IA** encerra o fluxo e deixa o agente publicado atender dali em diante (sem religar a IA numa conversa que uma pessoa assumiu). O botão **Testar** roda o rascunho como se alguém tivesse acionado o gatilho: a conversa aparece como a pessoa a veria, você clica nos botões ou responde no lugar dela, e nada é enviado, gravado ou chamado de verdade. Instalações novas não precisam de nenhuma ação.
