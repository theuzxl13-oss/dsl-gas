import { useState } from 'react';
import { api, qs, download } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { brl, datetime, METHOD_LABELS, TYPE_LABELS, monthStartISO, todayISO } from '../lib/format.js';
import {
  Badge, Button, Card, Field, Input, Select, MoneyInput, Modal, PageHeader, Stat, Table, Tabs, Textarea, ErrorAlert, ReasonModal, useToast, Spinner,
} from '../components/ui.jsx';
import { useAuthorization } from '../components/Authorization.jsx';
import { SaleDetail } from './Sales.jsx';

const MANUAL_TYPES = {
  RECEBIMENTO: 'Recebimento de cliente', ENTRADA: 'Outra entrada', DESPESA: 'Despesa', SAIDA: 'Outra saída', SANGRIA: 'Sangria (retirada)', REFORCO: 'Reforço (suprimento)',
};

export default function Cash() {
  const [tab, setTab] = useState('atual');
  return (
    <>
      <PageHeader title="Fluxo de caixa" subtitle="Abertura, lançamentos, sangrias, reforços e fechamento" />
      <Tabs value={tab} onChange={setTab} tabs={[['atual', 'Meu caixa'], ['hist', 'Histórico de caixas']]} />
      {tab === 'atual' ? <MyCash /> : <CashHistory />}
    </>
  );
}

function MyCash() {
  const { data, loading, reload, error } = useFetch('/cash/current');
  const [openAnother, setOpenAnother] = useState(false);
  if (loading && !data) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  if (!data.length) return <OpenCash onOpened={reload} />;
  return (
    <div className="stack">
      {data.map((d) => <SessionPanel key={d.session.id} detail={d} onChanged={reload} />)}
      <div>
        {openAnother ? <OpenCash onOpened={() => { setOpenAnother(false); reload(); }} onCancel={() => setOpenAnother(false)} another />
          : <Button icon="plus" onClick={() => setOpenAnother(true)}>Abrir outro caixa (requer autorização)</Button>}
      </div>
    </div>
  );
}

function OpenCash({ onOpened, onCancel, another }) {
  const { user, can } = useAuth();
  const toast = useToast();
  const [runAuth, authModal] = useAuthorization();
  const users = useFetch(can('caixa.ver_todos') ? '/users/options' : null);
  const [opening, setOpening] = useState(0);
  const [operator, setOperator] = useState(String(user.id));
  const [notes, setNotes] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try {
      await runAuth((authorization) => api.post('/cash/sessions', { opening_cents: opening, operator_id: Number(operator), notes, authorization }));
      toast.success('Caixa aberto');
      onOpened();
    } catch (err) { if (!err.cancelled) setError(err); setBusy(false); }
  };
  return (
    <Card title={another ? 'Abrir outro caixa' : 'Abertura de caixa'} className="" >
      <form onSubmit={submit} style={{ maxWidth: 560 }}>
        {!another && <div className="alert alert-info">Nenhum caixa aberto. Informe o valor inicial em dinheiro (fundo de troco) para começar.</div>}
        <ErrorAlert error={error} />
        <div className="form-grid">
          <Field label="Operador" className="col-6">
            {users.data ? <Select value={operator} onChange={(e) => setOperator(e.target.value)}>{users.data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
              : <Input value={user.name} disabled />}
          </Field>
          <Field label="Data/hora" className="col-6" help="Registrada pelo servidor"><Input value={new Date().toLocaleString('pt-BR')} disabled /></Field>
          <Field label="Valor inicial (dinheiro)" required className="col-6"><MoneyInput value={opening} onChange={setOpening} autoFocus /></Field>
          <Field label="Observações" className="col-12"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} style={{ minHeight: 50 }} maxLength={500} /></Field>
        </div>
        <div className="actions mt-2">
          <Button type="submit" variant="success" icon="cash" loading={busy}>Abrir caixa</Button>
          {onCancel && <Button onClick={onCancel}>Cancelar</Button>}
        </div>
      </form>
      {authModal}
    </Card>
  );
}

