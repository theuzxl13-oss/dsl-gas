import { useEffect, useState } from 'react';
import { api, qs } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { num, brl, monthStartISO, todayISO } from '../lib/format.js';
import { Button, Field, Input, Select, MoneyInput, Modal, PageHeader, Textarea, ErrorAlert, ReasonModal, useToast } from '../components/ui.jsx';
import { useAuthorization } from '../components/Authorization.jsx';
import { MovementsTable } from './Products.jsx';

const REASONS = {
  ENTRADA: ['Compra de fornecedor', 'Devolução de cliente', 'Ajuste de inventário', 'Transferência recebida', 'Bonificação', 'Outro'],
  SAIDA: ['Ajuste de inventário', 'Perda/avaria', 'Uso interno', 'Transferência enviada', 'Devolução a fornecedor', 'Venda externa', 'Outro'],
};

export default function Movements() {
  const { can } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ from: monthStartISO(), to: todayISO(), type: '', q: '' });
  const dq = useDebounced(f.q);
  const { data, loading, reload, error } = useFetch(`/stock/movements${qs({ ...f, q: dq })}`);
  const [creating, setCreating] = useState(null);
  const [reversing, setReversing] = useState(null);
  const [runAuth, authModal] = useAuthorization();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Entradas e saídas" subtitle="Movimentações de estoque com responsável, data/hora e motivo">
        {can('estoque.movimentar') && <>
          <Button variant="success" icon="plus" onClick={() => setCreating({ type: 'ENTRADA' })}>Entrada</Button>
          <Button variant="danger" icon="plus" onClick={() => setCreating({ type: 'SAIDA' })}>Saída</Button>
        </>}
      </PageHeader>
      <div className="toolbar">
        <Field label="Pesquisar" className="grow"><Input placeholder="Produto, código ou motivo" value={f.q} onChange={set('q')} /></Field>
        <Field label="De"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="Até"><Input type="date" value={f.to} onChange={set('to')} /></Field>
        <Field label="Tipo"><Select value={f.type} onChange={set('type')}><option value="">Todos</option><option value="ENTRADA">Entradas</option><option value="SAIDA">Saídas</option></Select></Field>
      </div>
      <ErrorAlert error={error} />
      <MovementsTable loading={loading} rows={data} onReverse={can('estoque.estornar') ? setReversing : null} />
      {creating && <MovementModal initial={creating} onClose={() => setCreating(null)} onSaved={() => { setCreating(null); reload(); }} />}
      {reversing && (
        <ReasonModal
          title={`Estornar movimentação #${reversing.id}`}
          message={`Será criada uma ${reversing.type === 'ENTRADA' ? 'saída' : 'entrada'} de ${num(reversing.quantity)} un. de "${reversing.product_description}". O registro original é mantido.`}
          confirmLabel="Estornar"
          onClose={() => setReversing(null)}
          onConfirm={async (reason) => {
            try {
              await runAuth((authorization) => api.post(`/stock/movements/${reversing.id}/reverse`, { reason, authorization }));
            } catch (e) { if (e.cancelled) return; throw e; }
            toast.success('Movimentação estornada'); setReversing(null); reload();
          }}
        />
      )}
      {authModal}
    </>
  );
}

export function MovementModal({ initial, onClose, onSaved }) {
  const toast = useToast();
  const [runAuth, authModal] = useAuthorization();
  const products = useFetch('/products?active=1');
  const [f, setF] = useState({ product_id: initial.product_id || '', type: initial.type || 'ENTRADA', quantity: 1, reason: '', reasonOther: '', notes: '', unit_cost_cents: 0, useCost: false });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const product = products.data?.find((p) => p.id === Number(f.product_id));
  useEffect(() => { setF((x) => ({ ...x, reason: '' })); }, [f.type]);
  const set = (k) => (e) => setF({ ...f, [k]: e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e });
  const after = product ? product.quantity + (f.type === 'ENTRADA' ? 1 : -1) * Number(f.quantity || 0) : null;

  const submit = async (e) => {
    e?.preventDefault();
    setBusy(true); setError(null);
    const reason = f.reason === 'Outro' ? f.reasonOther : f.reason;
    try {
      await runAuth((authorization) => api.post('/stock/movements', {
        product_id: Number(f.product_id), type: f.type, quantity: Number(f.quantity), reason, notes: f.notes,
        unit_cost_cents: f.type === 'ENTRADA' && f.useCost ? f.unit_cost_cents : null, authorization,
      }));
      toast.success(f.type === 'ENTRADA' ? 'Entrada registrada' : 'Saída registrada');
      onSaved();
    } catch (err) { if (!err.cancelled) setError(err); setBusy(false); }
  };

  return (
    <Modal title={f.type === 'ENTRADA' ? 'Registrar entrada de estoque' : 'Registrar saída de estoque'} onClose={onClose} footer={<>
      <Button onClick={onClose}>Cancelar</Button>
      <Button variant={f.type === 'ENTRADA' ? 'success' : 'danger'} loading={busy} onClick={submit}>Confirmar {f.type === 'ENTRADA' ? 'entrada' : 'saída'}</Button></>}>
      <ErrorAlert error={error} />
      <form className="form-grid" onSubmit={submit}>
        <Field label="Tipo" className="col-4"><Select value={f.type} onChange={set('type')}><option value="ENTRADA">Entrada</option><option value="SAIDA">Saída</option></Select></Field>
        <Field label="Produto" required className="col-8"><Select value={f.product_id} onChange={set('product_id')}>
          <option value="">Selecione…</option>
          {products.data?.map((p) => <option key={p.id} value={p.id}>{p.code} — {p.description} (saldo {num(p.quantity)})</option>)}</Select></Field>
        <Field label="Quantidade" required className="col-4"><Input type="number" min="1" step="1" value={f.quantity} onChange={set('quantity')} /></Field>
        <Field label="Motivo" required className="col-8"><Select value={f.reason} onChange={set('reason')}>
          <option value="">Selecione…</option>{REASONS[f.type].map((r) => <option key={r}>{r}</option>)}</Select></Field>
        {f.reason === 'Outro' && <Field label="Descreva o motivo" required className="col-12"><Input value={f.reasonOther} onChange={set('reasonOther')} maxLength={200} /></Field>}
        {f.type === 'ENTRADA' && (
          <>
            <div className="col-12"><label className="check"><input type="checkbox" checked={f.useCost} onChange={set('useCost')} /> Informar custo unitário (atualiza o custo médio)</label></div>
            {f.useCost && <Field label="Custo unitário" className="col-6"><MoneyInput value={f.unit_cost_cents} onChange={set('unit_cost_cents')} /></Field>}
          </>
        )}
        <Field label="Observações" className="col-12"><Textarea value={f.notes} onChange={set('notes')} maxLength={500} style={{ minHeight: 60 }} /></Field>
        {product && (
          <div className={`col-12 alert ${after < 0 ? 'alert-warning' : 'alert-info'}`} style={{ marginBottom: 0 }}>
            Saldo atual: <strong>{num(product.quantity)} {product.unit}</strong> → após a operação: <strong>{num(after)} {product.unit}</strong>
            {f.type === 'ENTRADA' && f.useCost && <> · custo atual {brl(product.cost_cents)}</>}
            {after < 0 && <div>Saldo insuficiente: será exigida autorização de gerente/administrador.</div>}
          </div>
        )}
        <button type="submit" hidden />
      </form>
      {authModal}
    </Modal>
  );
}
