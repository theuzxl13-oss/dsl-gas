import { movementsQuery } from './stock.js';
import { sessionSummary, METHOD_LABELS, TYPE_LABELS, METHODS } from './cash.js';
import { ROLE_LABELS } from '../permissions.js';
import { brDate } from '../utils/time.js';
import { brl, num } from '../utils/money.js';
import { formatDocument } from '../utils/documents.js';
import { badRequest } from '../utils/errors.js';

// Cada relatório retorna: { title, subtitle, columns: [{key,label,type}], rows, summary: [{label,value}] }
// Tipos de coluna: text | int | money | date | datetime

const period = (f) => (f.from || f.to ? `Período: ${f.from ? brDate(f.from) : 'início'} a ${f.to ? brDate(f.to) : 'hoje'}` : 'Período: todo o histórico');
const range = (col, f, where, p) => {
  if (f.from) { where.push(`${col} >= @from`); p.from = f.from; }
  if (f.to) { where.push(`${col} <= @to`); p.to = `${f.to} 23:59:59`; }
};
const W = (where) => (where.length ? 'WHERE ' + where.join(' AND ') : '');

function stock(db, f) {
  const where = [], p = {};
  if (f.category_id) { where.push('p.category_id = @cat'); p.cat = Number(f.category_id); }
  if (f.status === 'ALERTA') where.push('p.quantity <= p.min_stock');
  if (f.status === 'ZERADO') where.push('p.quantity <= 0');
  if (f.active !== 'all') where.push('p.active = 1');
  if (f.q) { where.push('(p.code LIKE @q OR p.description LIKE @q)'); p.q = `%${f.q}%`; }
  const rows = db.prepare(
    `SELECT p.code, p.description, c.name AS category, p.unit, p.quantity, p.min_stock, p.cost_cents, p.price_cents,
            p.quantity * p.cost_cents AS stock_value,
            CASE WHEN p.quantity <= 0 THEN 'Zerado' WHEN p.quantity <= p.min_stock THEN 'Baixo' ELSE 'Normal' END AS status
       FROM products p LEFT JOIN categories c ON c.id = p.category_id ${W(where)} ORDER BY p.description`
  ).all(p);
  const totalCost = rows.reduce((a, r) => a + Math.max(r.quantity, 0) * r.cost_cents, 0);
  const totalSale = rows.reduce((a, r) => a + Math.max(r.quantity, 0) * r.price_cents, 0);
  return {
    title: 'Relatório de Estoque', subtitle: `Posição atual`,
    columns: [
      { key: 'code', label: 'Código' }, { key: 'description', label: 'Descrição' }, { key: 'category', label: 'Categoria' },
      { key: 'unit', label: 'Un' }, { key: 'quantity', label: 'Qtd', type: 'int' }, { key: 'min_stock', label: 'Mín.', type: 'int' },
      { key: 'cost_cents', label: 'Custo', type: 'money' }, { key: 'price_cents', label: 'Preço', type: 'money' },
      { key: 'stock_value', label: 'Valor (custo)', type: 'money' }, { key: 'status', label: 'Situação' },
    ],
    rows,
    summary: [
      { label: 'Produtos', value: num(rows.length) },
      { label: 'Em alerta (≤ mínimo)', value: num(rows.filter((r) => r.status !== 'Normal').length) },
      { label: 'Valor em estoque (custo)', value: brl(totalCost) },
      { label: 'Valor em estoque (venda)', value: brl(totalSale) },
    ],
  };
}

function movements(db, f) {
  const rows = movementsQuery(db, { ...f, limit: 5000 }).map((m) => ({
    ...m, type_label: m.type === 'ENTRADA' ? 'Entrada' : 'Saída', product: `${m.product_code} - ${m.product_description}`,
    status: m.reversed ? 'Estornada' : m.reversal_of ? `Estorno de #${m.reversal_of}` : '',
  }));
  const ins = rows.filter((r) => r.type === 'ENTRADA').reduce((a, r) => a + r.quantity, 0);
  const outs = rows.filter((r) => r.type === 'SAIDA').reduce((a, r) => a + r.quantity, 0);
  return {
    title: 'Relatório de Movimentações de Estoque', subtitle: period(f),
    columns: [
      { key: 'id', label: '#', type: 'int' }, { key: 'created_at', label: 'Data/hora', type: 'datetime' }, { key: 'product', label: 'Produto' },
      { key: 'type_label', label: 'Tipo' }, { key: 'quantity', label: 'Qtd', type: 'int' }, { key: 'balance_before', label: 'Saldo ant.', type: 'int' },
      { key: 'balance_after', label: 'Saldo post.', type: 'int' }, { key: 'reason', label: 'Motivo' }, { key: 'user_name', label: 'Responsável' },
      { key: 'authorized_by_name', label: 'Autorizado por' }, { key: 'status', label: 'Obs.' },
    ],
    rows,
    summary: [
      { label: 'Movimentações', value: num(rows.length) },
      { label: 'Unidades entradas', value: num(ins) }, { label: 'Unidades saídas', value: num(outs) },
    ],
  };
}

