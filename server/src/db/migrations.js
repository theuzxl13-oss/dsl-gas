// Migrações versionadas. Cada item é aplicado uma única vez (controle por PRAGMA user_version).
// Nunca altere uma migração já publicada: adicione uma nova ao final da lista.

export const migrations = [
  // 1 — esquema inicial
  `
  CREATE TABLE users (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    name                  TEXT    NOT NULL,
    cpf                   TEXT    UNIQUE,
    birth_date            TEXT,
    phone                 TEXT,
    email                 TEXT,
    address               TEXT,
    position              TEXT,
    admission_date        TEXT,
    username              TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    password_hash         TEXT    NOT NULL,
    role                  TEXT    NOT NULL CHECK (role IN ('admin','gerente','funcionario')),
    active                INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    must_change_password  INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0,1)),
    failed_attempts       INTEGER NOT NULL DEFAULT 0,
    locked_until          TEXT,
    last_login_at         TEXT,
    created_at            TEXT    NOT NULL,
    updated_at            TEXT    NOT NULL
  );

  CREATE TABLE user_permissions (
    user_id     INTEGER NOT NULL REFERENCES users(id),
    permission  TEXT    NOT NULL,
    granted     INTEGER NOT NULL CHECK (granted IN (0,1)),
    PRIMARY KEY (user_id, permission)
  );

  CREATE TABLE sessions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash  TEXT    NOT NULL UNIQUE,
    user_id     INTEGER NOT NULL REFERENCES users(id),
    created_at  TEXT    NOT NULL,
    last_seen_at TEXT   NOT NULL,
    expires_at  TEXT    NOT NULL,
    ip          TEXT,
    user_agent  TEXT
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE categories (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at  TEXT    NOT NULL
  );

  CREATE TABLE products (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    code         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
    description  TEXT    NOT NULL,
    category_id  INTEGER REFERENCES categories(id),
    unit         TEXT    NOT NULL DEFAULT 'UN',
    quantity     INTEGER NOT NULL DEFAULT 0,
    min_stock    INTEGER NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
    cost_cents   INTEGER NOT NULL DEFAULT 0 CHECK (cost_cents >= 0),
    price_cents  INTEGER NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
    active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at   TEXT    NOT NULL,
    updated_at   TEXT    NOT NULL
  );
  CREATE INDEX idx_products_category ON products(category_id);

  CREATE TABLE clients (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    type        TEXT    NOT NULL CHECK (type IN ('PF','PJ')),
    name        TEXT    NOT NULL,
    document    TEXT    UNIQUE,
    phone       TEXT,
    whatsapp    TEXT,
    email       TEXT,
    cep         TEXT,
    street      TEXT,
    number      TEXT,
    complement  TEXT,
    district    TEXT,
    city        TEXT,
    state       TEXT,
    notes       TEXT,
    active      INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL
  );
  CREATE INDEX idx_clients_name ON clients(name);

  CREATE TABLE cash_sessions (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    operator_id      INTEGER NOT NULL REFERENCES users(id),
    opened_by        INTEGER NOT NULL REFERENCES users(id),
    authorized_by    INTEGER REFERENCES users(id),
    opened_at        TEXT    NOT NULL,
    opening_cents    INTEGER NOT NULL CHECK (opening_cents >= 0),
    status           TEXT    NOT NULL DEFAULT 'ABERTO' CHECK (status IN ('ABERTO','FECHADO')),
    closed_at        TEXT,
    closed_by        INTEGER REFERENCES users(id),
    expected_cents   INTEGER,
    counted_cents    INTEGER,
    difference_cents INTEGER,
    summary_json     TEXT,
    notes            TEXT
  );
  CREATE INDEX idx_cash_sessions_operator ON cash_sessions(operator_id, status);

  CREATE TABLE sales (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    cash_session_id  INTEGER NOT NULL REFERENCES cash_sessions(id),
    client_id        INTEGER REFERENCES clients(id),
    user_id          INTEGER NOT NULL REFERENCES users(id),
    subtotal_cents   INTEGER NOT NULL CHECK (subtotal_cents >= 0),
    discount_cents   INTEGER NOT NULL DEFAULT 0 CHECK (discount_cents >= 0),
    total_cents      INTEGER NOT NULL CHECK (total_cents >= 0),
    payment_method   TEXT    NOT NULL CHECK (payment_method IN ('DINHEIRO','PIX','CREDITO','DEBITO')),
    status           TEXT    NOT NULL DEFAULT 'CONCLUIDA' CHECK (status IN ('CONCLUIDA','CANCELADA')),
    notes            TEXT,
    created_at       TEXT    NOT NULL,
    canceled_at      TEXT,
    canceled_by      INTEGER REFERENCES users(id),
    cancel_reason    TEXT
  );
  CREATE INDEX idx_sales_created ON sales(created_at);
  CREATE INDEX idx_sales_client ON sales(client_id);

  CREATE TABLE sale_items (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    sale_id          INTEGER NOT NULL REFERENCES sales(id),
    product_id       INTEGER NOT NULL REFERENCES products(id),
    quantity         INTEGER NOT NULL CHECK (quantity > 0),
    unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
    unit_cost_cents  INTEGER NOT NULL CHECK (unit_cost_cents >= 0),
    total_cents      INTEGER NOT NULL CHECK (total_cents >= 0)
  );
  CREATE INDEX idx_sale_items_sale ON sale_items(sale_id);

  CREATE TABLE stock_movements (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    product_id      INTEGER NOT NULL REFERENCES products(id),
    type            TEXT    NOT NULL CHECK (type IN ('ENTRADA','SAIDA')),
    quantity        INTEGER NOT NULL CHECK (quantity > 0),
    balance_before  INTEGER NOT NULL,
    balance_after   INTEGER NOT NULL,
    unit_cost_cents INTEGER,
    reason          TEXT    NOT NULL,
    notes           TEXT,
    user_id         INTEGER NOT NULL REFERENCES users(id),
    authorized_by   INTEGER REFERENCES users(id),
    sale_id         INTEGER REFERENCES sales(id),
    reversal_of     INTEGER REFERENCES stock_movements(id),
    reversed        INTEGER NOT NULL DEFAULT 0 CHECK (reversed IN (0,1)),
    created_at      TEXT    NOT NULL
  );
  CREATE INDEX idx_stock_movements_product ON stock_movements(product_id, created_at);
  CREATE INDEX idx_stock_movements_created ON stock_movements(created_at);

  CREATE TABLE cash_transactions (
    id               INTEGER PRIMARY KEY AUTOINCREMENT,
    cash_session_id  INTEGER NOT NULL REFERENCES cash_sessions(id),
    type             TEXT    NOT NULL CHECK (type IN ('VENDA','RECEBIMENTO','ENTRADA','DESPESA','SAIDA','SANGRIA','REFORCO','ESTORNO')),
    direction        TEXT    NOT NULL CHECK (direction IN ('E','S')),
    amount_cents     INTEGER NOT NULL CHECK (amount_cents > 0),
    payment_method   TEXT    NOT NULL CHECK (payment_method IN ('DINHEIRO','PIX','CREDITO','DEBITO')),
    description      TEXT    NOT NULL,
    client_id        INTEGER REFERENCES clients(id),
    sale_id          INTEGER REFERENCES sales(id),
    user_id          INTEGER NOT NULL REFERENCES users(id),
    reversal_of      INTEGER REFERENCES cash_transactions(id),
    reversed         INTEGER NOT NULL DEFAULT 0 CHECK (reversed IN (0,1)),
    reversal_reason  TEXT,
    created_at       TEXT    NOT NULL
  );
  CREATE INDEX idx_cash_tx_session ON cash_transactions(cash_session_id);
  CREATE INDEX idx_cash_tx_created ON cash_transactions(created_at);

  CREATE TABLE audit_logs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER REFERENCES users(id),
    action      TEXT    NOT NULL,
    entity      TEXT    NOT NULL,
    entity_id   INTEGER,
    before_json TEXT,
    after_json  TEXT,
    ip          TEXT,
    created_at  TEXT    NOT NULL
  );
  CREATE INDEX idx_audit_entity ON audit_logs(entity, entity_id);
  CREATE INDEX idx_audit_created ON audit_logs(created_at);

  -- ===== Imutabilidade de registros financeiros, de estoque e de auditoria =====
  CREATE TRIGGER trg_no_delete_cash_tx BEFORE DELETE ON cash_transactions
    BEGIN SELECT RAISE(ABORT, 'Registros financeiros não podem ser excluídos'); END;
  CREATE TRIGGER trg_no_update_cash_tx BEFORE UPDATE OF cash_session_id, type, direction, amount_cents, payment_method, sale_id, reversal_of, created_at ON cash_transactions
    BEGIN SELECT RAISE(ABORT, 'Registros financeiros não podem ser alterados'); END;
  CREATE TRIGGER trg_no_delete_sales BEFORE DELETE ON sales
    BEGIN SELECT RAISE(ABORT, 'Vendas não podem ser excluídas'); END;
  CREATE TRIGGER trg_no_update_sales BEFORE UPDATE OF cash_session_id, user_id, subtotal_cents, discount_cents, total_cents, payment_method, created_at ON sales
    BEGIN SELECT RAISE(ABORT, 'Valores de venda não podem ser alterados'); END;
  CREATE TRIGGER trg_no_delete_sale_items BEFORE DELETE ON sale_items
    BEGIN SELECT RAISE(ABORT, 'Itens de venda não podem ser excluídos'); END;
  CREATE TRIGGER trg_no_update_sale_items BEFORE UPDATE ON sale_items
    BEGIN SELECT RAISE(ABORT, 'Itens de venda não podem ser alterados'); END;
  CREATE TRIGGER trg_no_delete_cash_sessions BEFORE DELETE ON cash_sessions
    BEGIN SELECT RAISE(ABORT, 'Caixas não podem ser excluídos'); END;
  CREATE TRIGGER trg_no_delete_stock_mov BEFORE DELETE ON stock_movements
    BEGIN SELECT RAISE(ABORT, 'Movimentações de estoque não podem ser excluídas'); END;
  CREATE TRIGGER trg_no_update_stock_mov BEFORE UPDATE OF product_id, type, quantity, balance_before, balance_after, user_id, created_at ON stock_movements
    BEGIN SELECT RAISE(ABORT, 'Movimentações de estoque não podem ser alteradas'); END;
  CREATE TRIGGER trg_no_delete_audit BEFORE DELETE ON audit_logs
    BEGIN SELECT RAISE(ABORT, 'Logs de auditoria não podem ser excluídos'); END;
  CREATE TRIGGER trg_no_update_audit BEFORE UPDATE ON audit_logs
    BEGIN SELECT RAISE(ABORT, 'Logs de auditoria não podem ser alterados'); END;
  `,
];
