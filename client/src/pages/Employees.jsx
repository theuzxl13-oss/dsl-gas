import { useState } from 'react';
import { api, qs } from '../lib/api.js';
import { useFetch, useDebounced } from '../lib/hooks.js';
import { useAuth } from '../lib/auth.jsx';
import { date, datetime, doc, maskDoc, maskPhone, phone, ROLE_LABELS } from '../lib/format.js';
import { Badge, Button, Field, Input, Select, Modal, PageHeader, Table, Tabs, ErrorAlert, useToast, Spinner } from '../components/ui.jsx';
import { HistoryTable } from './Audit.jsx';

const ROLE_TONE = { admin: 'violet', gerente: 'blue', funcionario: 'slate' };

export default function Employees() {
  const { can } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [active, setActive] = useState('1');
  const dq = useDebounced(q);
  const { data, loading, error, reload } = useFetch(`/users${qs({ q: dq, role, active })}`);
  const [editing, setEditing] = useState(null);
  const [detail, setDetail] = useState(null);
  const editable = can('funcionarios.editar');
  return (
    <>
      <PageHeader title="Funcionários" subtitle="Usuários, níveis de acesso e permissões">
        {editable && <Button variant="primary" icon="plus" onClick={() => setEditing({})}>Novo funcionário</Button>}
      </PageHeader>
      <div className="toolbar">
        <Field label="Pesquisar" className="grow"><Input placeholder="Nome, usuário ou cargo" value={q} onChange={(e) => setQ(e.target.value)} /></Field>
        <Field label="Nível"><Select value={role} onChange={(e) => setRole(e.target.value)}><option value="">Todos</option>
          {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Situação"><Select value={active} onChange={(e) => setActive(e.target.value)}><option value="1">Ativos</option><option value="0">Inativos</option><option value="">Todos</option></Select></Field>
      </div>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data} onRowClick={(u) => setDetail(u.id)} columns={[
        { key: 'name', label: 'Nome', render: (u) => <>{u.name} {!u.active && <Badge>Inativo</Badge>} {u.locked_until && <Badge tone="red">Bloqueado</Badge>}</> },
        { key: 'username', label: 'Usuário' },
        { key: 'position', label: 'Cargo' },
        { key: 'role', label: 'Nível', render: (u) => <Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Badge> },
        { key: 'admission_date', label: 'Admissão', render: (u) => date(u.admission_date) },
        { key: 'last_login_at', label: 'Último acesso', render: (u) => datetime(u.last_login_at) || <span className="muted">Nunca</span> },
        { key: 'act', label: '', render: (u) => editable && <Button size="sm" icon="edit" onClick={(e) => { e.stopPropagation(); setEditing(u); }} title="Editar" /> },
      ]} />
      {editing && <EmployeeForm user={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); }} />}
      {detail && <EmployeeDetail id={detail} editable={editable} onClose={() => { setDetail(null); reload(); }} onEdit={(u) => { setDetail(null); setEditing(u); }} />}
    </>
  );
}