function employees(db, f) {
  const where = [], p = {};
  if (f.role) { where.push('u.role = @role'); p.role = f.role; }
  if (f.active === '1' || f.active === '0') { where.push('u.active = @a'); p.a = Number(f.active); }
  const sp = [];
  if (f.from) sp.push('s.created_at >= @from');
  if (f.to) sp.push('s.created_at <= @to');
  if (f.from) p.from = f.from;
  if (f.to) p.to = `${f.to} 23:59:59`;
  const sc = sp.length ? ' AND ' + sp.join(' AND ') : '';
  const rows = db.prepare(
    `SELECT u.name, u.username, u.position, u.role, u.admission_date, u.active, u.last_login_at,
            (SELECT COUNT(*) FROM sales s WHERE s.user_id = u.id AND s.status = 'CONCLUIDA'${sc}) AS sales_count,
            (SELECT COALESCE(SUM(total_cents),0) FROM sales s WHERE s.user_id = u.id AND s.status = 'CONCLUIDA'${sc}) AS sales_total
       FROM users u ${W(where)} ORDER BY u.name`
  ).all(p).map((r) => ({ ...r, role: ROLE_LABELS[r.role], active: r.active ? 'Ativo' : 'Inativo' }));
  return {
    title: 'Relatório de Funcionários', subtitle: `Vendas — ${period(f)}`,
    columns: [
      { key: 'name', label: 'Nome' }, { key: 'username', label: 'Usuário' }, { key: 'position', label: 'Cargo' },
      { key: 'role', label: 'Nível' }, { key: 'admission_date', label: 'Admissão', type: 'date' }, { key: 'active', label: 'Situação' },
      { key: 'last_login_at', label: 'Último acesso', type: 'datetime' }, { key: 'sales_count', label: 'Vendas', type: 'int' },
      { key: 'sales_total', label: 'Total vendido', type: 'money' },
    ],
    rows,
    summary: [
      { label: 'Funcionários', value: num(rows.length) },
      { label: 'Total vendido', value: brl(rows.reduce((a, r) => a + r.sales_total, 0)) },
    ],
  };
}

function clients(db, f) {
  const where = [], p = {};
  range('c.created_at', f, where, p);
  if (f.type) { where.push('c.type = @type'); p.type = f.type; }
  if (f.city) { where.push('c.city LIKE @city'); p.city = `%${f.city}%`; }
  const rows = db.prepare(
    `SELECT c.name, c.type, c.document, c.phone, c.whatsapp, c.email, c.city, c.state, c.created_at,
            (SELECT COUNT(*) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONCLUIDA') AS purchases,
            (SELECT COALESCE(SUM(total_cents),0) FROM sales s WHERE s.client_id = c.id AND s.status = 'CONCLUIDA') AS purchases_total
       FROM clients c ${W(where)} ORDER BY c.name`
  ).all(p).map((r) => ({ ...r, document: r.document ? formatDocument(r.document) : '', city: [r.city, r.state].filter(Boolean).join('/') }));
  return {
    title: 'Relatório de Clientes', subtitle: f.from || f.to ? `Cadastrados — ${period(f)}` : 'Todos os clientes',
    columns: [
      { key: 'name', label: 'Nome/Razão social' }, { key: 'type', label: 'Tipo' }, { key: 'document', label: 'CPF/CNPJ' },
      { key: 'phone', label: 'Telefone' }, { key: 'whatsapp', label: 'WhatsApp' }, { key: 'email', label: 'E-mail' },
      { key: 'city', label: 'Cidade/UF' }, { key: 'created_at', label: 'Cadastro', type: 'date' },
      { key: 'purchases', label: 'Compras', type: 'int' }, { key: 'purchases_total', label: 'Total comprado', type: 'money' },
    ],
    rows,
    summary: [
      { label: 'Clientes', value: num(rows.length) },
      { label: 'Total comprado', value: brl(rows.reduce((a, r) => a + r.purchases_total, 0)) },
    ],
  };
}

