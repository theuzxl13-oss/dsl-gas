import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { brl, num, datetime } from '../lib/format.js';
import {
  Badge, Button, Field, Input, Select, MoneyInput, Modal, PageHeader, Table, Tabs, ErrorAlert, useToast, Spinner,
} from '../components/ui.jsx';
import { MovementModal } from './Movements.jsx';
import { HistoryTable } from './Audit.jsx';

export const STATUS_BADGE = {
  OK: <Badge tone="green">Normal</Badge>, BAIXO: <Badge tone="amber">Baixo</Badge>, ZERADO: <Badge tone="red">Zerado</Badge>,
};

export default function Products() {
  const { can } = useAuth();
  const [params] = useSearchParams();
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState(params.get('status') || '');
  const [active, setActive] = useState('1');
  const dq = useDebounced(q);
  const { data: rows, loading, reload, error } = useFetch(`/products${qs({ q: dq, category_id: category, status, active })}`);
  const cats = useFetch('/categories');
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const [moving, setMoving] = useState(null);
  const [showCats, setShowCats] = useState(false);

  return (
    <>
      <PageHeader title="Produtos" subtitle="Cadastro e controle de estoque">
        {can('produtos.editar') && <Button icon="tag" onClick={() => setShowCats(true)}>Categorias</Button>}
        {can('estoque.movimentar') && <Button icon="swap" onClick={() => setMoving({})}>Movimentar</Button>}
        {can('produtos.editar') && <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Novo produto</Button>}
      </PageHeader>
      <div className="toolbar">
        <Field label="Pesquisar" className="grow"><Input placeholder="Código ou descrição" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Categoria"><Select value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Todas</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Situação do estoque"><Select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todas</option><option value="ALERTA">Em alerta (≤ mínimo)</option><option value="BAIXO">Baixo</option><option value="ZERADO">Zerado/negativo</option></Select></Field>
        <Field label="Cadastro"><Select value={active} onChange={(e) => setActive(e.target.value)}>
          <option value="1">Ativos</option><option value="0">Inativos</option><option value="">Todos</option></Select></Field>
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={rows} onRowClick={(r) => setDetail(r.id)} columns={[
        { key: 'code', label: 'Código' },
        { key: 'description', label: 'Descrição', render: (r) => <>{r.description}{!r.active && <> <Badge>Inativo</Badge></>}</> },
        { key: 'category_name', label: 'Categoria', render: (r) => r.category_name || <span className="muted">—</span> },
        { key: 'quantity', label: 'Estoque', num: true, render: (r) => `${num(r.quantity)} ${r.unit}` },
        { key: 'min_stock', label: 'Mínimo', num: true, render: (r) => num(r.min_stock) },
        { key: 'cost_cents', label: 'Custo', num: true, render: (r) => brl(r.cost_cents) },
        { key: 'price_cents', label: 'Preço', num: true, render: (r) => brl(r.price_cents) },
        { key: 'stock_status', label: 'Situação', render: (r) => STATUS_BADGE[r.stock_status] },
        { key: 'act', label: '', render: (r) => (
          <div className="actions" onClick={(e) => e.stopPropagation()}>
            {can('estoque.movimentar') && <Button size="sm" icon="swap" onClick={() => setMoving({ product_id: r.id })} title="Movimentar" />}
            {can('produtos.editar') && <Button size="sm" icon="edit" onClick={() => setEditing(r)} title="Editar" />}
          </div>) },
      ]} />
      {editing && <ProductForm product={editing} categories={cats.data || []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {detail && <ProductDetail id={detail} onClose={() => setDetail(null)} />}
      {moving && <MovementModal initial={moving} onClose={() => setMoving(null)} onSaved={() => { setMoving(null); reload(); }} />}
      {showCats && <CategoriesModal onClose={() => { setShowCats(false); cats.reload(); reload(); }} />}
    </>
  );
}

function ProductForm({ product, categories, onClose, onSaved }) {
  const isNew = !product.id;
  const toast = useToast();
  const [f, setF] = useState({
    code: product.code || '', description: product.description || '', category_id: product.category_id || '', unit: product.unit || 'UN',
    min_stock: product.min_stock ?? 0, cost_cents: product.cost_cents || 0, price_cents: product.price_cents || 0,
    initial_quantity: 0, active: product.active ?? 1,
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const margin = f.cost_cents ? (((f.price_cents - f.cost_cents) / f.cost_cents) * 100).toFixed(1).replace('.', ',') : '—';
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    const body = { ...f, category_id: f.category_id ? Number(f.category_id) : null, min_stock: Number(f.min_stock), active: !!Number(f.active) };
    try {
      if (isNew) await api.post('/products', { ...body, initial_quantity: Number(f.initial_quantity) });
      else await api.put(`/products/${product.id}`, body);
      toast.success(isNew ? 'Produto cadastrado' : 'Produto atualizado');
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={isNew ? 'Novo produto' : `Editar produto ${product.code}`} onClose={onClose} size="lg" footer={<>
      <Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={submit}>Salvar</Button></>}>
      <ErrorAlert error={error} />
      <form className="form-grid" onSubmit={submit}>
        <Field label="Código" required className="col-3" error={error?.body?.fields?.code}><Input value={f.code} onChange={set('code')} maxLength={50} autoFocus /></Field>
        <Field label="Descrição" required className="col-6" error={error?.body?.fields?.description}><Input value={f.description} onChange={set('description')} maxLength={200} /></Field>
        <Field label="Unidade" className="col-3"><Select value={f.unit} onChange={set('unit')}>
          {['UN', 'CX', 'PC', 'KG', 'L', 'M', 'PCT', 'BOT'].map((u) => <option key={u}>{u}</option>)}</Select></Field>
        <Field label="Categoria" className="col-6"><Select value={f.category_id} onChange={set('category_id')}>
          <option value="">Sem categoria</option>{categories.filter((c) => c.active || c.id === f.category_id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Estoque mínimo" className="col-3" help="Gera alerta ao atingir"><Input type="number" min="0" value={f.min_stock} onChange={set('min_stock')} /></Field>
        {isNew
          ? <Field label="Quantidade inicial" className="col-3" help="Gera entrada 'Saldo inicial'"><Input type="number" min="0" value={f.initial_quantity} onChange={set('initial_quantity')} /></Field>
          : <Field label="Quantidade atual" className="col-3" help="Altere via movimentação"><Input value={`${num(product.quantity)} ${product.unit}`} disabled /></Field>}
        <Field label="Custo" className="col-4"><MoneyInput value={f.cost_cents} onChange={set('cost_cents')} /></Field>
        <Field label="Preço de venda" className="col-4"><MoneyInput value={f.price_cents} onChange={set('price_cents')} /></Field>
        <Field label="Margem sobre custo" className="col-4"><Input value={`${margin}%`} disabled /></Field>
        {!isNew && <Field label="Status" className="col-4"><Select value={f.active ? '1' : '0'} onChange={set('active')}><option value="1">Ativo</option><option value="0">Inativo</option></Select></Field>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function ProductDetail({ id, onClose }) {
  const { data: p, loading } = useFetch(`/products/${id}`);
  const [tab, setTab] = useState('mov');
  return (
    <Modal title={p ? `${p.code} — ${p.description}` : 'Produto'} onClose={onClose} size="xl">
      {loading || !p ? <Spinner /> : (
        <>
          <div className="summary-grid">
            <div className="summary-item"><small>Estoque atual</small><strong>{num(p.quantity)} {p.unit}</strong></div>
            <div className="summary-item"><small>Estoque mínimo</small><strong>{num(p.min_stock)}</strong></div>
            <div className="summary-item"><small>Custo / Preço</small><strong>{brl(p.cost_cents)} / {brl(p.price_cents)}</strong></div>
            <div className="summary-item"><small>Situação</small>{STATUS_BADGE[p.stock_status]}</div>
            <div className="summary-item"><small>Categoria</small><strong>{p.category_name || '—'}</strong></div>
            <div className="summary-item"><small>Cadastrado em</small><strong>{datetime(p.created_at)}</strong></div>
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[['mov', `Movimentações (${p.movements.length})`], ['hist', 'Histórico de alterações']]} />
          {tab === 'mov' ? <MovementsTable rows={p.movements} compact /> : <HistoryTable rows={p.history} />}
        </>
      )}
    </Modal>
  );
}

export function MovementsTable({ rows, compact, onReverse, loading }) {
  return (
    <Table loading={loading} rows={rows} rowClass={(m) => (m.reversed ? 'row-muted' : '')} columns={[
      { key: 'id', label: '#' },
      { key: 'created_at', label: 'Data/hora', render: (m) => datetime(m.created_at) },
      ...(compact ? [] : [{ key: 'product', label: 'Produto', render: (m) => `${m.product_code} — ${m.product_description}` }]),
      { key: 'type', label: 'Tipo', render: (m) => <Badge tone={m.type === 'ENTRADA' ? 'green' : 'red'}>{m.type === 'ENTRADA' ? 'Entrada' : 'Saída'}</Badge> },
      { key: 'quantity', label: 'Qtd', num: true, render: (m) => num(m.quantity) },
      { key: 'bal', label: 'Saldo', num: true, render: (m) => <span className="muted">{num(m.balance_before)} → <strong>{num(m.balance_after)}</strong></span> },
      { key: 'reason', label: 'Motivo', render: (m) => <>{m.reason}{m.notes && <div className="muted" style={{ fontSize: 12 }}>{m.notes}</div>}</> },
      { key: 'user_name', label: 'Responsável', render: (m) => <>{m.user_name}{m.authorized_by_name && <div className="muted" style={{ fontSize: 12 }}>Autorizado: {m.authorized_by_name}</div>}</> },
      { key: 'st', label: '', render: (m) => (
        m.reversed ? <Badge tone="slate">Estornada</Badge>
          : m.reversal_of ? <Badge tone="violet">Estorno #{m.reversal_of}</Badge>
            : onReverse && !m.sale_id ? <Button size="sm" icon="undo" onClick={() => onReverse(m)}>Estornar</Button> : null) },
    ]} />
  );
}

function CategoriesModal({ onClose }) {
  const { data, reload } = useFetch('/categories');
  const toast = useToast();
  const [name, setName] = useState('');
  const [edit, setEdit] = useState(null);
  const [error, setError] = useState(null);
  const add = async (e) => {
    e.preventDefault(); setError(null);
    try { await api.post('/categories', { name }); setName(''); toast.success('Categoria criada'); reload(); } catch (err) { setError(err); }
  };
  const save = async (c, patch) => {
    setError(null);
    try { await api.put(`/categories/${c.id}`, { name: c.name, active: !!c.active, ...patch }); setEdit(null); reload(); } catch (err) { setError(err); }
  };
  return (
    <Modal title="Categorias de produtos" onClose={onClose} footer={<Button onClick={onClose}>Fechar</Button>}>
      <ErrorAlert error={error} />
      <form onSubmit={add} className="toolbar">
        <Field label="Nova categoria" className="grow"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
        <Button type="submit" variant="primary" icon="plus" disabled={!name.trim()}>Adicionar</Button>
      </form>
      <ul className="list">
        {data?.map((c) => (
          <li key={c.id}>
            {edit?.id === c.id
              ? <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
              : <span>{c.name} <span className="text-muted">({c.product_count} produto(s))</span> {!c.active && <Badge>Inativa</Badge>}</span>}
            <div className="actions">
              {edit?.id === c.id
                ? <><Button size="sm" variant="primary" onClick={() => save(c, { name: edit.name })}>Salvar</Button><Button size="sm" onClick={() => setEdit(null)}>Cancelar</Button></>
                : <><Button size="sm" icon="edit" onClick={() => setEdit(c)}>Renomear</Button>
                  <Button size="sm" onClick={() => save(c, { active: !c.active })}>{c.active ? 'Desativar' : 'Ativar'}</Button></>}
            </div>
          </li>
        ))}
        {data?.length === 0 && <li className="text-muted">Nenhuma categoria cadastrada</li>}
      </ul>
    </Modal>
  );
}
