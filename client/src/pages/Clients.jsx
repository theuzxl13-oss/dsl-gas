import { useState } from 'react';
import { api, qs } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { brl, date, datetime, doc, phone, maskDoc, maskPhone, onlyDigits, METHOD_LABELS, TYPE_LABELS } from '../lib/format.js';
import { Badge, Button, Field, Input, Select, Modal, PageHeader, Table, Tabs, Textarea, ErrorAlert, useToast, Spinner } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';
import { HistoryTable } from './Audit.jsx';
import { SaleDetail } from './Sales.jsx';

const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');
const wa = (n) => `https://wa.me/55${onlyDigits(n)}`;

export default function Clients() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const [active, setActive] = useState('1');
  const dq = useDebounced(q);
  const { data, loading, reload, error } = useFetch(`/clients${qs({ q: dq, type, active })}`);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  return (
    <>
      <PageHeader title="Clientes" subtitle="Cadastro de clientes pessoa física e jurídica">
        {can('clientes.editar') && <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Novo cliente</Button>}
      </PageHeader>
      <div className="toolbar">
        <Field label="Pesquisar" className="grow"><Input placeholder="Nome, CPF/CNPJ, telefone, e-mail ou cidade" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Tipo"><Select value={type} onChange={(e) => setType(e.target.value)}><option value="">Todos</option><option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></Select></Field>
        <Field label="Situação"><Select value={active} onChange={(e) => setActive(e.target.value)}><option value="1">Ativos</option><option value="0">Inativos</option><option value="">Todos</option></Select></Field>
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data} onRowClick={(c) => setDetail(c.id)} columns={[
        { key: 'name', label: 'Nome / Razão social', render: (c) => <>{c.name} {!c.active && <Badge>Inativo</Badge>}</> },
        { key: 'type', label: 'Tipo', render: (c) => <Badge tone={c.type === 'PF' ? 'blue' : 'violet'}>{c.type}</Badge> },
        { key: 'document', label: 'CPF/CNPJ', render: (c) => doc(c.document) || <span className="muted">—</span> },
        { key: 'phone', label: 'Telefone', render: (c) => phone(c.phone) },
        { key: 'whatsapp', label: 'WhatsApp', render: (c) => c.whatsapp && (
          <a href={wa(c.whatsapp)} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
            <Icon name="whatsapp" size={14} />{phone(c.whatsapp)}</a>) },
        { key: 'city', label: 'Cidade/UF', render: (c) => [c.city, c.state].filter(Boolean).join('/') },
        { key: 'purchases_total', label: 'Compras', num: true, render: (c) => `${c.purchases} · ${brl(c.purchases_total)}` },
        { key: 'created_at', label: 'Cadastro', render: (c) => date(c.created_at) },
        { key: 'act', label: '', render: (c) => can('clientes.editar') && <Button size="sm" icon="edit" onClick={(e) => { e.stopPropagation(); setEditing(c); }} title="Editar" /> },
      ]} />
      {editing && <ClientForm client={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {detail && <ClientDetail id={detail} onClose={() => setDetail(null)} onEdit={(c) => { setDetail(null); setEditing(c); }} />}
    </>
  );
}