export function SessionPanel({ detail, onChanged }) {
  const { can, user } = useAuth();
  const toast = useToast();
  const s = detail.session;
  const isOpen = s.status === 'ABERTO';
  const [txType, setTxType] = useState(null);
  const [closing, setClosing] = useState(false);
  const [reversing, setReversing] = useState(null);
  const [sale, setSale] = useState(null);
  const canOperate = isOpen && s.operator_id === user.id;
  const canClose = isOpen && (s.operator_id === user.id || can('caixa.ver_todos'));
  const exp = (format) => download(`/cash/sessions/${s.id}/report?format=${format}`).catch((e) => toast.error(e.message));

  return (
    <div className="stack">
      <Card title={<>Caixa #{s.id} — {s.operator_name} <Badge tone={isOpen ? 'green' : 'slate'}>{isOpen ? 'Aberto' : 'Fechado'}</Badge></>}
        actions={<>
          {canOperate && <>
            <Button variant="primary" icon="plus" onClick={() => setTxType('RECEBIMENTO')}>Lançamento</Button>
            <Button onClick={() => setTxType('SANGRIA')}>Sangria</Button>
            <Button onClick={() => setTxType('REFORCO')}>Reforço</Button>
          </>}
          {canClose && <Button variant="danger" icon="lock" onClick={() => setClosing(true)}>Fechar caixa</Button>}
          <Button icon="download" onClick={() => exp('pdf')}>PDF</Button>
          <Button icon="download" onClick={() => exp('xlsx')}>Excel</Button>
        </>}>
        <div className="text-muted mb-2">
          Aberto em {datetime(s.opened_at)} por {s.opened_by_name}{s.authorized_by_name && <> · autorizado por {s.authorized_by_name}</>}
          {s.closed_at && <> · fechado em {datetime(s.closed_at)} por {s.closed_by_name}</>}
          {s.notes && <> · Obs.: {s.notes}</>}
        </div>
        <div className="grid grid-4">
          <Stat icon="cash" tone="slate" label="Valor inicial" value={brl(s.opening_cents)} />
          <Stat icon="trendUp" tone="green" label="Entradas" value={brl(detail.totalIn)} hint={`${detail.sales.n} venda(s): ${brl(detail.sales.total)}`} />
          <Stat icon="trendDown" tone="red" label="Saídas" value={brl(detail.totalOut)} />
          <Stat icon="dollar" tone="blue" label={isOpen ? 'Dinheiro esperado em caixa' : 'Esperado / contado'}
            value={isOpen ? brl(detail.expectedCash) : `${brl(s.expected_cents)} / ${brl(s.counted_cents)}`}
            hint={!isOpen && <span className={s.difference_cents < 0 ? 'text-red' : s.difference_cents > 0 ? 'text-green' : ''}>Diferença: {brl(s.difference_cents)}</span>} />
        </div>
      </Card>
      <div className="grid grid-3">
        <Card title="Lançamentos" bodyClass="">
          <div className="table-wrap"><table className="table">
            <thead><tr><th>Data/hora</th><th>Tipo</th><th>Descrição</th><th>Forma</th><th className="num">Valor</th><th>Resp.</th><th /></tr></thead>
            <tbody>
              {detail.transactions.map((t) => (
                <tr key={t.id} className={t.reversed ? 'row-muted' : ''}>
                  <td className="muted">{datetime(t.created_at)}</td>
                  <td><Badge tone={t.type === 'ESTORNO' ? 'violet' : t.direction === 'E' ? 'green' : 'red'}>{TYPE_LABELS[t.type]}</Badge></td>
                  <td>{t.sale_id ? <a href="#" onClick={(e) => { e.preventDefault(); setSale(t.sale_id); }}>{t.description}</a> : t.description}
                    {t.client_name && <div className="muted" style={{ fontSize: 12 }}>{t.client_name}</div>}
                    {t.reversal_reason && <div className="muted" style={{ fontSize: 12 }}>Justificativa: {t.reversal_reason}</div>}</td>
                  <td>{METHOD_LABELS[t.payment_method]}</td>
                  <td className={`num ${t.direction === 'E' ? 'text-green' : 'text-red'}`}>{t.direction === 'E' ? '+' : '−'}{brl(t.amount_cents)}</td>
                  <td>{t.user_name}</td>
                  <td>{can('caixa.estornar') && !t.reversed && !t.sale_id && t.type !== 'ESTORNO' &&
                    <Button size="sm" icon="undo" onClick={() => setReversing(t)}>Estornar</Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {detail.transactions.length === 0 && <div className="empty">Nenhum lançamento</div>}</div>
        </Card>
        <Card title="Resumo por forma de pagamento" bodyClass="">
          <table className="table">
            <thead><tr><th>Forma</th><th className="num">Entradas</th><th className="num">Saídas</th><th className="num">Líquido</th></tr></thead>
            <tbody>{Object.entries(detail.byMethod).map(([m, v]) => (
              <tr key={m}><td>{METHOD_LABELS[m]}</td><td className="num">{brl(v.in)}</td><td className="num">{brl(v.out)}</td><td className="num fw-bold">{brl(v.net)}</td></tr>))}</tbody>
          </table>
          <div className="card-body text-muted" style={{ fontSize: 12 }}>
            Dinheiro esperado = valor inicial + entradas em dinheiro − saídas em dinheiro.
          </div>
        </Card>
      </div>
      {txType && <TransactionModal session={s} initialType={txType} onClose={() => setTxType(null)} onSaved={() => { setTxType(null); onChanged(); }} />}
      {closing && <CloseModal detail={detail} onClose={() => setClosing(false)} onClosed={() => { setClosing(false); onChanged(); }} />}
      {reversing && (
        <ReasonModal title={`Estornar lançamento #${reversing.id}`} confirmLabel="Estornar"
          message={`Será criado um lançamento inverso de ${brl(reversing.amount_cents)} (${METHOD_LABELS[reversing.payment_method]}) ${isOpen ? 'neste caixa' : 'no seu caixa aberto'}. O lançamento original é mantido.`}
          onClose={() => setReversing(null)}
          onConfirm={async (reason) => {
            await api.post(`/cash/transactions/${reversing.id}/reverse`, { reason });
            toast.success('Lançamento estornado'); setReversing(null); onChanged();
          }} />
      )}
      {sale && <SaleDetail id={sale} canCancel={can('vendas.cancelar')} onClose={() => setSale(null)} onChanged={onChanged} />}
    </div>
  );
}

function TransactionModal({ session, initialType, onClose, onSaved }) {
  const toast = useToast();
  const clients = useFetch('/clients?active=1');
  const [f, setF] = useState({ type: initialType, amount_cents: 0, payment_method: 'DINHEIRO', description: '', client_id: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const cashOnly = ['SANGRIA', 'REFORCO'].includes(f.type);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? e.target.value : e });
  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    try {
      await api.post(`/cash/sessions/${session.id}/transactions`, {
        ...f, payment_method: cashOnly ? 'DINHEIRO' : f.payment_method, client_id: f.client_id ? Number(f.client_id) : null,
        description: f.description || MANUAL_TYPES[f.type],
      });
      toast.success('Lançamento registrado');
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title="Novo lançamento de caixa" onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={submit}>Registrar</Button></>}>
      <ErrorAlert error={error} />
      <form className="form-grid" onSubmit={submit}>
        <Field label="Tipo" className="col-6"><Select value={f.type} onChange={set('type')}>
          {Object.entries(MANUAL_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Valor" required className="col-6"><MoneyInput value={f.amount_cents} onChange={set('amount_cents')} autoFocus /></Field>
        <Field label="Forma de pagamento" className="col-6" help={cashOnly ? 'Sangria e reforço são sempre em dinheiro' : ''}>
          <Select value={cashOnly ? 'DINHEIRO' : f.payment_method} disabled={cashOnly} onChange={set('payment_method')}>
            {Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Cliente" required={f.type === 'RECEBIMENTO'} className="col-6"><Select value={f.client_id} onChange={set('client_id')}>
          <option value="">{f.type === 'RECEBIMENTO' ? 'Selecione…' : 'Nenhum'}</option>{clients.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Descrição" required className="col-12"><Input value={f.description} onChange={set('description')} placeholder={MANUAL_TYPES[f.type]} maxLength={300} /></Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function CloseModal({ detail, onClose, onClosed }) {
  const toast = useToast();
  const [counted, setCounted] = useState(0);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const diff = counted - detail.expectedCash;
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      await api.post(`/cash/sessions/${detail.session.id}/close`, { counted_cents: counted, notes });
      toast.success('Caixa fechado');
      download(`/cash/sessions/${detail.session.id}/report?format=pdf`).catch(() => {});
      onClosed();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={`Fechamento do caixa #${detail.session.id}`} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancelar</Button><Button variant="danger" icon="lock" loading={busy} onClick={submit}>Confirmar fechamento</Button></>}>
      <ErrorAlert error={error} />
      <table className="table mb-2">
        <tbody>
          {Object.entries(detail.byMethod).map(([m, v]) => <tr key={m}><td>{METHOD_LABELS[m]} (líquido)</td><td className="num">{brl(v.net)}</td></tr>)}
          <tr><td className="fw-bold">Dinheiro esperado em caixa</td><td className="num fw-bold">{brl(detail.expectedCash)}</td></tr>
        </tbody>
      </table>
      <div className="form-grid">
        <Field label="Valor contado em dinheiro" required className="col-6"><MoneyInput value={counted} onChange={setCounted} autoFocus /></Field>
        <Field label="Diferença" className="col-6">
          <Input disabled value={`${brl(diff)} ${diff === 0 ? '(confere)' : diff < 0 ? '(falta)' : '(sobra)'}`} style={{ color: diff < 0 ? 'var(--danger)' : diff > 0 ? 'var(--success)' : undefined, fontWeight: 700 }} />
        </Field>
        <Field label="Observações do fechamento" className="col-12"><Textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></Field>
      </div>
      <p className="help">Após o fechamento o relatório em PDF será baixado automaticamente. Nenhum lançamento poderá ser feito neste caixa.</p>
    </Modal>
  );
}

function CashHistory() {
  const { can } = useAuth();
  const [f, setF] = useState({ from: monthStartISO(), to: todayISO(), status: '', operator_id: '' });
  const users = useFetch(can('caixa.ver_todos') ? '/users/options' : null);
  const { data, loading, reload, error } = useFetch(`/cash/sessions${qs(f)}`);
  const [open, setOpen] = useState(null);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <div className="toolbar">
        <Field label="De"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="Até"><Input type="date" value={f.to} onChange={set('to')} /></Field>
        <Field label="Status"><Select value={f.status} onChange={set('status')}><option value="">Todos</option><option value="ABERTO">Abertos</option><option value="FECHADO">Fechados</option></Select></Field>
        {users.data && <Field label="Operador"><Select value={f.operator_id} onChange={set('operator_id')}><option value="">Todos</option>
          {users.data.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>}
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data} onRowClick={(s) => setOpen(s.id)} columns={[
        { key: 'id', label: 'Caixa', render: (s) => `#${s.id}` },
        { key: 'operator_name', label: 'Operador' },
        { key: 'opened_at', label: 'Abertura', render: (s) => datetime(s.opened_at) },
        { key: 'closed_at', label: 'Fechamento', render: (s) => datetime(s.closed_at) || '—' },
        { key: 'opening_cents', label: 'Inicial', num: true, render: (s) => brl(s.opening_cents) },
        { key: 'expected_cents', label: 'Esperado', num: true, render: (s) => (s.expected_cents == null ? '—' : brl(s.expected_cents)) },
        { key: 'counted_cents', label: 'Contado', num: true, render: (s) => (s.counted_cents == null ? '—' : brl(s.counted_cents)) },
        { key: 'difference_cents', label: 'Diferença', num: true, render: (s) => (s.difference_cents == null ? '—'
          : <span className={s.difference_cents < 0 ? 'text-red' : s.difference_cents > 0 ? 'text-green' : ''}>{brl(s.difference_cents)}</span>) },
        { key: 'status', label: 'Status', render: (s) => <Badge tone={s.status === 'ABERTO' ? 'green' : 'slate'}>{s.status === 'ABERTO' ? 'Aberto' : 'Fechado'}</Badge> },
      ]} />
      {open && <SessionModal id={open} onClose={() => { setOpen(null); reload(); }} />}
    </>
  );
}

function SessionModal({ id, onClose }) {
  const { data, loading, reload } = useFetch(`/cash/sessions/${id}`);
  return (
    <Modal title={`Caixa #${id}`} onClose={onClose} size="xl" footer={<Button onClick={onClose}>Fechar</Button>}>
      {loading && !data ? <Spinner /> : data && <SessionPanel detail={data} onChanged={reload} />}
    </Modal>
  );
}
