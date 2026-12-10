# Controle Financeiro (Fluxo)

Add-on para **Home Assistant** com controle financeiro completo: múltiplos usuários, despesas pessoais e compartilhadas, cartões e faturas, despesas fixas, orçamentos, relatórios e painel com gráficos.

Um sistema moderno (React + Node.js + SQLite) pensado para rodar inteiramente na sua casa, com dados persistentes em `/data`.

---

## ✨ Recursos

- **Multiusuário**: cada pessoa cria a sua conta e cada uma tem suas próprias despesas e ganhos.
- **Espaços financeiros (households)**: um membro cria o espaço e convida os outros por **código de convite**; todos convivem no mesmo espaço com papéis (administrador / membro).
- **Escopo dos lançamentos**: ao criar um lançamento, escolha se ele fica **Só para mim** ou vai para o **Espaço inteiro** (todo mundo vê, mesmo que só você pague). No espaço inteiro, decida a **Divisão**: **Sem divisão** (você assume o valor), **Igual** ou **Personalizada** — acompanhe quem deve quem na página **Acertos**.
- **Acerto mês a mês**: a página **Acertos** mostra quem deve para quem apenas com as parcelas e os acertos **do mês selecionado** — em compra parcelada você acerta só o que venceu neste mês, e não o valor total da compra. Use o seletor de mês do topo para revisar meses anteriores. O card **Despesas compartilhadas do mês** lista só as despesas **divididas** em que **você tem parte a pagar**.
- **Acerto que move o dinheiro**: ao registrar um acerto você escolhe a **conta de origem** (de quem pagou) e a **conta de destino** (de quem recebeu) — o valor sai de uma e cai na outra na hora, o lançamento fica no histórico das duas pessoas e é removido junto se você excluir o acerto.
- **Cartões e faturas**: compras ficam pendentes até a fatura ser paga; pagar a fatura gera a transferência conta → cartão e marca as compras como pagas. Limite, fatura atual, fatura futura e limite disponível por cartão.
- **Parcelamento**: informe o valor da parcela (convenção da planilha) e o nº de parcelas — o sistema lança as parcelas mensais automaticamente.
- **Despesas fixas (recorrências)**: cadastre uma vez e o processamento mensal idempotente cria os lançamentos — cada gerado segue o mesmo escopo (**Só para mim** / **Espaço inteiro**) e divisão (**Sem divisão** / **Igual** / **Personalizada**) escolhidos na recorrência. Cada despesa aparece **só no seu mês de referência**: ao quitar, o botão **Pagar** da linha some e ela fica marcada como **Paga** (a recorrência passa a mostrar `dez 2026 · paga/pendente`). Para **adiantar**, vá no mês dela — as parcelas futuras aparecem como **previstas** naquele mês e você quita por lá, nascendo já pagas **sem pular nenhum vencimento**. O botão **Pagar fixas** do topo quita todas as pendentes do mês, e em todas as formas você escolhe a conta de onde o valor sai, que é abatida do saldo na hora (igual ao **Pagar fatura** dos cartões).
- **Ganhos e transferências** entre contas — inclusive **para a conta de outro membro do espaço**: escolha a pessoa e uma das contas bancárias cadastradas dela, e quem recebe passa a ver o lançamento na própria lista. **Orçamentos** por categoria com barra de progresso.
- **Relatórios**: evolução de 12 meses, despesas por categoria, receitas × despesas, saldo, economia — com alternância entre *Minha parte* e *Espaço inteiro*.
- **Contas e carteiras**: saldo atual calculado, contas bancárias e cartões.
- **Tema claro/escuro**, layout responsivo (sidebar no desktop, barra inferior no celular) e exportação **CSV**.
- **Cor do site junto com a sua**: em **Configurações → Perfil** escolha a cor do avatar e ela também vira a cor de destaque do site (botões, destaques, navegação e gráficos), nos dois temas.
- **Temas completos**: em **Configurações → Aparência** escolha entre **Verde Fluxo** (padrão), **Oceano**, **Lavanda**, **Âmbar**, **Rosé** ou **Grafite** — cada tema muda fundo, superfícies, barra lateral e cor de destaque, continuando a alternar entre claro e escuro. O tema fica salvo na sua **conta** e acompanha você em qualquer aparelho. No tema Verde Fluxo o destaque continua vindo da cor do avatar.
- **Recuperação de senha**: códigos de uso único, redefinição pelo administrador do espaço e reset via CLI.
- **API pública para o Home Assistant**: tokens para sensores REST (saldo do mês, faturas pendentes etc.).
- **Saúde do add-on**: `GET /api/health` usado pelo watchdog.

