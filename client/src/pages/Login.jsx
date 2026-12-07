import { useState } from 'react';
import { useAuth } from '../lib/auth.jsx';
import { Button, Field, Input, ErrorAlert } from '../components/ui.jsx';

export default function Login() {
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await login(username, password); } catch (err) { setError(err); setBusy(false); }
  };
  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <div className="brand"><div className="brand-logo" style={{ color: '#fff' }}>G</div>Gestor ERP</div>
        <h2 style={{ fontSize: 20, marginBottom: 4 }}>Acessar o sistema</h2>
        <p className="text-muted" style={{ marginTop: 0 }}>Entre com seu usuário e senha individuais.</p>
        <ErrorAlert error={error} />
        <Field label="Usuário"><Input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required /></Field>
        <Field label="Senha" className="mt-1"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required /></Field>
        <Button type="submit" variant="primary" size="lg" className="btn-block mt-2" loading={busy}>Entrar</Button>
        {import.meta.env.VITE_DEMO && <DemoUsers onPick={(u, p) => { setUsername(u); setPassword(p); }} />}
      </form>
    </div>
  );
}

const DEMO_USERS = [
  ['admin', 'Admin1234', 'Administrador'], ['gerente', 'Gerente123', 'Gerente'], ['caixa', 'Caixa1234', 'Funcionária (caixa)'],
];

function DemoUsers({ onPick }) {
  return (
    <div className="alert alert-info mt-2" style={{ marginBottom: 0 }}>
      <strong>Demonstração</strong> — clique para preencher:
      <ul className="list" style={{ marginTop: 6 }}>
        {DEMO_USERS.map(([u, p, r]) => (
          <li key={u} style={{ padding: '6px 0', cursor: 'pointer' }} onClick={() => onPick(u, p)}>
            <span>{r}</span><code>{u} / {p}</code>
          </li>
        ))}
      </ul>
    </div>
  );
}
