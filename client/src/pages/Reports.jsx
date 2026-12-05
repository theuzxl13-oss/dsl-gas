import { useState } from 'react';
import { qs, download } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { brl, num, date, datetime, METHOD_LABELS, TYPE_LABELS, ROLE_LABELS, monthStartISO, todayISO } from '../lib/format.js';
import { Button, Field, Input, Select, PageHeader, ErrorAlert, Spinner, useToast } from '../components/ui.jsx';

const TYPES = {
  estoque: { label: 'Estoque', desc: 'Posição, valores e alertas', period: false },
  movimentacoes: { label: 'Movimentações', desc: 'Entradas e saídas de estoque', period: true },
  vendas: { label: 'Vendas', desc: 'Vendas, descontos e cancelamentos', period: true },
  financeiro: { label: 'Financeiro', desc: 'Lançamentos, resultado e formas de pagamento', period: true },
  caixa: { label: 'Caixas', desc: 'Aberturas, fechamentos e diferenças', period: true },
  clientes: { label: 'Clientes', desc: 'Cadastro e volume de compras', period: true },
  funcionarios: { label: 'Funcionários', desc: 'Equipe e desempenho de vendas', period: true },
};

const fmt = (v, t) => {
  if (v === null || v === undefined || v === '') return '';
  if (t === 'money') return brl(v);
  if (t === 'int') return num(v);
  if (t === 'date') return date(v);
  if (t === 'datetime') return datetime(v);
  return String(v);
};

