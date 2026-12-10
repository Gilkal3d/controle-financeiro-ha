# Controle Financeiro (Fluxo)

Controle financeiro completo para a sua casa: múltiplos usuários, despesas pessoais e compartilhadas, cartões e faturas, despesas fixas, orçamentos e relatórios — com dados 100% locais.

## Novidades na 1.3.1

- **Configurações no celular**: as abas do menu (Perfil, Aparência, Espaço e membros, Categorias, Home Assistant, **Dados** e Sair) agora quebram em várias linhas e ficam **todas visíveis** em telas pequenas — antes cada aba ocupava a largura inteira e era preciso arrastar para chegar em "Dados".

## Novidades na 1.3.0

- **Acertos, só o que é seu**: em **Acertos → Despesas compartilhadas do mês** a lista agora mostra somente as despesas **divididas** em que **você tem parte a pagar** — lançamentos "sem divisão" e divisões em que a sua parte é R$ 0,00 não aparecem mais nessa tela (as demais páginas continuam completas).

## Novidades na 1.2.0

- **Temas completos**: em **Configurações → Aparência** escolha entre **Verde Fluxo** (padrão), **Oceano**, **Lavanda**, **Âmbar**, **Rosé** ou **Grafite**. Cada tema muda fundo, superfícies, barra lateral e cor de destaque — e continua alternando entre **claro e escuro**. O tema é salvo **na sua conta**: você escolhe no PC e vale também no celular. No tema Verde Fluxo o destaque continua vindo da cor do avatar do **Perfil**.

## Novidades na 1.1.1

- **Painel visível para todos os usuários do Home Assistant**: o item **Controle Financeiro** no menu lateral agora aparece também para quem **não é administrador** do HA (`panel_admin: false`). Cada pessoa continua fazendo login com a **própria conta do sistema** — liberar o painel não dá acesso a nada sem senha.

## Novidades na 1.1.0

- **Transferência para outro membro**: em **Novo lançamento → Transferência**, o seletor **Transferir para** escolhe a pessoa e uma das contas bancárias cadastradas dela. Quem recebe passa a ver o lançamento na própria lista.
- **Acerto que move o dinheiro**: ao registrar um acerto, escolha a **conta de origem** (de quem pagou) e a **conta de destino** (de quem recebeu) — o valor sai de uma e cai na outra na hora, e é estornado se você excluir o acerto.
- **Despesas fixas mês a mês**: cada despesa aparece **só no seu mês de referência**; depois de quitada o botão **Pagar** some e a linha vira **Paga** (a recorrência mostra `dez 2026 · paga/pendente`). Para **adiantar**, abra o mês dela: as parcelas futuras aparecem como **previstas** naquele mês e são quitadas por lá, **sem pular nenhum vencimento**.
- **Segurança**: correções de auditoria (CSP, headers, saneamento de CSV, imagens fixadas por digest) e **recuperação de senha** por códigos de recuperação + redefinição pelo administrador + CLI.

## Atualizar

1. Abra **Configuração → Add-ons** — se houver versão nova, o add-on aparece com o selo **Atualizar**; clique nele e depois em **Reiniciar**.
2. Se não aparecer, entre em **Configuração → Add-ons → Loja de Add-ons**, abra o menu ⋮ e toque em **Verificar atualizações**.
3. A atualização reconstrói a imagem e reinicia o add-on. **Seus dados continuam em `/data`** e as migrações do banco rodam sozinhas na primeira inicialização.

## Instalar

1. Adicione este repositório em **Configuração → Add-ons → Repositórios**.
2. Instale o **Controle Financeiro** e clique em **Iniciar**.
3. Abra **ABRIR WEB UI** (o acesso pelo painel é automático via ingress; nenhuma porta precisa ser aberta). O painel no menu lateral é mostrado para **todos os usuários do HA**, administrador ou não — cada um entra com a própria conta do sistema.

## Primeiro acesso e múltiplos usuários

1. Escolha **Criar conta** — a primeira pessoa cria o **espaço financeiro** da casa.
2. Em **Configurações** copie o **código de convite**.
3. A segunda pessoa acessa **Criar conta** e informa o código (ou entra depois pela opção de convite).
4. Cada usuário vê apenas os lançamentos **Só para mim** por padrão; os de **Espaço inteiro** aparecem para todos e entram na página **Acertos** (quem deve quem). Ao lançar, você escolhe a **Divisão**: **Sem divisão** (só você assume), **Igual** ou **Personalizada** — quem não divide fica com parte **R$ 0,00**.

## Funcionalidades

