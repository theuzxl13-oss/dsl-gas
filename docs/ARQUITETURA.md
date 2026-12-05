# Arquitetura do Gestor ERP

## 1. Visão geral

```
┌────────────────────────────┐        HTTPS / JSON         ┌──────────────────────────────────────┐
│ Frontend SPA (React + Vite)│ ──────────────────────────▶ │ Backend API (Node.js + Express 5)    │
│ - menu lateral, dashboard  │  cookie de sessão httpOnly  │ - autenticação por sessão            │
│ - tabelas, filtros, gráficos│ ◀────────────────────────── │ - RBAC verificado em cada rota       │
│ - pt-BR, R$, DD/MM/AAAA    │                             │ - validação (zod) no servidor        │
└────────────────────────────┘                             │ - serviços de domínio transacionais  │
                                                           │ - relatórios PDF (pdfkit)/Excel      │
                                                           │   (exceljs)                          │
                                                           └──────────────┬───────────────────────┘
                                                                          │ better-sqlite3 (WAL)
                                                           ┌──────────────▼───────────────────────┐
                                                           │ SQLite (arquivo data/erp.db)         │
                                                           │ - FKs, CHECKs, índices               │
                                                           │ - triggers que impedem DELETE/UPDATE │
                                                           │   em registros financeiros e logs    │
                                                           │ - backups online (API de backup)     │
                                                           └──────────────────────────────────────┘
```

### Decisões técnicas e justificativas

| Decisão | Justificativa |
|---|---|
| **Node.js 20+ / Express 5** | Ecossistema maduro, erros assíncronos tratados nativamente pelo Express 5, um único runtime para backend, build e testes. |
| **SQLite (better-sqlite3) em modo WAL** | Banco relacional persistente, transacional (ACID), sem servidor extra para instalar. Transações síncronas do better-sqlite3 garantem que estoque, movimentação e caixa sejam gravados **atomicamente** — não existe estado intermediário. Atende muito bem pequenas e médias empresas (milhares de transações/dia). A camada SQL é padrão e pode ser migrada para PostgreSQL se necessário. |
| **Valores monetários em centavos (INTEGER)** | Elimina erros de arredondamento de ponto flutuante em somas financeiras. |
| **Hash de senha com scrypt** (`crypto.scrypt`, N=2^15, r=8, p=1, salt de 16 bytes) | Algoritmo *memory-hard* recomendado pela OWASP, nativo do Node (sem dependência nativa extra). Comparação em tempo constante (`timingSafeEqual`). |
| **Sessões no servidor + cookie httpOnly, SameSite=Strict** | Permite revogar sessões (logout, desativação de usuário, troca de senha) imediatamente, o que JWT não permite. O token é armazenado apenas como hash SHA-256 no banco. |
| **Proteção CSRF** | SameSite=Strict + exigência do cabeçalho `X-Requested-With` em toda requisição que altera dados (navegadores não enviam esse cabeçalho em requisições cross-site sem CORS, e o CORS não é habilitado). |
| **Bloqueio por tentativas de login** | 5 falhas → conta bloqueada por 15 min, mais limitador por IP. |
| **RBAC + permissões individuais** | Cada papel (administrador, gerente, funcionário) tem permissões padrão; o administrador pode conceder/revogar permissões por usuário. A verificação ocorre em **todas** as rotas no backend (`requirePermission`). |
| **Autorização de supervisor** | Operações excepcionais (saída sem saldo, segundo caixa simultâneo) exigem usuário+senha de quem possui a permissão de autorização; o autorizador fica gravado no registro e na auditoria. |
| **Registros financeiros imutáveis** | Não há rota de exclusão; triggers SQL bloqueiam `DELETE` em `cash_transactions`, `sales`, `sale_items`, `stock_movements` e `audit_logs`. Correções são feitas por **estorno** com justificativa obrigatória, gerando lançamento inverso. |
| **zod** | Validação declarativa de todo payload no servidor, mensagens em português. |
| **React + Vite** | SPA rápida, componentizada; build estático servido pelo próprio Express em produção (um único processo). |
| **Vitest + Supertest** | Testes automatizados de integração da API contra banco em memória. |

## 2. Modelo de dados

```
users ─┬─< user_permissions
       ├─< sessions
       ├─< stock_movements (user_id, authorized_by)
       ├─< cash_sessions (operator_id, opened_by, closed_by, authorized_by)
       ├─< cash_transactions (user_id)
       ├─< sales (user_id, canceled_by)
       └─< audit_logs (user_id)

categories ─< products ─< stock_movements
                     └─< sale_items >─ sales ─< cash_transactions
clients ─< sales
clients ─< cash_transactions (recebimentos)
cash_sessions ─< cash_transactions
cash_sessions ─< sales
cash_transactions ─ reversal_of ─> cash_transactions (estorno)
stock_movements  ─ reversal_of ─> stock_movements (estorno)
```

### Tabelas

