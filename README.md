# Gestor ERP

Sistema de gestão empresarial (ERP) web, em português do Brasil, com **controle de estoque, entradas e saídas,
vendas (PDV), clientes, funcionários com permissões, fluxo de caixa, dashboard, relatórios (PDF/Excel), auditoria e backup**.

- Backend: Node.js 20+ · Express 5 · SQLite (better-sqlite3, modo WAL) · zod
- Frontend: React 19 · Vite · Chart.js — responsivo (desktop, tablet e celular)
- Segurança: senhas com **scrypt**, sessões no servidor com cookie `httpOnly`/`SameSite=Strict`, proteção CSRF,
  bloqueio por tentativas, permissões verificadas no backend, auditoria imutável
- Testes: Vitest + Supertest (57 testes de integração da API)

A arquitetura, o modelo de dados, as regras de consistência e a matriz de permissões estão em
[`docs/ARQUITETURA.md`](docs/ARQUITETURA.md).

## Demonstração online (GitHub Pages)

A pasta `docs/` contém uma **versão de demonstração estática** que roda inteiramente no navegador: o mesmo código de rotas,
regras e validações do servidor é executado no browser sobre um SQLite em JavaScript (sql.js), com 30 dias de dados de exemplo
de uma distribuidora de gás e água. Os dados ficam salvos só no navegador de quem acessa (botão "Restaurar dados de exemplo").

Usuários da demo: `admin / Admin1234`, `gerente / Gerente123`, `caixa / Caixa1234`.

Para publicar: no GitHub, **Settings → Pages → Build and deployment → Source: Deploy from a branch**, escolha o branch e a pasta
**`/docs`**. Para atualizar a demo após mudanças: `npm run build:demo` (gera `docs/demo`).

Diferenças da demo em relação ao sistema real: não há servidor (nada é compartilhado entre usuários/dispositivos), o custo do
hash de senha é reduzido e os backups ficam apenas na memória da aba. **Não use a demo com dados reais.**

## Instalação e execução

Requisitos: Node.js 20 ou superior.

```bash
npm install          # instala dependências (inclui as do build do frontend)
npm run build        # compila o frontend em client/dist
npm start            # inicia em http://localhost:3000
```

No **primeiro início** o sistema cria o usuário `admin` com senha aleatória exibida no console
(ou use `ADMIN_PASSWORD=...` para defini-la). A troca de senha é exigida no primeiro acesso.

### Desenvolvimento

```bash
npm run dev:server   # API em :3000 com reinício automático
npm run dev:client   # frontend em :5173 (proxy para a API)
npm test             # testes automatizados
```

### Variáveis de ambiente

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP |
| `DB_PATH` | `data/erp.db` | Arquivo do banco |
| `BACKUP_DIR` | `data/backups` | Pasta dos backups |
| `BACKUP_INTERVAL_HOURS` | `24` | Intervalo do backup automático (0 desativa) |
| `BACKUP_KEEP` | `30` | Quantidade de backups mantidos |
| `TZ` | `America/Sao_Paulo` | Fuso horário das datas gravadas |
| `SESSION_HOURS` / `SESSION_IDLE_MINUTES` | `12` / `120` | Validade máxima e por inatividade da sessão |
| `COOKIE_SECURE` | `false` | Use `true` em produção com HTTPS (também ativa HSTS) |
| `TRUST_PROXY` | `false` | `true` atrás de proxy reverso (nginx etc.) |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / aleatória | Administrador inicial |
| `COMPANY_NAME` | `Gestor ERP` | Nome no cabeçalho dos relatórios |

### Produção

Execute atrás de um proxy reverso com HTTPS (nginx, Caddy) e defina `COOKIE_SECURE=true` e `TRUST_PROXY=true`.
Use um gerenciador de processos (systemd, pm2) e mantenha a pasta `data/` em disco persistente com cópia externa dos backups.

## Módulos

