// Dados de demonstração: distribuidora de gás e água com 30 dias de movimento.
// Usa os serviços reais do servidor (vendas, caixa, estoque), com um relógio simulado para gerar o histórico.
import { hashPassword } from '../../server/src/utils/password.js';
import { applyMovement } from '../../server/src/services/stock.js';
import { openSession, addTransaction, closeSession, sessionSummary } from '../../server/src/services/cash.js';
import { createSale } from '../../server/src/services/sales.js';
import { audit } from '../../server/src/services/audit.js';
import { now } from '../../server/src/utils/time.js';

export const DEMO_USERS = [
  { username: 'admin', password: 'Admin1234', name: 'Ana Ribeiro', role: 'admin', position: 'Proprietária' },
  { username: 'gerente', password: 'Gerente123', name: 'Carlos Mendes', role: 'gerente', position: 'Gerente de loja' },
  { username: 'caixa', password: 'Caixa1234', name: 'Juliana Souza', role: 'funcionario', position: 'Operadora de caixa' },
  { username: 'entregador', password: 'Entrega123', name: 'Rafael Lima', role: 'funcionario', position: 'Entregador' },
];

let seed = 42;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

function cpf() {
  const n = Array.from({ length: 9 }, () => int(0, 9));
  for (const t of [9, 10]) {
    const s = n.reduce((a, d, i) => a + d * (t + 1 - i), 0);
    n.push(((s * 10) % 11) % 10);
  }
  return n.join('');
}
function cnpj() {
  const n = [...Array.from({ length: 8 }, () => int(0, 9)), 0, 0, 0, 1];
  for (const w of [[5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]]) {
    const r = w.reduce((a, wi, i) => a + n[i] * wi, 0) % 11;
    n.push(r < 2 ? 0 : 11 - r);
  }
  return n.join('');
}

/** Relógio simulado: faz "new Date()" devolver o instante desejado durante a geração. */
function withClock(fn) {
  const Real = Date;
  let t = Real.now();
  class Fake extends Real {
    constructor(...a) { if (a.length) super(...a); else super(t); }
    static now() { return t; }
  }
  globalThis.Date = Fake;
  try { return fn((d) => { t = d.getTime(); }); } finally { globalThis.Date = Real; }
}