- **Cartões e faturas**: compras ficam pendentes até a fatura ser paga; pagar a fatura gera a transferência conta → cartão e marca as compras como pagas.
- **Parcelamento**: informe o valor da parcela e o nº de parcelas — as parcelas mensais são criadas automaticamente.
- **Acerto mês a mês**: em **Acertos**, o saldo de quem deve para quem considera só as parcelas e os acertos **do mês selecionado** (compra parcelada acerta-se mês a mês, sem somar o valor total). O seletor de mês do topo navega entre os meses.
- **Acerto que move o dinheiro**: ao registrar um acerto, escolha a **conta de origem** (de quem pagou) e a **conta de destino** (de quem recebeu). O valor sai de uma conta e cai na outra na hora, o lançamento aparece no histórico das duas pessoas e é removido junto se você excluir o acerto. Sem contas cadastradas, o acerto apenas quita o saldo entre vocês.
- **Transferência para outro membro**: em **Novo lançamento → Transferência**, use **Transferir para** para escolher a pessoa e depois uma das contas bancárias cadastradas dela. Quem recebe vê o lançamento na própria lista; a conta de origem continua sendo sempre sua ou compartilhada.
- **Despesas fixas**: cadastre uma vez; o lançamento mensal é idempotente (não duplica). O mesmo escopo do novo lançamento (**Só para mim** / **Espaço inteiro**) e a divisão (**Sem divisão** / **Igual** / **Personalizada**) se aplicam a cada lançamento gerado. Cada despesa aparece **só no seu mês de referência**: ao pagar, o botão **Pagar** daquela linha some e ela fica marcada como **Paga**, e a recorrência mostra `dez 2026 · paga/pendente`. Para **adiantar**, vá no mês dela — as parcelas futuras aparecem como **previstas** naquele mês e você quita por lá, nascendo já pagas e **sem pular nenhum vencimento**. Há duas formas de pagar: o botão **Pagar fixas** do topo (todas as pendentes do mês) e o **Pagar** de cada lançamento. Em todas você escolhe a conta de origem e o valor é abatido do saldo dela — cartões de crédito não são aceitos como conta de pagamento.
- **Ganhos, transferências e orçamentos**: transferências vão de uma conta para outra (inclusive entre contas de membros diferentes). Orçamentos por categoria com barra de progresso.
- **Relatórios**: evolução de 12 meses, despesas por categoria, saldo e economia — com alternância entre *Minha parte* e *Espaço inteiro*.
- **Tema claro/escuro**, layout responsivo e exportação **CSV**.
- **Cor do site junto com a sua**: a cor do avatar escolhida em **Configurações → Perfil** também vira a cor de destaque do site (botões, destaques, navegação e gráficos).
- **API pública** para sensores REST do Home Assistant.

## Recuperação de senha

Três caminhos, todos locais (sem depender de e-mail):

1. **Códigos de recuperação** — em **Configurações → Perfil**, gere 8 códigos de uso único (`XXXX-XXXX`) e guarde em local seguro. Na tela de login, use **Esqueci minha senha** com e-mail + código + nova senha. Cada código serve uma vez.
2. **Redefinição pelo administrador** — em **Configurações → Espaço e membros**, o administrador gera uma senha temporária para um membro; a troca é obrigatória no próximo login.
3. **Reset via CLI** (última instância, para o administrador):

   ```bash
   docker ps --filter name=controle_financeiro
   docker exec -e DATA_DIR=/data <NOME_DO_CONTAINER> node /app/server/src/cli.js reset-password voce@email.com
   ```

   O comando imprime uma senha temporária e revoga as sessões antigas. O `-e DATA_DIR=/data` é obrigatório.

## Opções

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `allow_demo` | `false` | Libera o botão e a rota de dados de demonstração. Desative em uso real. |

## Sensores no Home Assistant

1. No sistema, abra **Configurações → Tokens do Home Assistant** e crie um token (copie-o — ele só aparece uma vez).
2. Exponha a porta `3000/tcp` na aba **Rede** do add-on (opcional, necessária para sensores REST).
3. Use no seu `configuration.yaml`:

```yaml
rest:
  - resource: http://homeassistant.local:3000/api/public/ha/summary
    headers:
      Authorization: Bearer SEU_TOKEN_AQUI
    scan_interval: 300
    sensor:
      - name: "Finanças - Saldo do mês"
        value_template: "{{ value_json.balance }}"
        unit_of_measurement: "BRL"
      - name: "Finanças - Faturas em aberto"
        value_template: "{{ value_json.openInvoices }}"
        unit_of_measurement: "BRL"
```

O resumo inclui `income`, `expenses`, `balance`, `openInvoices`, `cardDebt`, `pendingBillsAmount`, `iOwe`, `owedToMe`, `cards[]`, `categories[]`, `budgets[]` e `upcoming[]`.

## Dados e backups

- Banco SQLite em **`/data/controle-financeiro.db`** — persistente entre reinícios.
- Os **backups do Home Assistant** incluem `/data` automaticamente.