| Módulo | O que faz |
|---|---|
| **Dashboard** | Faturamento do dia/mês, entradas e saídas de caixa, produtos, estoque baixo, clientes, funcionários, situação do caixa, gráfico de 30 dias, últimas movimentações e lançamentos, mais vendidos |
| **Produtos** | Código, descrição, categoria, unidade, quantidade, estoque mínimo, custo, preço, margem, alertas, histórico de movimentações e de alterações |
| **Entradas e saídas** | Registro com responsável, data/hora, motivo e observação; custo médio ponderado nas entradas; bloqueio de saída sem saldo com **autorização de gerente**; estorno com justificativa |
| **Vendas (PDV)** | Busca de produtos, carrinho, cliente, desconto, forma de pagamento, troco; baixa o estoque e lança no caixa na mesma transação; cancelamento com justificativa devolve estoque e estorna o caixa |
| **Clientes** | PF/PJ, nome/razão social, CPF/CNPJ validados, telefone, WhatsApp (link direto), e-mail, endereço, observações, data de cadastro, histórico de compras, recebimentos e alterações |
| **Funcionários** | Dados pessoais, cargo, admissão, usuário e senha individuais, nível (administrador/gerente/funcionário), permissões individuais, redefinição de senha, auditoria |
| **Fluxo de caixa** | Abertura (operador, data/hora, valor inicial), vendas, recebimentos, entradas, despesas, saídas, sangrias e reforços em dinheiro/PIX/crédito/débito; fechamento com esperado, contado, diferença, resumo por forma de pagamento e relatório PDF; um caixa por operador salvo autorização |
| **Relatórios** | Estoque, movimentações, vendas, financeiro (faturamento, CMV, lucro bruto, resultado), caixas, clientes e funcionários — com filtros e exportação **PDF** e **Excel** |
| **Auditoria** | Todas as operações (logins, cadastros, alterações com antes/depois, estornos, exportações, backups) |
| **Backup** | Backup automático (início + periódico) e manual, com download |

## Regras de integridade

- O saldo de estoque **só** muda por movimentação; cada movimentação grava saldo anterior e posterior.
- Venda, baixa de estoque e lançamento no caixa ocorrem em uma única transação de banco.
- Registros financeiros, vendas, movimentações e logs **não podem ser excluídos nem ter valores alterados** —
  isso é imposto por *triggers* no próprio banco, além de não existir rota de exclusão na API. Correções são feitas por estorno com justificativa.
- Saídas de dinheiro (sangria, despesa, estorno) não podem exceder o dinheiro disponível no caixa.
- Preços de venda vêm sempre do cadastro no servidor (o cliente não consegue alterar o preço enviado).

## Backup e restauração

- Backups: `data/backups/erp-AAAAMMDD-HHMMSS-<tipo>.db` (gerados com a API de backup online do SQLite, consistentes mesmo com o sistema em uso).
- Manual pela interface (menu **Backup**) ou pelo terminal: `npm run backup`.
- **Restauração**: pare o servidor, substitua `data/erp.db` pelo arquivo de backup (remova `erp.db-wal` e `erp.db-shm`, se existirem) e inicie novamente.
  A restauração não é oferecida pela interface de propósito, para evitar sobrescrita acidental de dados financeiros.

## Recuperação de acesso

Se o administrador perder a senha: `npm run reset-password -- admin NovaSenha123` (exige acesso ao servidor;
a troca de senha será exigida no próximo login e a operação é auditada).

## Decisões e limitações conhecidas

- **Quantidades inteiras**: o estoque trabalha com unidades inteiras (UN, CX, botijão...). Produtos fracionados (ex.: 1,5 kg) devem
  ser cadastrados em uma unidade menor (ex.: gramas). Suporte a decimais pode ser adicionado convertendo a coluna para milésimos.
- **Banco SQLite**: adequado para uma empresa com um servidor e dezenas de usuários simultâneos. Para múltiplas filiais
  com servidores distintos, a camada SQL pode ser migrada para PostgreSQL.
- **Fiscal**: o sistema não emite NF-e/NFC-e nem integra com TEF/maquininhas; formas de pagamento são registradas manualmente.
- Os campos de data usam o seletor nativo do navegador, que exibe DD/MM/AAAA em navegadores configurados em português.