function EmployeeForm({ user, onClose, onSaved }) {
  const isNew = !user.id;
  const toast = useToast();
  const [f, setF] = useState({
    name: user.name || '', cpf: maskDoc(user.cpf || '', 'PF'), birth_date: user.birth_date || '', phone: maskPhone(user.phone || ''), email: user.email || '',
    address: user.address || '', position: user.position || '', admission_date: user.admission_date || '', username: user.username || '',
    role: user.role || 'funcionario', active: user.active ?? 1, password: '', confirm: '',
  });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const fe = error?.body?.fields || {};
  const set = (k, fn) => (e) => setF({ ...f, [k]: fn ? fn(e.target.value) : e.target.value });
  const submit = async (e) => {
    e?.preventDefault();
    if (isNew && f.password !== f.confirm) return setError(new Error('A confirmação da senha não confere'));
    setBusy(true); setError(null);
    const { confirm, ...body } = f;
    body.active = !!Number(f.active);
    try {
      if (isNew) await api.post('/users', body);
      else { delete body.password; await api.put(`/users/${user.id}`, body); }
      toast.success(isNew ? 'Funcionário cadastrado. A troca de senha será exigida no primeiro acesso.' : 'Funcionário atualizado');
      onSaved();
    } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <Modal title={isNew ? 'Novo funcionário' : `Editar ${user.name}`} onClose={onClose} size="lg" footer={<>
      <Button onClick={onClose}>Cancelar</Button><Button variant="primary" loading={busy} onClick={submit}>Salvar</Button></>}>
      <ErrorAlert error={error} />
      <form className="form-grid" onSubmit={submit}>
        <div className="col-12 text-muted fw-bold">Dados pessoais</div>
        <Field label="Nome completo" required className="col-6" error={fe.name}><Input value={f.name} onChange={set('name')} maxLength={150} autoFocus /></Field>
        <Field label="CPF" className="col-3" error={fe.cpf}><Input value={f.cpf} onChange={set('cpf', (v) => maskDoc(v, 'PF'))} /></Field>
        <Field label="Nascimento" className="col-3"><Input type="date" value={f.birth_date} onChange={set('birth_date')} /></Field>
        <Field label="Telefone" className="col-4"><Input value={f.phone} onChange={set('phone', maskPhone)} /></Field>
        <Field label="E-mail" className="col-4" error={fe.email}><Input type="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="Endereço" className="col-4"><Input value={f.address} onChange={set('address')} maxLength={300} /></Field>
        <div className="col-12 text-muted fw-bold mt-1">Dados profissionais e acesso</div>
        <Field label="Cargo" className="col-4"><Input value={f.position} onChange={set('position')} maxLength={100} /></Field>
        <Field label="Admissão" className="col-4"><Input type="date" value={f.admission_date} onChange={set('admission_date')} /></Field>
        <Field label="Nível de acesso" required className="col-4"><Select value={f.role} onChange={set('role')}>
          {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Usuário (login)" required className="col-4" error={fe.username}><Input value={f.username} onChange={set('username', (v) => v.replace(/\s/g, ''))} autoComplete="off" maxLength={50} /></Field>
        {isNew ? <>
          <Field label="Senha provisória" required className="col-4" help="Mín. 8 caracteres, letras e números"><Input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></Field>
          <Field label="Confirmar senha" required className="col-4"><Input type="password" value={f.confirm} onChange={set('confirm')} autoComplete="new-password" /></Field>
        </> : <Field label="Situação" className="col-4"><Select value={f.active ? '1' : '0'} onChange={set('active')}><option value="1">Ativo</option><option value="0">Inativo (bloqueia o acesso)</option></Select></Field>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function EmployeeDetail({ id, editable, onClose, onEdit }) {
  const toast = useToast();
  const { data: u, loading, reload } = useFetch(`/users/${id}`);
  const catalog = useFetch(editable ? '/users/permissions/catalog' : null);
  const [tab, setTab] = useState('dados');
  const [perms, setPerms] = useState(null);
  const [pw, setPw] = useState(null);
  const [error, setError] = useState(null);
  const current = perms ?? u?.permissions ?? [];

  const savePerms = async () => {
    setError(null);
    try { await api.put(`/users/${id}/permissions`, { permissions: current }); toast.success('Permissões atualizadas'); setPerms(null); reload(); } catch (e) { setError(e); }
  };
  const resetPw = async () => {
    setError(null);
    try { await api.post(`/users/${id}/reset-password`, { password: pw }); toast.success('Senha redefinida. O funcionário deverá trocá-la no próximo acesso.'); setPw(null); } catch (e) { setError(e); }
  };

  return (
    <Modal title={u?.name || 'Funcionário'} onClose={onClose} size="xl" footer={<>
      {u && editable && <Button icon="key" onClick={() => setPw('')}>Redefinir senha</Button>}
      {u && editable && <Button icon="edit" onClick={() => onEdit(u)}>Editar</Button>}
      <Button onClick={onClose}>Fechar</Button></>}>
      {loading || !u ? <Spinner /> : (
        <>
          <ErrorAlert error={error} />
          {pw !== null && (
            <div className="card card-body mb-2">
              <div className="toolbar" style={{ marginBottom: 0 }}>
                <Field label="Nova senha provisória" className="grow" help="Mín. 8 caracteres, letras e números. Todas as sessões do usuário serão encerradas.">
                  <Input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" autoFocus /></Field>
                <Button variant="primary" onClick={resetPw}>Confirmar</Button><Button onClick={() => setPw(null)}>Cancelar</Button>
              </div>
            </div>
          )}
          <Tabs value={tab} onChange={setTab} tabs={[['dados', 'Dados'], ['perm', `Permissões (${u.permissions.length})`], ['hist', 'Auditoria']]} />
          {tab === 'dados' && (
            <dl className="kv">
              <dt>Usuário</dt><dd>{u.username}</dd>
              <dt>Nível</dt><dd><Badge tone={ROLE_TONE[u.role]}>{ROLE_LABELS[u.role]}</Badge></dd>
              <dt>Cargo</dt><dd>{u.position || '—'}</dd>
              <dt>Admissão</dt><dd>{date(u.admission_date) || '—'}</dd>
              <dt>CPF</dt><dd>{doc(u.cpf) || '—'}</dd>
              <dt>Nascimento</dt><dd>{date(u.birth_date) || '—'}</dd>
              <dt>Telefone</dt><dd>{phone(u.phone) || '—'}</dd>
              <dt>E-mail</dt><dd>{u.email || '—'}</dd>
              <dt>Endereço</dt><dd>{u.address || '—'}</dd>
              <dt>Situação</dt><dd>{u.active ? <Badge tone="green">Ativo</Badge> : <Badge>Inativo</Badge>} {u.must_change_password ? <Badge tone="amber">Troca de senha pendente</Badge> : null}</dd>
              <dt>Último acesso</dt><dd>{datetime(u.last_login_at) || 'Nunca'}</dd>
              <dt>Cadastrado em</dt><dd>{datetime(u.created_at)}</dd>
            </dl>
          )}
          {tab === 'perm' && (
            <>
              <p className="text-muted" style={{ marginTop: 0 }}>
                As permissões padrão vêm do nível <strong>{ROLE_LABELS[u.role]}</strong>. {editable ? 'Marque ou desmarque para conceder ou revogar individualmente.' : ''}
              </p>
              <div className="perm-grid">
                {Object.entries(catalog.data?.permissions || Object.fromEntries(u.permissions.map((p) => [p, p]))).map(([k, label]) => {
                  const isDefault = catalog.data?.roles[u.role]?.includes(k);
                  return (
                    <label key={k} className="perm-item check" style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                      <span className="check">
                        <input type="checkbox" disabled={!editable} checked={current.includes(k)}
                          onChange={(e) => setPerms(e.target.checked ? [...current, k] : current.filter((p) => p !== k))} />
                        {label}
                      </span>
                      <small>{k}{isDefault ? ' · padrão do nível' : ''}</small>
                    </label>
                  );
                })}
              </div>
              {editable && perms && <div className="actions mt-2"><Button variant="primary" onClick={savePerms}>Salvar permissões</Button><Button onClick={() => setPerms(null)}>Descartar</Button></div>}
            </>
          )}
          {tab === 'hist' && <HistoryTable rows={u.history} />}
        </>
      )}
    </Modal>
  );
}
