import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Button, Card, Field, Input, ErrorAlert, PageHeader, useToast } from '../components/ui.jsx';
import { ROLE_LABELS } from '../lib/format.js';

export default function ChangePassword({ forced }) {
  const { user, setUser, logout } = useAuth();
  const toast = useToast();
  const [f, setF] = useState({ current_password: '', new_password: '', confirm: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (f.new_password !== f.confirm) return setError('A confirmação não confere com a nova senha');
    setBusy(true); setError(null);
    try {
      const r = await api.post('/auth/change-password', { current_password: f.current_password, new_password: f.new_password });
      toast.success('Senha alterada com sucesso');
      setF({ current_password: '', new_password: '', confirm: '' });
      setUser(r.user);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  const form = (
    <form onSubmit={submit}>
      <ErrorAlert error={error} />
      <Field label="Senha atual" required><Input type="password" autoComplete="current-password" value={f.current_password} onChange={(e) => setF({ ...f, current_password: e.target.value })} /></Field>
      <Field label="Nova senha" required help="Mínimo de 8 caracteres, com letras e números." className="mt-1">
        <Input type="password" autoComplete="new-password" value={f.new_password} onChange={(e) => setF({ ...f, new_password: e.target.value })} />
      </Field>
      <Field label="Confirmar nova senha" required className="mt-1"><Input type="password" autoComplete="new-password" value={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.value })} /></Field>
      <div className="actions mt-2">
        <Button type="submit" variant="primary" loading={busy}>Alterar senha</Button>
        {forced && <Button onClick={logout}>Sair</Button>}
      </div>
    </form>
  );
  if (forced) {
    return (
      <div className="login-page">
        <div className="login-card">
          <h2 style={{ fontSize: 20 }}>Defina uma nova senha</h2>
          <p className="text-muted">Olá, {user.name}. Por segurança, altere a senha provisória antes de continuar.</p>
          {form}
        </div>
      </div>
    );
  }
  return (
    <>
      <PageHeader title="Minha conta" subtitle="Seus dados de acesso e troca de senha" />
      <div className="grid grid-2">
        <Card title="Dados do usuário">
          <dl className="kv">
            <dt>Nome</dt><dd>{user.name}</dd>
            <dt>Usuário</dt><dd>{user.username}</dd>
            <dt>Nível</dt><dd>{ROLE_LABELS[user.role]}</dd>
            <dt>Cargo</dt><dd>{user.position || '-'}</dd>
            <dt>Permissões</dt><dd>{user.permissions.length} ativas</dd>
          </dl>
        </Card>
        <Card title="Alterar senha">{form}</Card>
      </div>
    </>
  );
}