| Tabela | Campos principais |
|---|---|
| `users` | nome, CPF, nascimento, telefone, e-mail, endereço, cargo, admissão, `username` (único), `password_hash`, `role` (admin/gerente/funcionario), ativo, troca de senha obrigatória, tentativas falhas, bloqueio |
| `user_permissions` | usuário, permissão, `granted` (1 concede / 0 revoga em relação ao papel) |
| `sessions` | hash do token, usuário, expiração, IP, user-agent |
| `categories` | nome (único), ativo |
| `products` | código (único), descrição, categoria, unidade, quantidade, estoque mínimo, custo (centavos), preço (centavos), ativo |
| `stock_movements` | produto, tipo (`ENTRADA`/`SAIDA`), quantidade, saldo anterior/posterior, motivo, observação, responsável, autorizado por, venda, estorno de, data/hora |
| `clients` | tipo (PF/PJ), nome/razão social, CPF/CNPJ (único, validado), telefone, WhatsApp, e-mail, endereço completo, observações, data de cadastro |
| `cash_sessions` | operador, abertura (data/hora, valor inicial, quem abriu, autorizado por), fechamento (esperado, contado, diferença, responsável, observação), status |
| `cash_transactions` | caixa, tipo (`VENDA`, `RECEBIMENTO`, `ENTRADA`, `DESPESA`, `SAIDA`, `SANGRIA`, `REFORCO`, `ESTORNO`), direção (E/S), valor, forma de pagamento (DINHEIRO/PIX/CREDITO/DEBITO), descrição, cliente, venda, estorno de, estornado (flag), justificativa |
| `sales` | caixa, cliente, vendedor, subtotal, desconto, total, forma de pagamento, status (`CONCLUIDA`/`CANCELADA`), cancelamento (quem, quando, justificativa) |
| `sale_items` | venda, produto, quantidade, preço unitário, custo unitário, total |
| `audit_logs` | usuário, ação, entidade, id, dados antes/depois (JSON), IP, data/hora |

## 3. Regras de consistência

1. **Estoque só muda por movimentação.** O campo `products.quantity` nunca é editado diretamente pelo cadastro; toda alteração gera `stock_movements` com saldo anterior/posterior, dentro da mesma transação.
2. **Saída sem saldo** é rejeitada (HTTP 409) a menos que venha acompanhada de autorização válida de um usuário com `estoque.autorizar_negativo`.
3. **Venda** = transação única que: valida caixa aberto do operador → baixa estoque (movimentações `SAIDA` motivo "Venda") → cria venda e itens → lança `VENDA` no caixa.
4. **Cancelamento de venda** exige justificativa: devolve estoque (movimentações `ENTRADA` motivo "Estorno de venda"), lança `ESTORNO` no caixa aberto e marca a venda como cancelada. Nada é apagado.
5. **Estorno de lançamento de caixa** cria lançamento inverso no caixa aberto do usuário e marca o original como estornado.
6. **Caixa:** um operador só pode ter um caixa aberto, salvo autorização (`caixa.autorizar_multiplo`). Saldo esperado em dinheiro = valor inicial + entradas em dinheiro − saídas em dinheiro. Fechamento grava esperado, contado, diferença e resumo por forma de pagamento.
7. **Sangria** não pode exceder o saldo em dinheiro do caixa.

## 4. Permissões

| Permissão | Admin | Gerente | Funcionário |
|---|:-:|:-:|:-:|
| dashboard.ver | ✔ | ✔ | ✔ |
| produtos.ver / produtos.editar | ✔ | ✔ | ver |
| estoque.movimentar | ✔ | ✔ | ✔ |
| estoque.autorizar_negativo | ✔ | ✔ | |
| estoque.estornar | ✔ | ✔ | |
| clientes.ver / clientes.editar | ✔ | ✔ | ✔ |
| funcionarios.ver | ✔ | ✔ | |
| funcionarios.editar | ✔ | | |
| caixa.operar | ✔ | ✔ | ✔ |
| caixa.ver_todos | ✔ | ✔ | |
| caixa.autorizar_multiplo | ✔ | ✔ | |
| caixa.estornar / vendas.cancelar | ✔ | ✔ | |
| vendas.registrar | ✔ | ✔ | ✔ |
| relatorios.ver | ✔ | ✔ | |
| auditoria.ver | ✔ | | |
| backup.gerenciar | ✔ | | |

## 5. Plano de execução (realizado)

1. Fundação: estrutura do projeto, banco + migrações, triggers de imutabilidade.
2. Segurança: hash scrypt, sessões, login/logout, bloqueio, RBAC, auditoria.
3. Funcionários e permissões.
4. Produtos, categorias e movimentações de estoque (com autorização).
5. Clientes (validação de CPF/CNPJ).
6. Caixa (abertura, lançamentos, sangria/reforço, estorno, fechamento) e vendas.
7. Dashboard e relatórios com exportação PDF/Excel.
8. Backup (manual e automático diário).
9. Frontend completo.
10. Testes automatizados por módulo + verificação no navegador.