function ClientForm({ client, onClose, onSaved }) {
  const isNew = !client.id;
  const toast = useToast();
  const init = {};
  for (const k of ['name', 'document', 'phone', 'whatsapp', 'email', 'cep', 'street', 'number', 'complement', 'district', 'city', 'state', 'notes']) init[k] = client[k] || '';
  const [f, setF] = useState({ type: client.type || 'PF', active: client.active ?? 1, ...init, document: maskDoc(init.document, client.type || 'PF'), phone: maskPhone(init.phone), whatsapp: maskPhone(init.whatsapp) });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fe = error?.body?.fields || {};
  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : e.target.value });
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    const body = { ...f, active: !!Number(f.active) };
    try {
      if (isNew) await api.post('/clients', body); else await api.put(`/clients/${client.id}`, body);
      toast.success(isNew ? 'Cliente cadastrado' : 'Cliente atualizado');
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={isNew ? 'Novo cliente' : `Editar cliente`} onClose={onClose} size="lg" footer={<>
      <Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={submit}>Salvar</Button></>}>
      <ErrorAlert error={error} />
      <form className="form-grid" onSubmit={submit}>
        <Field label="Tipo" className="col-3"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value, document: maskDoc(f.document, e.target.value) })}>
          <option value="PF">Pessoa física</option><option value="PJ">Pessoa jurídica</option></Select></Field>
        <Field label={f.type === 'PF' ? 'Nome completo' : 'Razão social'} required className="col-6" error={fe.name}><Input value={f.name} onChange={set('name')} maxLength={200} autoFocus /></Field>
        <Field label={f.type === 'PF' ? 'CPF' : 'CNPJ'} className="col-3" error={fe.document}><Input value={f.document} onChange={set('document', (v) => maskDoc(v, f.type))} invalid={!!fe.document} /></Field>
        <Field label="Telefone" className="col-4"><Input value={f.phone} onChange={set('phone', maskPhone)} /></Field>
        <Field label="WhatsApp" className="col-4"><Input value={f.whatsapp} onChange={set('whatsapp', maskPhone)} /></Field>
        <Field label="E-mail" className="col-4" error={fe.email}><Input type="email" value={f.email} onChange={set('email')} maxLength={150} /></Field>
        <Field label="CEP" className="col-3"><Input value={f.cep} onChange={set('cep', (v) => onlyDigits(v).slice(0, 8).replace(/(\d{5})(\d)/, '$1-$2'))} /></Field>
        <Field label="Logradouro" className="col-6"><Input value={f.street} onChange={set('street')} maxLength={200} /></Field>
        <Field label="Número" className="col-3"><Input value={f.number} onChange={set('number')} maxLength={20} /></Field>
        <Field label="Complemento" className="col-4"><Input value={f.complement} onChange={set('complement')} maxLength={100} /></Field>
        <Field label="Bairro" className="col-4"><Input value={f.district} onChange={set('district')} maxLength={100} /></Field>
        <Field label="Cidade" className="col-3"><Input value={f.city} onChange={set('city')} maxLength={100} /></Field>
        <Field label="UF" className="col-1" ><Select value={f.state} onChange={set('state')}><option value="" />{UFS.map((u) => <option key={u}>{u}</option>)}</Select></Field>
        <Field label="Observações" className="col-12"><Textarea value={f.notes} onChange={set('notes')} maxLength={2000} /></Field>
        {!isNew && <Field label="Situação" className="col-4"><Select value={f.active ? '1' : '0'} onChange={set('active')}><option value="1">Ativo</option><option value="0">Inativo</option></Select></Field>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function ClientDetail({ id, onClose, onEdit }) {
  const { can } = useAuth();
  const { data: c, loading } = useFetch(`/clients/${id}`);
  const [tab, setTab] = useState('dados');
  const [sale, setSale] = useState(null);
  const canSeeSales = can('vendas.registrar');
  return (
    <Modal title={c?.name || 'Cliente'} onClose={onClose} size="xl" footer={<>
      {c && can('clientes.editar') && <Button icon="edit" onClick={() => onEdit(c)}>Editar</Button>}<Button onClick={onClose}>Fechar</Button></>}>
      {loading || !c ? <Spinner /> : (
        <>
          <Tabs value={tab} onChange={setTab} tabs={[['dados', 'Dados'], ['compras', `Compras (${c.sales.length})`], ['receb', `Recebimentos (${c.transactions.length})`], ['hist', 'Histórico de alterações']]} />
          {tab === 'dados' && (
            <dl className="kv">
              <dt>Tipo</dt><dd>{c.type === 'PF' ? 'Pessoa física' : 'Pessoa jurídica'}</dd>
              <dt>{c.type === 'PF' ? 'CPF' : 'CNPJ'}</dt><dd>{doc(c.document) || '—'}</dd>
              <dt>Telefone</dt><dd>{phone(c.phone) || '—'}</dd>
              <dt>WhatsApp</dt><dd>{c.whatsapp ? <a href={wa(c.whatsapp)} target="_blank" rel="noreferrer">{phone(c.whatsapp)}</a> : '—'}</dd>
              <dt>E-mail</dt><dd>{c.email ? <a href={`mailto:${c.email}`}>{c.email}</a> : '—'}</dd>
              <dt>Endereço</dt><dd>{[c.street, c.number, c.complement, c.district].filter(Boolean).join(', ') || '—'}{c.city && <> — {c.city}/{c.state}</>}{c.cep && <> — CEP {c.cep}</>}</dd>
              <dt>Cadastro</dt><dd>{datetime(c.created_at)}</dd>
              <dt>Situação</dt><dd>{c.active ? <Badge tone="green">Ativo</Badge> : <Badge>Inativo</Badge>}</dd>
              <dt>Observações</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{c.notes || '—'}</dd>
            </dl>
          )}
          {tab === 'compras' && (
            <Table rows={c.sales} onRowClick={canSeeSales ? (s) => setSale(s.id) : undefined} rowClass={(s) => (s.status === 'CANCELADA' ? 'row-muted' : '')} columns={[
              { key: 'id', label: 'Venda', render: (s) => `#${s.id}` },
              { key: 'created_at', label: 'Data/hora', render: (s) => datetime(s.created_at) },
              { key: 'user_name', label: 'Vendedor' },
              { key: 'payment_method', label: 'Pagamento', render: (s) => METHOD_LABELS[s.payment_method] },
              { key: 'total_cents', label: 'Total', num: true, render: (s) => brl(s.total_cents) },
              { key: 'status', label: 'Status', render: (s) => <Badge tone={s.status === 'CONCLUIDA' ? 'green' : 'red'}>{s.status === 'CONCLUIDA' ? 'Concluída' : 'Cancelada'}</Badge> },
            ]} />
          )}
          {tab === 'receb' && (
            <Table rows={c.transactions} columns={[
              { key: 'created_at', label: 'Data/hora', render: (t) => datetime(t.created_at) },
              { key: 'type', label: 'Tipo', render: (t) => TYPE_LABELS[t.type] },
              { key: 'description', label: 'Descrição' },
              { key: 'payment_method', label: 'Forma', render: (t) => METHOD_LABELS[t.payment_method] },
              { key: 'amount_cents', label: 'Valor', num: true, render: (t) => brl(t.amount_cents) },
              { key: 'user_name', label: 'Responsável' },
            ]} />
          )}
          {tab === 'hist' && <HistoryTable rows={c.history} />}
        </>
      )}
      {sale && <SaleDetail id={sale} canCancel={false} onClose={() => setSale(null)} />}
    </Modal>
  );
}
