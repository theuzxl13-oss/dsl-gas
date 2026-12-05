import { useCallback, useRef, useState } from 'react';
import { Modal, Button, Field, Input, ErrorAlert } from './ui.jsx';

/**
 * Fluxo de autorização de supervisor.
 * run(fn): executa fn(authorization). Se o servidor responder 409 NEEDS_AUTHORIZATION,
 * abre um modal para confirmar (quem tem permissão) ou informar usuário/senha de um gerente,
 * e reexecuta fn com a autorização.
 */
export function useAuthorization() {
  const [state, setState] = useState(null);
  const pending = useRef(null);

  const run = useCallback(async (fn) => {
    try {
      return await fn(undefined);
    } catch (e) {
      if (e.code !== 'NEEDS_AUTHORIZATION') throw e;
      return new Promise((resolve, reject) => {
        pending.current = { fn, resolve, reject };
        setState({ message: e.message, canSelf: e.body.canSelfAuthorize });
      });
    }
  }, []);

  const close = () => {
    pending.current?.reject(Object.assign(new Error('Operação cancelada'), { cancelled: true }));
    pending.current = null;
    setState(null);
  };

  const modal = state && (
    <AuthorizeModal
      message={state.message}
      canSelf={state.canSelf}
      onClose={close}
      onSubmit={async (auth) => {
        const r = await pending.current.fn(auth);
        pending.current.resolve(r);
        pending.current = null;
        setState(null);
      }}
    />
  );
  return [run, modal];
}

function AuthorizeModal({ message, canSelf, onSubmit, onClose }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (auth) => {
    setBusy(true); setError(null);
    try { await onSubmit(auth); } catch (e) { setError(e); setBusy(false); }
  };
  return (
    <Modal title="Autorização necessária" onClose={onClose} size="sm" footer={<>
      <Button onClick={onClose}>Cancelar</Button>
      {canSelf
        ? <Button variant="danger" loading={busy} onClick={() => submit({ force: true })}>Autorizar e continuar</Button>
        : <Button variant="primary" loading={busy} onClick={() => submit({ username, password })} disabled={!username || !password}>Autorizar</Button>}
    </>}>
      <div className="alert alert-warning">{message}</div>
      <ErrorAlert error={error} />
      {canSelf ? (
        <p>Você possui permissão para autorizar esta operação. A autorização ficará registrada em seu nome na auditoria.</p>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); submit({ username, password }); }}>
          <p className="text-muted" style={{ marginTop: 0 }}>Um gerente ou administrador deve informar suas credenciais:</p>
          <Field label="Usuário do autorizador" required><Input autoFocus value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" /></Field>
          <Field label="Senha" required className="mt-1"><Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></Field>
          <button type="submit" hidden />
        </form>
      )}
    </Modal>
  );
}