function cash(db, f) {
  const where = [], p = {};
  range('s.opened_at', f, where, p);
  if (f.operator_id) { where.push('s.operator_id = @op'); p.op = Number(f.operator_id); }
  if (f.status) { where.push('s.status = @st'); p.st = f.status; }
  const rows = db.prepare(
    `SELECT s.*, o.name AS operator_name, cb.name AS closed_by_name FROM cash_sessions s JOIN users o ON o.id = s.operator_id
       LEFT JOIN users cb ON cb.id = s.closed_by ${W(where)} ORDER BY s.id DESC`
  ).all(p).map((s) => {
    const sum = sessionSummary(db, s.id);
    return { ...s, total_in: sum.totalIn, total_out: sum.totalOut, expected: s.expected_cents ?? sum.expectedCash, status: s.status === 'ABERTO' ? 'Aberto' : 'Fechado' };
  });
  return {
    title: 'Relatório de Caixas', subtitle: period(f),
    columns: [
      { key: 'id', label: 'Caixa', type: 'int' }, { key: 'operator_name', label: 'Operador' }, { key: 'opened_at', label: 'Abertura', type: 'datetime' },
      { key: 'closed_at', label: 'Fechamento', type: 'datetime' }, { key: 'opening_cents', label: 'Inicial', type: 'money' },
      { key: 'total_in', label: 'Entradas', type: 'money' }, { key: 'total_out', label: 'Saídas', type: 'money' },
      { key: 'expected', label: 'Esperado (dinheiro)', type: 'money' }, { key: 'counted_cents', label: 'Contado', type: 'money' },
      { key: 'difference_cents', label: 'Diferença', type: 'money' }, { key: 'closed_by_name', label: 'Fechado por' }, { key: 'status', label: 'Status' },
    ],
    rows,
    summary: [
      { label: 'Caixas', value: num(rows.length) },
      { label: 'Total de entradas', value: brl(rows.reduce((a, r) => a + r.total_in, 0)) },
      { label: 'Total de saídas', value: brl(rows.reduce((a, r) => a + r.total_out, 0)) },
      { label: 'Soma das diferenças', value: brl(rows.reduce((a, r) => a + (r.difference_cents || 0), 0)) },
    ],
  };
}

/** Indicadores financeiros consolidados de um período. */
export function financialTotals(db, f = {}) {
  const where = [], p = {};
  range('t.created_at', f, where, p);
  const byType = db.prepare(
    `SELECT t.type, t.direction, SUM(t.amount_cents) AS total, COUNT(*) AS n FROM cash_transactions t ${W(where)} GROUP BY t.type, t.direction`
  ).all(p);
  const byMethod = db.prepare(
    `SELECT t.payment_method, SUM(CASE WHEN direction='E' THEN amount_cents ELSE 0 END) AS total_in,
            SUM(CASE WHEN direction='S' THEN amount_cents ELSE 0 END) AS total_out
       FROM cash_transactions t ${W(where)} GROUP BY t.payment_method`
  ).all(p);
  const sw = [], sp = {};
  range('s.created_at', f, sw, sp);
  sw.push(`s.status = 'CONCLUIDA'`);
  const sales = db.prepare(
    `SELECT COUNT(*) AS n, COALESCE(SUM(s.total_cents),0) AS revenue, COALESCE(SUM(s.discount_cents),0) AS discounts,
            COALESCE(SUM((SELECT SUM(i.quantity * i.unit_cost_cents) FROM sale_items i WHERE i.sale_id = s.id)),0) AS cogs
       FROM sales s ${W(sw)}`
  ).get(sp);
  const t = (type, dir) => byType.filter((r) => r.type === type && (!dir || r.direction === dir)).reduce((a, r) => a + r.total, 0);
  const totalIn = byType.filter((r) => r.direction === 'E').reduce((a, r) => a + r.total, 0);
  const totalOut = byType.filter((r) => r.direction === 'S').reduce((a, r) => a + r.total, 0);
  // Estornos de vendas já são refletidos em "sales" (venda cancelada não entra); demais estornos ajustam o resultado.
  const otherReversals = db.prepare(
    `SELECT COALESCE(SUM(CASE WHEN t.direction='E' THEN t.amount_cents ELSE -t.amount_cents END),0) AS v
       FROM cash_transactions t ${W([...where, `t.type = 'ESTORNO'`, 't.sale_id IS NULL'])}`
  ).get(p).v;
  const receipts = t('RECEBIMENTO') + t('ENTRADA');
  const expenses = t('DESPESA') + t('SAIDA');
  return {
    revenue: sales.revenue, salesCount: sales.n, discounts: sales.discounts, cogs: sales.cogs,
    grossProfit: sales.revenue - sales.cogs, receipts, expenses,
    withdrawals: t('SANGRIA'), supplies: t('REFORCO'), reversals: t('ESTORNO'),
    result: sales.revenue - sales.cogs + receipts - expenses + otherReversals,
    totalIn, totalOut, net: totalIn - totalOut, byMethod, byType,
  };
}

