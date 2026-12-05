import { Link } from 'react-router-dom';
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from 'chart.js';
import { Bar } from 'react-chartjs-2';
import { useFetch } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { brl, num, date, datetime, METHOD_LABELS, TYPE_LABELS } from '../lib/format.js';
import { Card, PageHeader, Stat, Spinner, Badge, ErrorAlert, Button } from '../components/ui.jsx';

ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip);

const SERIES = '#257de0';

export default function Dashboard() {
  const { data: d, error, loading, reload } = useFetch('/dashboard');
  const { user, can } = useAuth();
  if (loading && !d) return <Spinner />;
  if (error) return <ErrorAlert error={error} />;
  const fin = d.financial;
  const stockIn = d.stockToday.find((x) => x.type === 'ENTRADA')?.q || 0;
  const stockOut = d.stockToday.find((x) => x.type === 'SAIDA')?.q || 0;
  const myCash = d.myCash[0];

  return (
    <>
      <PageHeader title={`Olá, ${user.name.split(' ')[0]}`} subtitle={`Visão geral do negócio — ${date(new Date().toLocaleDateString('sv-SE'))}`}>
        <Button icon="undo" onClick={reload}>Atualizar</Button>
      </PageHeader>

      <div className="grid grid-4 mb-2">
        {fin && <Stat icon="dollar" tone="green" label="Faturamento hoje" value={brl(fin.today.revenue)} hint={`${fin.today.salesCount} venda(s)`} />}
        {fin && <Stat icon="trendUp" tone="blue" label="Faturamento no mês" value={brl(fin.month.revenue)} hint={`Lucro bruto ${brl(fin.month.grossProfit)}`} />}
        {fin && <Stat icon="trendUp" tone="green" label="Entradas de caixa hoje" value={brl(fin.today.totalIn)} />}
        {fin && <Stat icon="trendDown" tone="red" label="Saídas de caixa hoje" value={brl(fin.today.totalOut)} />}
        <Stat icon="box" tone="violet" label="Produtos ativos" value={num(d.products)} hint={`Valor em estoque ${brl(d.stockValue)}`} />
        <Stat icon="alert" tone={d.lowStock ? 'amber' : 'green'} label="Estoque baixo" value={num(d.lowStock)} hint="Itens no mínimo ou abaixo" />
        <Stat icon="users" tone="blue" label="Clientes" value={num(d.clients)} />
        <Stat icon="badge" tone="slate" label="Funcionários ativos" value={num(d.employees)} />
        <Stat icon="swap" tone="slate" label="Estoque hoje" value={`+${num(stockIn)} / −${num(stockOut)}`} hint="Unidades entradas / saídas" />
        <Stat icon="cash" tone={myCash ? 'green' : 'amber'} label="Meu caixa"
          value={myCash ? 'Aberto' : 'Fechado'}
          hint={myCash ? `Dinheiro em caixa: ${brl(myCash.expectedCash)}` : `${d.openCashSessions} caixa(s) aberto(s) no total`} />
      </div>

      {fin && (
        <div className="grid grid-3 mb-2">
          <Card title="Faturamento — últimos 30 dias">
            <div className="chart-box">
              <Bar
                data={{
                  labels: d.revenue30.map((x) => date(x.day).slice(0, 5)),
                  datasets: [{ label: 'Faturamento', data: d.revenue30.map((x) => x.total / 100), backgroundColor: SERIES, borderRadius: 4, maxBarThickness: 18 }],
                }}
                options={{
                  maintainAspectRatio: false,
                  plugins: { legend: { display: false }, tooltip: { callbacks: { title: (i) => date(d.revenue30[i[0].dataIndex].day), label: (c) => brl(Math.round(c.raw * 100)) } } },
                  scales: {
                    x: { grid: { display: false }, ticks: { color: '#64748b', maxRotation: 0, autoSkip: true, maxTicksLimit: 10 } },
                    y: { grid: { color: '#eef2f7' }, border: { display: false }, ticks: { color: '#64748b', callback: (v) => brl(v * 100).replace(',00', '') } },
                  },
                }}
              />
            </div>
          </Card>
          <Card title="Recebido no mês por forma de pagamento" bodyClass="card-body">
            <ul className="list">
              {['DINHEIRO', 'PIX', 'CREDITO', 'DEBITO'].map((m) => {
                const r = fin.month.byMethod.find((x) => x.payment_method === m);
                const v = (r?.total_in || 0) - (r?.total_out || 0);
                const max = Math.max(1, ...fin.month.byMethod.map((x) => x.total_in - x.total_out));
                return (
                  <li key={m} style={{ flexDirection: 'column', gap: 6 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{METHOD_LABELS[m]}</span><strong>{brl(v)}</strong></div>
                    <div style={{ height: 6, background: '#eef2f7', borderRadius: 4 }}>
                      <div style={{ width: `${Math.max(0, (v / max) * 100)}%`, height: 6, background: SERIES, borderRadius: 4 }} />
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="mt-2 text-muted" style={{ fontSize: 12 }}>Valores líquidos (entradas − saídas) do mês.</div>
          </Card>
        </div>
      )}

      <div className="grid grid-2">
        <Card title="Estoque baixo" actions={can('produtos.ver') && <Link to="/produtos?status=ALERTA">Ver todos</Link>} bodyClass="">
          {d.lowStockList.length === 0 ? <div className="empty">Nenhum produto com estoque baixo 🎉</div> : (
            <table className="table"><thead><tr><th>Produto</th><th className="num">Atual</th><th className="num">Mínimo</th></tr></thead>
              <tbody>{d.lowStockList.map((p) => (
                <tr key={p.id}><td>{p.code} — {p.description}</td>
                  <td className="num"><Badge tone={p.quantity <= 0 ? 'red' : 'amber'}>{num(p.quantity)} {p.unit}</Badge></td>
                  <td className="num">{num(p.min_stock)}</td></tr>))}</tbody></table>
          )}
        </Card>
        <Card title="Últimas movimentações de estoque" actions={<Link to="/movimentacoes">Ver todas</Link>} bodyClass="">
          {d.lastMovements.length === 0 ? <div className="empty">Sem movimentações</div> : (
            <table className="table"><tbody>{d.lastMovements.map((m) => (
              <tr key={m.id}>
                <td><Badge tone={m.type === 'ENTRADA' ? 'green' : 'red'}>{m.type === 'ENTRADA' ? 'Entrada' : 'Saída'}</Badge></td>
                <td>{m.description}<div className="text-muted" style={{ fontSize: 12 }}>{m.reason} · {m.user_name}</div></td>
                <td className="num">{num(m.quantity)}</td>
                <td className="num text-muted">{datetime(m.created_at)}</td>
              </tr>))}</tbody></table>
          )}
        </Card>
        {fin && (
          <Card title="Últimos lançamentos financeiros" actions={<Link to="/caixa">Caixa</Link>} bodyClass="">
            {d.lastTransactions.length === 0 ? <div className="empty">Sem lançamentos</div> : (
              <table className="table"><tbody>{d.lastTransactions.map((t) => (
                <tr key={t.id}>
                  <td><Badge tone={t.direction === 'E' ? 'green' : 'red'}>{TYPE_LABELS[t.type]}</Badge></td>
                  <td>{t.description}<div className="text-muted" style={{ fontSize: 12 }}>{METHOD_LABELS[t.payment_method]} · {t.user_name}</div></td>
                  <td className={`num ${t.direction === 'E' ? 'text-green' : 'text-red'}`}>{t.direction === 'E' ? '+' : '−'}{brl(t.amount_cents)}</td>
                  <td className="num text-muted">{datetime(t.created_at)}</td>
                </tr>))}</tbody></table>
            )}
          </Card>
        )}
        {fin && (
          <Card title="Produtos mais vendidos no mês" bodyClass="">
            {d.topProducts.length === 0 ? <div className="empty">Sem vendas no mês</div> : (
              <table className="table"><thead><tr><th>Produto</th><th className="num">Qtd</th><th className="num">Total</th></tr></thead>
                <tbody>{d.topProducts.map((p, i) => (
                  <tr key={i}><td>{p.description}</td><td className="num">{num(p.q)}</td><td className="num">{brl(p.total)}</td></tr>))}</tbody></table>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
