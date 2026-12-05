import { useState } from 'react';
import { qs } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { datetime, todayISO } from '../lib/format.js';
import { Button, Field, Input, Select, PageHeader, Table, ErrorAlert } from '../components/ui.jsx';

const ENTITIES = { user: 'Funcionário', product: 'Produto', category: 'Categoria', client: 'Cliente', cash_session: 'Caixa', cash_transaction: 'Lançamento', sale: 'Venda', stock_movement: 'Movimentação', report: 'Relatório', backup: 'Backup' };

const LABELS = {
  name: 'Nome', description: 'Descrição', code: 'Código', price_cents: 'Preço (centavos)', cost_cents: 'Custo (centavos)', quantity: 'Quantidade',
  min_stock: 'Estoque mínimo', active: 'Ativo', role: 'Nível', phone: 'Telefone', email: 'E-mail', document: 'Documento', reason: 'Motivo',
};

function Changes({ before, after }) {
  let b = {}, a = {};
  try { b = before ? JSON.parse(before) : {}; a = after ? JSON.parse(after) : {}; } catch { /* ignore */ }
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !['created_at', 'updated_at'].includes(k));
  if (!keys.length) return <span className="muted">—</span>;
  return (
    <div style={{ fontSize: 12, maxWidth: 520 }}>
      {keys.slice(0, 12).map((k) => (
        <div key={k}>
          <strong>{LABELS[k] || k}:</strong>{' '}
          {k in b && <span className="text-red" style={{ textDecoration: 'line-through' }}>{fmt(b[k])}</span>}
          {k in b && k in a && ' → '}
          {k in a && <span className="text-green">{fmt(a[k])}</span>}
        </div>
      ))}
      {keys.length > 12 && <div className="muted">+ {keys.length - 12} campo(s)</div>}
    </div>
  );
}
const fmt = (v) => (v === null || v === undefined || v === '' ? '∅' : typeof v === 'object' ? JSON.stringify(v) : String(v));

export function HistoryTable({ rows }) {
  return (
    <Table rows={rows} empty="Sem histórico" columns={[
      { key: 'created_at', label: 'Data/hora', render: (r) => datetime(r.created_at) },
      { key: 'action', label: 'Ação', render: (r) => r.action.replaceAll('_', ' ').toLowerCase() },
      { key: 'user_name', label: 'Usuário', render: (r) => r.user_name || 'Sistema' },
      { key: 'chg', label: 'Alterações', render: (r) => <Changes before={r.before_json} after={r.after_json} /> },
    ]} />
  );
}

export default function Audit() {
  const [f, setF] = useState({ from: todayISO(), to: todayISO(), entity: '', action: '', user_id: '' });
  const users = useFetch('/users/options');
  const { data, loading, error, reload } = useFetch(`/audit${qs(f)}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <PageHeader title="Auditoria" subtitle="Registro imutável de todas as operações e alterações">
        <Button icon="undo" onClick={reload}>Atualizar</Button>
      </PageHeader>
      <div className="toolbar">
        <Field label="De"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="Até"><Input type="date" value={f.to} onChange={set('to')} /></Field>
        <Field label="Entidade"><Select value={f.entity} onChange={set('entity')}><option value="">Todas</option>
          {Object.entries(ENTITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Usuário"><Select value={f.user_id} onChange={set('user_id')}><option value="">Todos</option>
          {users.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        <Field label="Ação contém" className="grow"><Input value={f.action} onChange={set('action')} placeholder="Ex.: LOGIN, ESTORNO, VENDA" /></Field>
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data} columns={[
        { key: 'id', label: '#' },
        { key: 'created_at', label: 'Data/hora', render: (r) => datetime(r.created_at) },
        { key: 'user_name', label: 'Usuário', render: (r) => r.user_name || 'Sistema' },
        { key: 'action', label: 'Ação', render: (r) => <code>{r.action}</code> },
        { key: 'entity', label: 'Entidade', render: (r) => `${ENTITIES[r.entity] || r.entity}${r.entity_id ? ' #' + r.entity_id : ''}` },
        { key: 'chg', label: 'Detalhes', render: (r) => <Changes before={r.before_json} after={r.after_json} /> },
        { key: 'ip', label: 'IP', render: (r) => <span className="muted">{r.ip}</span> },
      ]} />
    </>
  );
}