function financial(db, f) {
  const where = [], p = {};
  range('t.created_at', f, where, p);
  if (f.type) { where.push('t.type = @type'); p.type = f.type; }
  if (f.payment_method) { where.push('t.payment_method = @pm'); p.pm = f.payment_method; }
  if (f.direction) { where.push('t.direction = @dir'); p.dir = f.direction; }
  const rows = db.prepare(
    `SELECT t.*, u.name AS user_name, c.name AS client_name FROM cash_transactions t JOIN users u ON u.id = t.user_id
       LEFT JOIN clients c ON c.id = t.client_id ${W(where)} ORDER BY t.id DESC LIMIT 20000`
  ).all(p).map((r) => ({
    ...r, type_label: TYPE_LABELS[r.type], method_label: METHOD_LABELS[r.payment_method],
    in_cents: r.direction === 'E' ? r.amount_cents : null, out_cents: r.direction === 'S' ? r.amount_cents : null,
    obs: r.reversed ? `Estornado: ${r.reversal_reason || ''}` : r.reversal_reason || '',
  }));
  const tot = financialTotals(db, f);
  const summary = [
    { label: 'Faturamento (vendas)', value: brl(tot.revenue) },
    { label: 'Custo das mercadorias vendidas', value: brl(tot.cogs) },
    { label: 'Lucro bruto', value: brl(tot.grossProfit) },
    { label: 'Recebimentos/entradas', value: brl(tot.receipts) },
    { label: 'Despesas/saídas', value: brl(tot.expenses) },
    { label: 'Resultado do período', value: brl(tot.result) },
    { label: 'Sangrias', value: brl(tot.withdrawals) },
    { label: 'Reforços', value: brl(tot.supplies) },
  ];
  for (const m of METHODS) {
    const r = tot.byMethod.find((x) => x.payment_method === m);
    summary.push({ label: `Saldo ${METHOD_LABELS[m]}`, value: brl((r?.total_in || 0) - (r?.total_out || 0)) });
  }
  return {
    title: 'Relatório Financeiro', subtitle: period(f),
    columns: [
      { key: 'id', label: '#', type: 'int' }, { key: 'created_at', label: 'Data/hora', type: 'datetime' },
      { key: 'cash_session_id', label: 'Caixa', type: 'int' }, { key: 'type_label', label: 'Tipo' },
      { key: 'description', label: 'Descrição' }, { key: 'method_label', label: 'Forma' }, { key: 'client_name', label: 'Cliente' },
      { key: 'in_cents', label: 'Entrada', type: 'money' }, { key: 'out_cents', label: 'Saída', type: 'money' },
      { key: 'user_name', label: 'Responsável' }, { key: 'obs', label: 'Obs.' },
    ],
    rows, summary, totals: tot,
  };
}

function sales(db, f) {
  const where = [], p = {};
  range('s.created_at', f, where, p);
  if (f.status) { where.push('s.status = @st'); p.st = f.status; }
  if (f.payment_method) { where.push('s.payment_method = @pm'); p.pm = f.payment_method; }
  if (f.user_id) { where.push('s.user_id = @uid'); p.uid = Number(f.user_id); }
  const rows = db.prepare(
    `SELECT s.*, c.name AS client_name, u.name AS user_name,
            (SELECT SUM(i.quantity * i.unit_cost_cents) FROM sale_items i WHERE i.sale_id = s.id) AS cost_cents
       FROM sales s LEFT JOIN clients c ON c.id = s.client_id JOIN users u ON u.id = s.user_id ${W(where)} ORDER BY s.id DESC`
  ).all(p).map((r) => ({ ...r, method_label: METHOD_LABELS[r.payment_method], status_label: r.status === 'CONCLUIDA' ? 'Concluída' : 'Cancelada' }));
  const ok = rows.filter((r) => r.status === 'CONCLUIDA');
  const total = ok.reduce((a, r) => a + r.total_cents, 0);
  return {
    title: 'Relatório de Vendas', subtitle: period(f),
    columns: [
      { key: 'id', label: 'Venda', type: 'int' }, { key: 'created_at', label: 'Data/hora', type: 'datetime' },
      { key: 'client_name', label: 'Cliente' }, { key: 'user_name', label: 'Vendedor' }, { key: 'method_label', label: 'Pagamento' },
      { key: 'subtotal_cents', label: 'Subtotal', type: 'money' }, { key: 'discount_cents', label: 'Desconto', type: 'money' },
      { key: 'total_cents', label: 'Total', type: 'money' }, { key: 'cost_cents', label: 'Custo', type: 'money' },
      { key: 'status_label', label: 'Status' }, { key: 'cancel_reason', label: 'Motivo cancelamento' },
    ],
    rows,
    summary: [
      { label: 'Vendas concluídas', value: num(ok.length) },
      { label: 'Canceladas', value: num(rows.length - ok.length) },
      { label: 'Faturamento', value: brl(total) },
      { label: 'Ticket médio', value: brl(ok.length ? Math.round(total / ok.length) : 0) },
      { label: 'Lucro bruto', value: brl(total - ok.reduce((a, r) => a + (r.cost_cents || 0), 0)) },
    ],
  };
}