export default function Reports() {
  const toast = useToast();
  const [type, setType] = useState('estoque');
  const [f, setF] = useState({ from: monthStartISO(), to: todayISO() });
  const [applied, setApplied] = useState({ type: 'estoque', f: {} });
  const cats = useFetch('/categories');
  const users = useFetch('/users/options');
  const url = `/reports/${applied.type}${qs(applied.f)}`;
  const { data, loading, error } = useFetch(url);
  const [exporting, setExporting] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const choose = (t) => {
    setType(t);
    const nf = TYPES[t].period ? { from: f.from || monthStartISO(), to: f.to || todayISO() } : {};
    setF(nf);
    setApplied({ type: t, f: nf });
  };
  const exp = async (format) => {
    setExporting(format);
    try { await download(`/reports/${applied.type}${qs({ ...applied.f, format })}`); } catch (e) { toast.error(e.message); } finally { setExporting(''); }
  };

  return (
    <>
      <PageHeader title="Relatórios" subtitle="Filtre, visualize e exporte em PDF ou Excel">
        <Button icon="download" loading={exporting === 'pdf'} onClick={() => exp('pdf')}>Exportar PDF</Button>
        <Button icon="download" variant="success" loading={exporting === 'xlsx'} onClick={() => exp('xlsx')}>Exportar Excel</Button>
      </PageHeader>
      <div className="report-types">
        {Object.entries(TYPES).map(([k, t]) => (
          <button key={k} className={`report-type ${type === k ? 'active' : ''}`} onClick={() => choose(k)}><strong>{t.label}</strong><small>{t.desc}</small></button>
        ))}
      </div>
      <form className="card card-body toolbar" onSubmit={(e) => { e.preventDefault(); setApplied({ type, f: { ...f } }); }}>
        {TYPES[type].period && <>
          <Field label={type === 'clientes' ? 'Cadastrados de' : 'De'}><Input type="date" value={f.from || ''} onChange={set('from')} /></Field>
          <Field label="Até"><Input type="date" value={f.to || ''} onChange={set('to')} /></Field>
        </>}
        {type === 'estoque' && <>
          <Field label="Pesquisar"><Input value={f.q || ''} onChange={set('q')} placeholder="Código/descrição" /></Field>
          <Field label="Categoria"><Select value={f.category_id || ''} onChange={set('category_id')}><option value="">Todas</option>{cats.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Situação"><Select value={f.status || ''} onChange={set('status')}><option value="">Todas</option><option value="ALERTA">Em alerta</option><option value="ZERADO">Zerados</option></Select></Field>
          <Field label="Produtos"><Select value={f.active || ''} onChange={set('active')}><option value="">Ativos</option><option value="all">Todos</option></Select></Field>
        </>}
        {type === 'movimentacoes' && <>
          <Field label="Tipo"><Select value={f.type || ''} onChange={set('type')}><option value="">Todos</option><option value="ENTRADA">Entradas</option><option value="SAIDA">Saídas</option></Select></Field>
          <Field label="Produto/motivo"><Input value={f.q || ''} onChange={set('q')} /></Field>
          <Field label="Responsável"><Select value={f.user_id || ''} onChange={set('user_id')}><option value="">Todos</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        </>}
        {type === 'vendas' && <>
          <Field label="Status"><Select value={f.status || ''} onChange={set('status')}><option value="">Todos</option><option value="CONCLUIDA">Concluídas</option><option value="CANCELADA">Canceladas</option></Select></Field>
          <Field label="Pagamento"><Select value={f.payment_method || ''} onChange={set('payment_method')}><option value="">Todos</option>{Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Vendedor"><Select value={f.user_id || ''} onChange={set('user_id')}><option value="">Todos</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        </>}
        {type === 'financeiro' && <>
          <Field label="Tipo"><Select value={f.type || ''} onChange={set('type')}><option value="">Todos</option>{Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Direção"><Select value={f.direction || ''} onChange={set('direction')}><option value="">Todas</option><option value="E">Entradas</option><option value="S">Saídas</option></Select></Field>
          <Field label="Forma"><Select value={f.payment_method || ''} onChange={set('payment_method')}><option value="">Todas</option>{Object.entries(METHOD_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        </>}
        {type === 'caixa' && <>
          <Field label="Operador"><Select value={f.operator_id || ''} onChange={set('operator_id')}><option value="">Todos</option>{users.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
          <Field label="Status"><Select value={f.status || ''} onChange={set('status')}><option value="">Todos</option><option value="ABERTO">Abertos</option><option value="FECHADO">Fechados</option></Select></Field>
        </>}
        {type === 'clientes' && <>
          <Field label="Tipo"><Select value={f.type || ''} onChange={set('type')}><option value="">Todos</option><option value="PF">PF</option><option value="PJ">PJ</option></Select></Field>
          <Field label="Cidade"><Input value={f.city || ''} onChange={set('city')} /></Field>
        </>}
        {type === 'funcionarios' && <>
          <Field label="Nível"><Select value={f.role || ''} onChange={set('role')}><option value="">Todos</option>{Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Situação"><Select value={f.active || ''} onChange={set('active')}><option value="">Todos</option><option value="1">Ativos</option><option value="0">Inativos</option></Select></Field>
        </>}
        <Button type="submit" variant="primary">Aplicar filtros</Button>
        {TYPES[type].period && <Button onClick={() => { const nf = { ...f, from: '', to: '' }; setF(nf); setApplied({ type, f: nf }); }}>Todo o período</Button>}
      </form>
      <div className="mt-2" />
      <ErrorAlert error={error} />
      {loading && !data ? <Spinner /> : data && (
        <>
          <h2 style={{ fontSize: 17 }}>{data.title}</h2>
          <p className="text-muted" style={{ marginTop: 2 }}>{data.subtitle}</p>
          <div className="summary-grid">{data.summary.map((s) => <div key={s.label} className="summary-item"><small>{s.label}</small><strong>{s.value}</strong></div>)}</div>
          <div className="card"><div className="table-wrap"><table className="table">
            <thead><tr>{data.columns.map((c) => <th key={c.key} className={['money', 'int'].includes(c.type) ? 'num' : ''}>{c.label}</th>)}</tr></thead>
            <tbody>{data.rows.slice(0, 500).map((r, i) => (
              <tr key={i}>{data.columns.map((c) => <td key={c.key} className={['money', 'int'].includes(c.type) ? 'num' : ''}>{fmt(r[c.key], c.type)}</td>)}</tr>))}</tbody>
          </table>
          {data.rows.length === 0 && <div className="empty">Nenhum registro para os filtros selecionados</div>}</div>
          <div className="table-footer"><span>{data.rows.length} registro(s){data.rows.length > 500 && ' — exibindo os 500 primeiros; exporte para ver todos'}</span></div></div>
        </>
      )}
    </>
  );
}