export async function seedDemo(db) {
  const REAL_NOW = Date.now(); // instante real, capturado antes do relógio simulado
  const ts = now();
  const ids = {};
  for (const u of DEMO_USERS) {
    const r = db.prepare(
      `INSERT INTO users (name, username, password_hash, role, position, admission_date, phone, email, must_change_password, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    ).run(u.name, u.username, await hashPassword(u.password), u.role, u.position, '2024-03-01', '11988887777', `${u.username}@exemplo.com.br`, ts, ts);
    ids[u.username] = r.lastInsertRowid;
  }
  const ctx = (who) => ({ userId: ids[who], ip: 'dados de demonstração' });

  withClock((setClock) => {
    const start = new Date(REAL_NOW); start.setDate(start.getDate() - 31); start.setHours(9, 0, 0, 0);
    setClock(start);
    const cat = {};
    for (const c of ['Gás de cozinha', 'Água mineral', 'Acessórios', 'Carvão e lenha']) {
      cat[c] = db.prepare('INSERT INTO categories (name, created_at) VALUES (?, ?)').run(c, now()).lastInsertRowid;
    }
    const products = [
      ['GLP-P13', 'Botijão de gás P13 (13 kg)', 'Gás de cozinha', 'UN', 40, 8800, 11500, 120],
      ['GLP-P20', 'Cilindro P20 empilhadeira', 'Gás de cozinha', 'UN', 5, 15500, 19800, 18],
      ['GLP-P45', 'Cilindro P45 (45 kg)', 'Gás de cozinha', 'UN', 4, 36000, 45900, 12],
      ['VAS-P13', 'Vasilhame P13 vazio', 'Gás de cozinha', 'UN', 5, 14000, 19000, 10],
      ['AGU-20L', 'Água mineral galão 20 L', 'Água mineral', 'UN', 30, 700, 1400, 150],
      ['AGU-15', 'Água mineral 1,5 L (fardo c/ 6)', 'Água mineral', 'PCT', 10, 1100, 1990, 40],
      ['ACE-REG', 'Registro regulador de gás', 'Acessórios', 'UN', 8, 2600, 4500, 25],
      ['ACE-MAN', 'Mangueira de gás 1,2 m', 'Acessórios', 'UN', 10, 1200, 2490, 30],
      ['ACE-ABR', 'Abraçadeira inox', 'Acessórios', 'UN', 20, 150, 400, 60],
      ['ACE-SUP', 'Suporte com rodinhas p/ botijão', 'Acessórios', 'UN', 3, 2800, 4990, 4],
      ['CAR-5K', 'Carvão vegetal 5 kg', 'Carvão e lenha', 'PCT', 15, 1300, 2490, 35],
    ];
    const prodIds = [];
    for (const [code, description, c, unit, min, cost, price, qty] of products) {
      const id = db.prepare(
        `INSERT INTO products (code, description, category_id, unit, quantity, min_stock, cost_cents, price_cents, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?)`
      ).run(code, description, cat[c], unit, min, cost, price, now(), now()).lastInsertRowid;
      audit(db, ctx('admin'), 'PRODUTO_CRIADO', 'product', id, null, { code, description });
      applyMovement(db, ctx('admin'), { productId: id, type: 'ENTRADA', quantity: qty, reason: 'Saldo inicial', unitCostCents: cost });
      prodIds.push({ id, code, price, cost, min });
    }
    const people = [
      ['PF', 'Maria Aparecida dos Santos', 'Rua das Flores', 'Centro'], ['PF', 'José Carlos Oliveira', 'Av. Brasil', 'Jardim América'],
      ['PF', 'Francisca Lima', 'Rua Sete de Setembro', 'Vila Nova'], ['PF', 'Antônio Pereira', 'Rua Rio Branco', 'Centro'],
      ['PF', 'Luciana Ferreira', 'Rua Santos Dumont', 'Boa Vista'], ['PF', 'Paulo Henrique Costa', 'Rua XV de Novembro', 'São José'],
      ['PJ', 'Restaurante Sabor Caseiro Ltda', 'Av. Getúlio Vargas', 'Centro'], ['PJ', 'Padaria Pão Quente ME', 'Rua Tiradentes', 'Vila Nova'],
      ['PJ', 'Condomínio Residencial Primavera', 'Rua das Acácias', 'Jardim América'], ['PF', 'Sandra Regina Alves', 'Rua Marechal Deodoro', 'Boa Vista'],
    ];
    const clientIds = people.map(([type, name, street, district], i) => {
      const id = db.prepare(
        `INSERT INTO clients (type, name, document, phone, whatsapp, email, cep, street, number, district, city, state, notes, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'São Paulo', 'SP', ?, 1, ?, ?)`
      ).run(type, name, type === 'PF' ? cpf() : cnpj(), `113${int(1000000, 9999999)}`, `119${int(10000000, 99999999)}`,
        `${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}@exemplo.com.br`, `0${int(1000, 9999)}-${int(100, 999)}`,
        street, String(int(10, 2500)), district, type === 'PJ' ? 'Entrega semanal, pagamento na entrega.' : (i % 3 === 0 ? 'Prefere entrega pela manhã.' : null), now(), now()).lastInsertRowid;
      audit(db, ctx('caixa'), 'CLIENTE_CRIADO', 'client', id, null, { name });
      return id;
    });

    const weights = [0, 0, 0, 0, 0, 0, 0, 1, 2, 4, 4, 4, 5, 6, 7, 8, 9, 10];
    const methods = ['DINHEIRO', 'DINHEIRO', 'PIX', 'PIX', 'PIX', 'DEBITO', 'CREDITO'];
    const today = new Date(REAL_NOW);
    for (let back = 30; back >= 0; back--) {
      const day = new Date(today); day.setDate(day.getDate() - back);
      if (day.getDay() === 0 && back > 0) continue; // fechado aos domingos
      const isToday = back === 0;
      const at = (h, m) => { const d = new Date(day); d.setHours(h, m, int(0, 59), 0); return d; };
      const nowReal = new Date(REAL_NOW);
      const operator = back % 6 === 3 ? 'gerente' : 'caixa';
      setClock(isToday ? new Date(nowReal.getTime() - 3 * 3600e3) : at(7, 55));
      const s = openSession(db, ctx(operator), { operatorId: ids[operator], openingCents: 20000 });
      const nSales = isToday ? 6 : int(6, 14);
      for (let k = 0; k < nSales; k++) {
        const t = isToday ? new Date(nowReal.getTime() - (3 * 3600e3) + (k + 1) * 20 * 60e3) : at(8 + Math.floor((k * 10) / nSales), int(0, 59));
        setClock(t);
        const items = [{ productId: prodIds[0].id, quantity: int(1, 2) }];
        const extra = prodIds[pick(weights)];
        if (rnd() < 0.55 && extra.id !== prodIds[0].id) items.push({ productId: extra.id, quantity: int(1, 3) });
        if (rnd() < 0.25) items[0] = { productId: prodIds[4].id, quantity: int(1, 4) };
        const avail = items.every((it) => db.prepare('SELECT quantity FROM products WHERE id = ?').get(it.productId).quantity >= it.quantity);
        if (!avail) continue;
        const clientId = rnd() < 0.6 ? pick(clientIds) : null;
        createSale(db, ctx(operator), { items, clientId, paymentMethod: pick(methods), discountCents: rnd() < 0.15 ? 500 : 0, sessionId: s.id });
      }
      setClock(isToday ? new Date(nowReal.getTime() - 30 * 60e3) : at(14, 30));
      if (rnd() < 0.5) addTransaction(db, ctx(operator), { sessionId: s.id, type: 'DESPESA', amountCents: int(15, 60) * 100, paymentMethod: 'DINHEIRO', description: pick(['Combustível da moto de entrega', 'Lanche da equipe', 'Material de limpeza']) });
      if (rnd() < 0.3) addTransaction(db, ctx(operator), { sessionId: s.id, type: 'RECEBIMENTO', amountCents: int(100, 400) * 100, paymentMethod: 'PIX', description: 'Recebimento de venda a prazo', clientId: clientIds[6 + int(0, 2)] });
      if (!isToday) {
        const bal = sessionSummary(db, s.id).expectedCash;
        if (bal > 40000) { setClock(at(16, 0)); addTransaction(db, ctx(operator), { sessionId: s.id, type: 'SANGRIA', amountCents: Math.floor((bal - 20000) / 10000) * 10000, paymentMethod: 'DINHEIRO', description: 'Sangria para o cofre' }); }
        setClock(at(18, 5));
        const exp = sessionSummary(db, s.id).expectedCash;
        const diff = rnd() < 0.2 ? pick([-500, -200, 300]) : 0;
        closeSession(db, ctx(operator), { sessionId: s.id, countedCents: exp + diff, notes: diff ? 'Diferença conferida com o gerente' : null });
      }
      // Reposição semanal de estoque
      if (!isToday && day.getDay() === 2) {
        setClock(at(7, 30));
        for (const p of prodIds) {
          const q = db.prepare('SELECT quantity FROM products WHERE id = ?').get(p.id).quantity;
          if (q < p.min * 2 && p.code !== 'ACE-SUP' && p.code !== 'GLP-P45') {
            applyMovement(db, ctx('gerente'), { productId: p.id, type: 'ENTRADA', quantity: p.min * 3, reason: 'Compra de fornecedor', notes: 'NF de entrada', unitCostCents: p.cost });
          }
        }
      }
      if (back === 12) { setClock(at(11, 0)); applyMovement(db, ctx('gerente'), { productId: prodIds[7].id, type: 'SAIDA', quantity: 2, reason: 'Perda/avaria', notes: 'Mangueiras danificadas no transporte' }); }
    }
  });
  audit(db, { userId: null, ip: 'sistema' }, 'DEMO_DADOS_GERADOS', 'system', null);
}
