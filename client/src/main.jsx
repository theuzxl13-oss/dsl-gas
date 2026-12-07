import { createRoot } from 'react-dom/client';
import { BrowserRouter, HashRouter } from 'react-router-dom';
import App from './App.jsx';
import { AuthProvider } from './lib/auth.jsx';
import { ToastProvider } from './components/ui.jsx';
import './styles.css';

// No modo demonstração (GitHub Pages) a API roda no próprio navegador e as rotas usam hash.
const DEMO = !!import.meta.env.VITE_DEMO;
const Router = DEMO ? HashRouter : BrowserRouter;
const root = createRoot(document.getElementById('root'));

function render() {
  root.render(
    <Router>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </Router>
  );
}

if (DEMO) {
  const msg = (t) => root.render(<div className="login-page"><div className="login-card" style={{ textAlign: 'center' }}><div className="spinner" /><p>{t}</p></div></div>);
  msg('Carregando demonstração…');
  import('../demo/boot.js')
    .then((m) => m.boot(msg))
    .then(render)
    .catch((e) => root.render(<div className="login-page"><div className="login-card"><h2>Falha ao iniciar a demonstração</h2><pre className="json">{String(e?.stack || e)}</pre></div></div>));
} else {
  render();
}
