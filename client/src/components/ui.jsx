import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './icons.jsx';
import { brl } from '../lib/format.js';

/* ===== Toasts ===== */
const ToastCtx = createContext(() => {});
export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = 'info') => {
    const id = Math.random();
    setItems((x) => [...x, { id, message, type }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status">
        {items.map((t) => <div key={t.id} className={`toast ${t.type}`}>{t.message}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => {
  const push = useContext(ToastCtx);
  return { success: (m) => push(m, 'success'), error: (m) => push(m, 'error'), info: (m) => push(m, 'info') };
};

/* ===== Layout helpers ===== */
export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-header">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      <div className="actions">{children}</div>
    </div>
  );
}
export function Card({ title, actions, children, bodyClass = 'card-body', className = '' }) {
  return (
    <div className={`card ${className}`}>
      {(title || actions) && <div className="card-header"><h3>{title}</h3><div className="actions">{actions}</div></div>}
      <div className={bodyClass}>{children}</div>
    </div>
  );
}
export function Stat({ icon, tone = 'blue', label, value, hint }) {
  return (
    <div className="card stat">
      <div className={`icon tone-${tone}`}><Icon name={icon} /></div>
      <div><div className="label">{label}</div><div className="value">{value}</div>{hint && <div className="hint">{hint}</div>}</div>
    </div>
  );
}
export function Badge({ tone = 'slate', children }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
export function Spinner() { return <div className="spinner" aria-label="Carregando" />; }

export function Button({ variant, size, icon, children, loading, className = '', ...rest }) {
  return (
    <button type="button" className={`btn ${variant ? 'btn-' + variant : ''} ${size ? 'btn-' + size : ''} ${className}`} disabled={loading || rest.disabled} {...rest}>
      {icon && <Icon name={icon} />}{loading ? 'Aguarde…' : children}
    </button>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map(([k, label]) => (
        <button key={k} role="tab" aria-selected={value === k} className={`tab ${value === k ? 'active' : ''}`} onClick={() => onChange(k)}>{label}</button>
      ))}
    </div>
  );
}

/* ===== Forms ===== */
export function Field({ label, required, error, help, className = '', children }) {
  return (
    <div className={`field ${className}`}>
      {label && <label>{label}{required && <span className="req"> *</span>}</label>}
      {children}
      {error && <div className="field-error">{error}</div>}
      {help && !error && <div className="help">{help}</div>}
    </div>
  );
}
export function Input({ invalid, className = '', ...p }) { return <input className={`input ${invalid ? 'invalid' : ''} ${className}`} {...p} />; }
export function Select({ children, className = '', ...p }) { return <select className={`select ${className}`} {...p}>{children}</select>; }
export function Textarea(p) { return <textarea className="textarea" {...p} />; }

/** Campo monetário: o valor é mantido em centavos. Digitação estilo caixa registradora. */
export function MoneyInput({ value, onChange, ...p }) {
  return (
    <input
      className="input" inputMode="numeric" {...p}
      value={brl(value || 0)}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 12);
        onChange(Number(digits || 0));
      }}
      onFocus={(e) => setTimeout(() => e.target.setSelectionRange(e.target.value.length, e.target.value.length))}
    />
  );
}

/* ===== Modal ===== */
export function Modal({ title, onClose, children, footer, size = '' }) {
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-header"><h2>{title}</h2><button className="close-btn" onClick={onClose} aria-label="Fechar">×</button></div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

/** Modal de justificativa obrigatória (estornos e cancelamentos). */
export function ReasonModal({ title, message, confirmLabel = 'Confirmar', onConfirm, onClose, danger = true }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e) => {
    e?.preventDefault();
    if (reason.trim().length < 5) return setError('Informe uma justificativa com pelo menos 5 caracteres');
    setBusy(true);
    try { await onConfirm(reason.trim()); } catch (err) { setError(err.message); setBusy(false); }
  };
  return (
    <Modal title={title} onClose={onClose} size="sm" footer={<>
      <Button onClick={onClose}>Voltar</Button>
      <Button variant={danger ? 'danger' : 'primary'} loading={busy} onClick={submit}>{confirmLabel}</Button>
    </>}>
      <form onSubmit={submit}>
        {message && <p className="text-muted" style={{ marginTop: 0 }}>{message}</p>}
        <Field label="Justificativa" required error={error}>
          <Textarea autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
        </Field>
      </form>
    </Modal>
  );
}

/* ===== Tabela ===== */
export function Table({ columns, rows, onRowClick, empty = 'Nenhum registro encontrado', rowClass, loading, footer }) {
  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table">
          <thead><tr>{columns.map((c) => <th key={c.key} className={c.num ? 'num' : ''}>{c.label}</th>)}</tr></thead>
          <tbody>
            {rows?.map((r, i) => (
              <tr key={r.id ?? i} className={`${onRowClick ? 'clickable' : ''} ${rowClass?.(r) || ''}`} onClick={onRowClick ? () => onRowClick(r) : undefined}>
                {columns.map((c) => <td key={c.key} className={c.num ? 'num' : ''}>{c.render ? c.render(r) : r[c.key]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {loading && !rows?.length && <Spinner />}
        {!loading && rows && rows.length === 0 && <div className="empty">{empty}</div>}
      </div>
      {rows && rows.length > 0 && <div className="table-footer"><span>{rows.length} registro(s)</span>{footer}</div>}
    </div>
  );
}

export function ErrorAlert({ error }) {
  if (!error) return null;
  return <div className="alert alert-error">{typeof error === 'string' ? error : error.message}</div>;
}