---

## 📦 Instalação

[![Open your Home Assistant instance and show the add app repository dialog with a specific repository URL pre-filled.](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2FGilkal3d%2Fcontrole-financeiro-ha)

1. No Home Assistant: **Configuração → Add-ons → Repositórios** (ícone ⋮ no canto superior).
2. Adicione `https://github.com/Gilkal3d/controle-financeiro-ha` e clique em **Adicionar**.
3. Na lista de add-ons, abra **Controle Financeiro** e clique em **Instalar**.
4. Ative **Iniciar** (o acesso pelo painel do HA é automático via *ingress* — nenhuma porta precisa ser aberta).
5. Abra **ABRIR WEB UI**.

> O add-on não tem dependências nativas (usa o SQLite embutido do Node 24) e é construído para `aarch64`, `amd64`, `armhf`, `armv7` e `i386`.

---

## 👥 Primeiro acesso e múltiplos usuários

1. Na tela inicial escolha **Criar conta** — a primeira pessoa cria o **espaço financeiro** da casa.
2. Em **Configurações → Espaço financeiro** copie o **código de convite**.
3. A segunda pessoa (cônjuge, família) acessa **Criar conta** e informa o código — ou entra depois pela opção de juntar-se com convite.
4. Cada usuário vê apenas os lançamentos **Só para mim** por padrão; os de **Espaço inteiro** aparecem para todos e entram nos acertos. Quem não entra na divisão vê o lançamento com parte **R$ 0,00** (não deve nada).

### Dados de demonstração

Na tela de login, se o botão **Explorar com dados de demonstração** estiver visível, ele cria uma conta de teste com dados de exemplo. Esse botão só aparece quando a opção **Permitir dados de demonstração** está ativa (aba *Configurações* do add-on).

### Recuperação de senha

Esqueceu a senha? Existem três caminhos, todos locais (sem depender de e-mail/SMTP):

1. **Códigos de recuperação** — em **Configurações → Perfil → Códigos de recuperação**, gere 8 códigos de uso único no formato `XXXX-XXXX` e guarde em local seguro (impresso ou gestor de senhas). Na tela de login, clique em **Esqueci minha senha** e informe e-mail + um código + nova senha. Cada código serve uma vez, e a recuperação encerra todas as sessões abertas.
2. **Redefinição pelo administrador** — em **Configurações → Espaço e membros**, o administrador gera uma **senha temporária** para um membro (ícone de chave na linha do membro). O membro é obrigado a trocá-la no próximo login e as sessões abertas são encerradas.
3. **Reset via linha de comando** — última instância, para o próprio administrador (requer terminal/SSH no Home Assistant):

   ```bash
   docker ps --filter name=controle_financeiro   # veja o nome do container
   docker exec -e DATA_DIR=/data <NOME_DO_CONTAINER> node /app/server/src/cli.js reset-password voce@email.com
   ```

   O comando imprime uma senha temporária; a troca é exigida no próximo login e todas as sessões antigas são revogadas. O `-e DATA_DIR=/data` é obrigatório — sem ele o comando abriria outro banco.

---

## ⚙️ Opções do add-on

| Opção | Padrão | Descrição |
| --- | --- | --- |
| `allow_demo` | `false` | Libera a rota e o botão de dados de demonstração. Desative em uso real. |

### Porta (opcional)

A porta `3000/tcp` fica **fechada por padrão**. Ative-a em **Rede** do add-on somente se quiser acessar o sistema fora do ingress (ex.: sensores REST ou outro dispositivo da rede). O acesso pelo botão *Abrir Web UI* funciona sem isso.

---

## 🤖 Integração com Home Assistant (sensores REST)

1. Entre no sistema e abra **Configurações → Tokens do Home Assistant**.
2. Clique em **Criar token**, copie-o (ele só aparece uma vez).
3. Use-o nos sensores REST do seu `configuration.yaml`:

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
        icon: mdi:cash
      - name: "Finanças - Faturas em aberto"
        value_template: "{{ value_json.openInvoices }}"
        unit_of_measurement: "BRL"
        icon: mdi:credit-card-outline
      - name: "Finanças - Despesas do mês"
        value_template: "{{ value_json.expenses }}"
        unit_of_measurement: "BRL"
        icon: mdi:arrow-down-bold
```

> Substitua `homeassistant.local:3000` pelo endereço e porta expostos na configuração **Rede** do add-on. Envie o token sempre no cabeçalho `Authorization: Bearer` — ele não é aceito na URL (query string), para não vazar em logs.

### Endpoints públicos

| Método | Rota | Descrição |
| --- | --- | --- |
| `GET` | `/api/public/ha/summary?month=YYYY-MM&scope=me\|space` | Resumo financeiro (autenticado por token) |
| `GET` | `/api/public/ha/health` | Saúde do serviço público |
| `GET` | `/api/health` | Saúde do add-on (watchdog) |

O resumo inclui, entre outros: `income`, `expenses`, `balance`, `openInvoices`, `cardDebt`, `pendingBillsAmount`, `iOwe`, `owedToMe`, `cards[]`, `categories[]`, `budgets[]` e `upcoming[]`.

---

## 💾 Dados e backups

- Banco SQLite: **`/data/controle-financeiro.db`** (persistente entre reinícios e atualizações).
- Os **backups do Home Assistant** incluem `/data` automaticamente — seus lançamentos estão cobertos.
- Para migrar/restaurar, basta colocar o arquivo `.db` de volta em `/data` e reiniciar o add-on.

---

## 🛠️ Desenvolvimento local

Estrutura do repositório:

```
controle_financeiro/            # raiz do repositório Git
├── repository.json             # metadados do repositório de add-ons (na raiz, exigido pelo HA)
├── README.md                   # esta documentação
├── .gitignore
├── scripts/
│   ├── make-icons.js           # gera icon.png / logo.png
│   └── smoke-test.js           # teste de ponta a ponta da API
└── addon/                      # pasta do add-on (contexto de build do Docker)
    ├── config.yaml             # manifesto do add-on
    ├── Dockerfile              # build multi-etapa (Vite + Node)
    ├── build.yaml              # imagens base por arquitetura
    ├── DOCS.md                 # documentação exibida na loja do HA
    ├── icon.png / logo.png     # ícones da loja
    ├── server/                 # backend Express + node:sqlite
    │   ├── entrypoint.sh       # entrypoint do contêiner
    │   └── src/                # rotas, auth, seed, relatórios
    └── web/                    # frontend React + Vite + Recharts
        └── src/                # páginas, componentes, styles
```

```powershell
# Backend (porta 3100)
cd addon/server
npm install
$env:DATA_DIR="$env:TEMP\cf-local"; $env:ALLOW_DEMO='1'
npm start

# Frontend em modo de desenvolvimento (porta 5173, com proxy para :3100)
cd addon/web
npm install
npm run dev

# Build de produção → gera addon/server/public
cd addon/web
npm run build

# Ícones da loja e teste de ponta a ponta (raiz do projeto)
node scripts/make-icons.js
node scripts/smoke-test.js      # requer o backend rodando com ALLOW_DEMO=1
```

- Requisitos: **Node.js ≥ 22.5** (testado com Node 24). Sem dependências nativas.
- **Atalho no Windows:** execute `iniciar-servidor.bat` na raiz — ele instala dependências, builda o frontend na primeira vez e sobe o servidor em `http://localhost:3100` (pare com Ctrl+C).
- Para publicar: faça push desta pasta no GitHub e adicione a URL do repositório no Home Assistant (**Configuração → Add-ons → Repositórios**).

---

## 📄 Atualizações

Para publicar alterações, basta commitar e enviar (`git push`) para `https://github.com/Gilkal3d/controle-financeiro-ha` — o Home Assistant baixa as atualizações pela página do add-on.