export function cashSessionReport(db, id) {
  const sum = sessionSummary(db, id);
  const s = db.prepare(
    `SELECT s.*, o.name AS operator_name, cb.name AS closed_by_name, a.name AS authorized_by_name FROM cash_sessions s
       JOIN users o ON o.id = s.operator_id LEFT JOIN users cb ON cb.id = s.closed_by LEFT JOIN users a ON a.id = s.authorized_by WHERE s.id = ?`
  ).get(id);
  const rows = db.prepare(
    `SELECT t.*, u.name AS user_name FROM cash_transactions t JOIN users u ON u.id = t.user_id WHERE t.cash_session_id = ? ORDER BY t.id`
  ).all(id).map((r) => ({
    ...r, type_label: TYPE_LABELS[r.type], method_label: METHOD_LABELS[r.payment_method],
    in_cents: r.direction === 'E' ? r.amount_cents : null, out_cents: r.direction === 'S' ? r.amount_cents : null,
    obs: r.reversed ? 'Estornado' : '',
  }));
  const fmtDT = (v) => (v ? `${brDate(v)} ${v.slice(11, 16)}` : '-');
  const expected = s.expected_cents ?? sum.expectedCash;
  const summary = [
    { label: 'Operador', value: s.operator_name },
    { label: 'Abertura', value: fmtDT(s.opened_at) },
    { label: 'Valor inicial', value: brl(s.opening_cents) },
    { label: 'Fechamento', value: fmtDT(s.closed_at) },
    { label: 'Responsável pelo fechamento', value: s.closed_by_name || '-' },
    { label: 'Vendas', value: `${sum.sales.n} — ${brl(sum.sales.total)}` },
    { label: 'Total de entradas', value: brl(sum.totalIn) },
    { label: 'Total de saídas', value: brl(sum.totalOut) },
  ];
  for (const m of METHODS) {
    const b = sum.byMethod[m];
    summary.push({ label: `${METHOD_LABELS[m]} (entradas / saídas / líquido)`, value: `${brl(b.in)} / ${brl(b.out)} / ${brl(b.net)}` });
  }
  summary.push(
    { label: 'Saldo esperado em dinheiro', value: brl(expected) },
    { label: 'Valor contado', value: s.counted_cents == null ? '-' : brl(s.counted_cents) },
    { label: 'Diferença', value: s.difference_cents == null ? '-' : brl(s.difference_cents) },
  );
  if (s.authorized_by_name) summary.push({ label: 'Abertura autorizada por', value: s.authorized_by_name });
  return {
    title: `Relatório do Caixa #${s.id}`, subtitle: s.status === 'ABERTO' ? 'Caixa em aberto (parcial)' : 'Caixa fechado',
    columns: [
      { key: 'id', label: '#', type: 'int' }, { key: 'created_at', label: 'Data/hora', type: 'datetime' },
      { key: 'type_label', label: 'Tipo' }, { key: 'description', label: 'Descrição' }, { key: 'method_label', label: 'Forma' },
      { key: 'in_cents', label: 'Entrada', type: 'money' }, { key: 'out_cents', label: 'Saída', type: 'money' },
      { key: 'user_name', label: 'Responsável' }, { key: 'obs', label: 'Obs.' },
    ],
    rows, summary,
  };
}

export const REPORTS = { estoque: stock, movimentacoes: movements, funcionarios: employees, clientes: clients, caixa: cash, financeiro: financial, vendas: sales };

export function buildReport(db, type, filters) {
  const fn = REPORTS[type];
  if (!fn) throw badRequest('Relatório inválido');
  for (const k of ['from', 'to']) if (filters[k] && !/^\d{4}-\d{2}-\d{2}$/.test(filters[k])) throw badRequest('Data inválida no filtro');
  return fn(db, filters);
}
