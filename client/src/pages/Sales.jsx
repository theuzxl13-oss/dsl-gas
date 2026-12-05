import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, qs } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { brl, num, datetime, METHOD_LABELS, monthStartISO, todayISO } from '../lib/format.js';
import {
  Badge, Button, Card, Field, Input, Select, MoneyInput, Modal, PageHeader, Table, Tabs, Textarea, ErrorAlert, ReasonModal, useToast, Spinner,
} from '../components/ui.jsx';
import { useAuthorization } from '../components/Authorization.jsx';

export default function Sales() {
  const [tab, setTab] = useState('pdv');
  return (
    <>
      <PageHeader title="Vendas" subtitle="Ponto de venda integrado ao estoque e ao caixa" />
      <Tabs value={tab} onChange={setTab} tabs={[['pdv', 'Nova venda (PDV)'], ['list', 'Vendas realizadas']]} />
      {tab === 'pdv' ? <Pdv /> : <SalesList />}
    </>
  );
}

function Pdv() {
  const toast = useToast();
  const [runAuth, authModal] = useAuthorization();
  const cash = useFetch('/cash/current');
  const clients = useFetch('/clients?active=1');
  const [search, setSearch] = useState('');
  const dsearch = useDebounced(search, 200);
  const results = useFetch(dsearch.trim() ? `/products${qs({ q: dsearch, active: 1 })}` : null);
  const [cart, setCart] = useState([]);
  const [clientId, setClientId] = useState('');
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState('DINHEIRO');
  const [received, setReceived] = useState(0);
  const [sessionId, setSessionId] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [lastSale, setLastSale] = useState(null);

  const subtotal = useMemo(() => cart.reduce((a, i) => a + i.price_cents * i.quantity, 0), [cart]);
  const total = Math.max(0, subtotal - discount);

  const add = (p) => {
    setCart((c) => {
      const ex = c.find((i) => i.id === p.id);
      if (ex) return c.map((i) => (i.id === p.id ? { ...i, quantity: i.quantity + 1 } : i));
      return [...c, { ...p, stock: p.quantity, quantity: 1 }];
    });
    setSearch('');
  };
  const setQty = (id, q) => setCart((c) => c.map((i) => (i.id === id ? { ...i, quantity: Math.max(1, Math.floor(Number(q) || 1)) } : i)));
  const remove = (id) => setCart((c) => c.filter((i) => i.id !== id));

  if (cash.loading && !cash.data) return <Spinner />;
  const sessions = cash.data || [];
  if (sessions.length === 0) {
    return (
      <Card>
        <div className="empty">
          <p>Você não possui caixa aberto. Para registrar vendas é necessário abrir o caixa.</p>
          <Link to="/caixa" className="btn btn-primary">Ir para o caixa</Link>
        </div>
      </Card>
    );
  }

  const finish = async () => {
    setError(null);
    if (!cart.length) return setError('Adicione ao menos um produto');
    if (sessions.length > 1 && !sessionId) return setError('Selecione o caixa');
    setBusy(true);
    try {
      const sale = await runAuth((authorization) => api.post('/sales', {
        items: cart.map((i) => ({ product_id: i.id, quantity: i.quantity })),
        client_id: clientId ? Number(clientId) : null, discount_cents: discount, payment_method: method, notes,
        cash_session_id: sessionId ? Number(sessionId) : undefined, authorization,
      }));
      toast.success(`Venda #${sale.id} registrada — ${brl(sale.total_cents)}`);
      setLastSale({ ...sale, change: method === 'DINHEIRO' && received > sale.total_cents ? received - sale.total_cents : 0 });
      setCart([]); setDiscount(0); setReceived(0); setNotes(''); setClientId('');
      cash.reload();
    } catch (e) { if (!e.cancelled) setError(e); } finally { setBusy(false); }
  };

  return (
    <div className="grid grid-3">
      <div className="stack">
        <Card title="Produtos">
          <Field label="Buscar produto (código ou descrição)">
            <Input autoFocus value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Digite para buscar…"
              onKeyDown={(e) => { if (e.key === 'Enter' && results.data?.length) { e.preventDefault(); add(results.data[0]); } }} />
          </Field>
          {search.trim() && (
            <div className="pdv-search-results">
              {results.data?.map((p) => (
                <button key={p.id} onClick={() => add(p)}>
                  <span><strong>{p.code}</strong> — {p.description}</span>
                  <span>{brl(p.price_cents)} <span className={p.quantity <= 0 ? 'text-red' : 'text-muted'}>· estoque {num(p.quantity)}</span></span>
                </button>
              ))}
              {results.data?.length === 0 && <div className="empty">Nenhum produto encontrado</div>}
            </div>
          )}
        </Card>
        <Card title={`Itens da venda (${cart.length})`} bodyClass="">
          {cart.length === 0 ? <div className="empty">Nenhum item adicionado</div> : (
            <div className="table-wrap"><table className="table">
              <thead><tr><th>Produto</th><th className="num">Preço</th><th className="num">Qtd</th><th className="num">Total</th><th /></tr></thead>
              <tbody>{cart.map((i) => (
                <tr key={i.id}>
                  <td>{i.code} — {i.description}{i.quantity > i.stock && <div><Badge tone="amber">Estoque disponível: {num(i.stock)}</Badge></div>}</td>
                  <td className="num">{brl(i.price_cents)}</td>
                  <td className="num"><Input type="number" min="1" className="qty-input" value={i.quantity} onChange={(e) => setQty(i.id, e.target.value)} /></td>
                  <td className="num">{brl(i.price_cents * i.quantity)}</td>
                  <td><Button size="sm" icon="trash" onClick={() => remove(i.id)} title="Remover" /></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Card>
      </div>
      <div className="stack">
        <Card title="Pagamento">
          <ErrorAlert error={error} />
          <div className="form-grid">
            {sessions.length > 1 && (
              <Field label="Caixa" required className="col-12"><Select value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                <option value="">Selecione…</option>{sessions.map((s) => <option key={s.session.id} value={s.session.id}>Caixa #{s.session.id} — aberto {datetime(s.session.opened_at)}</option>)}</Select></Field>
            )}
            <Field label="Cliente" className="col-12"><Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">Consumidor final</option>{clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
            <Field label="Forma de pagamento" required className="col-12"><Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Desconto" className="col-6"><MoneyInput value={discount} onChange={setDiscount} /></Field>
            {method === 'DINHEIRO' && <Field label="Valor recebido" className="col-6" help={received > total ? `Troco: ${brl(received - total)}` : ''}><MoneyInput value={received} onChange={setReceived} /></Field>}
            <Field label="Observações" className="col-12"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 50 }} maxLength={500} /></Field>
          </div>
          <div className="total-box mt-2">
            <div style={{ display: 'flex', justifyContent: 'space-between', opacity: .8 }}><span>Subtotal</span><span>{brl(subtotal)}</span></div>
            {discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', opacity: .8 }}><span>Desconto</span><span>− {brl(discount)}</span></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}><span>Total</span><span className="big">{brl(total)}</span></div>
          </div>
          <Button variant="success" size="lg" className="btn-block mt-2" loading={busy} onClick={finish} disabled={!cart.length}>Finalizar venda</Button>
          {cart.length > 0 && <Button className="btn-block mt-1" onClick={() => { setCart([]); setDiscount(0); }}>Limpar venda</Button>}
        </Card>
        {lastSale && (
          <div className="alert alert-success">
            Venda <strong>#{lastSale.id}</strong> concluída: {brl(lastSale.total_cents)} ({METHOD_LABELS[lastSale.payment_method]}).
            {lastSale.change > 0 && <> Troco: <strong>{brl(lastSale.change)}</strong>.</>}
          </div>
        )}
      </div>
      {authModal}
    </div>
  );
}

function SalesList() {
  const { can } = useAuth();
  const [f, setF] = useState({ from: monthStartISO(), to: todayISO(), status: '', payment_method: '' });
  const { data, loading, reload, error } = useFetch(`/sales${qs(f)}`);
  const [detail, setDetail] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const total = (data || []).filter((s) => s.status === 'CONCLUIDA').reduce((a, s) => a + s.total_cents, 0);
  return (
    <>
      <div className="toolbar">
        <Field label="De"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="Até"><Input type="date" value={f.to} onChange={set('to')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="">Todos</option><option value="CONCLUIDA">Concluídas</option><option value="CANCELADA">Canceladas</option></Select></Field>
        <Field label="Pagamento"><Select value={f.payment_method} onChange={set('payment_method')}><option value="">Todos</option>
          {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data} onRowClick={(s) => setDetail(s.id)} rowClass={(s) => (s.status === 'CANCELADA' ? 'row-muted' : '')}
        footer={<strong>Total concluído: {brl(total)}</strong>}
        columns={[
          { key: 'id', label: 'Venda', render: (s) => `#${s.id}` },
          { key: 'created_at', label: 'Data/hora', render: (s) => datetime(s.created_at) },
          { key: 'client_name', label: 'Cliente', render: (s) => s.client_name || <span className="muted">Consumidor final</span> },
          { key: 'user_name', label: 'Vendedor' },
          { key: 'item_count', label: 'Itens', num: true },
          { key: 'payment_method', label: 'Pagamento', render: (s) => METHOD_LABELS[s.payment_method] },
          { key: 'total_cents', label: 'Total', num: true, render: (s) => brl(s.total_cents) },
          { key: 'status', label: 'Status', render: (s) => <Badge tone={s.status === 'CONCLUIDA' ? 'green' : 'red'}>{s.status === 'CONCLUIDA' ? 'Concluída' : 'Cancelada'}</Badge> },
        ]} />
      {detail && <SaleDetail id={detail} canCancel={can('vendas.cancelar')} onClose={() => setDetail(null)} onChanged={reload} />}
    </>
  );
}

export function SaleDetail({ id, canCancel, onClose, onChanged }) {
  const toast = useToast();
  const { data: s, loading, reload } = useFetch(`/sales/${id}`);
  const [canceling, setCanceling] = useState(false);
  return (
    <Modal title={`Venda #${id}`} onClose={onClose} size="lg" footer={<>
      {s && s.status === 'CONCLUIDA' && canCancel && <Button variant="danger" icon="undo" onClick={() => setCanceling(true)}>Cancelar venda</Button>}
      <Button onClick={() => window.print()} icon="file">Imprimir</Button>
      <Button onClick={onClose}>Fechar</Button></>}>
      {loading || !s ? <Spinner /> : (
        <>
          {s.status === 'CANCELADA' && <div className="alert alert-error">Cancelada em {datetime(s.canceled_at)} por {s.canceled_by_name}. Motivo: {s.cancel_reason}</div>}
          <dl className="kv mb-2">
            <dt>Data/hora</dt><dd>{datetime(s.created_at)}</dd>
            <dt>Cliente</dt><dd>{s.client_name || 'Consumidor final'}</dd>
            <dt>Vendedor</dt><dd>{s.user_name}</dd>
            <dt>Caixa</dt><dd>#{s.cash_session_id}</dd>
            <dt>Pagamento</dt><dd>{METHOD_LABELS[s.payment_method]}</dd>
            {s.notes && <><dt>Observações</dt><dd>{s.notes}</dd></>}
          </dl>
          <div className="table-wrap card"><table className="table">
            <thead><tr><th>Produto</th><th className="num">Qtd</th><th className="num">Unitário</th><th className="num">Total</th></tr></thead>
            <tbody>{s.items.map((i) => <tr key={i.id}><td>{i.code} — {i.description}</td><td className="num">{num(i.quantity)} {i.unit}</td><td className="num">{brl(i.unit_price_cents)}</td><td className="num">{brl(i.total_cents)}</td></tr>)}</tbody>
          </table></div>
          <div className="right mt-2">
            <div>Subtotal: {brl(s.subtotal_cents)}</div>
            <div>Desconto: {brl(s.discount_cents)}</div>
            <div style={{ fontSize: 20, fontWeight: 800 }}>Total: {brl(s.total_cents)}</div>
          </div>
        </>
      )}
      {canceling && (
        <ReasonModal title={`Cancelar venda #${id}`} confirmLabel="Cancelar venda"
          message="Os itens voltarão ao estoque e o valor será estornado no caixa aberto. A venda permanece registrada como cancelada."
          onClose={() => setCanceling(false)}
          onConfirm={async (reason) => {
            await api.post(`/sales/${id}/cancel`, { reason });
            toast.success('Venda cancelada'); setCanceling(false); reload(); onChanged?.();
          }} />
      )}
    </Modal>
  );
}
