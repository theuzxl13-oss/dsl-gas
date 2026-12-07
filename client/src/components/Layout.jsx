import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { NAV } from '../nav.jsx';
import { Icon } from './icons.jsx';
import { ROLE_LABELS } from '../lib/format.js';

export default function Layout() {
  const { user, can, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const items = [];
  let pendingSection = null;
  for (const n of NAV) {
    if (n.section) { pendingSection = n.section; continue; }
    if (!can(n.perm)) continue;
    if (pendingSection) { items.push({ section: pendingSection }); pendingSection = null; }
    items.push(n);
  }

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand"><div className="brand-logo">G</div>Gestor ERP</div>
        <nav className="nav">
          {items.map((n, i) => n.section
            ? <div key={i} className="nav-section">{n.section}</div>
            : <NavLink key={n.to} to={n.to} end={n.to === '/'}><Icon name={n.icon} />{n.label}</NavLink>)}
        </nav>
        <div className="sidebar-footer">v1.0 · {new Date().getFullYear()}</div>
      </aside>
      <div className={`backdrop ${open ? 'show' : ''}`} onClick={() => setOpen(false)} />
      <div className="main">
        <header className="topbar">
          <button className="menu-btn" onClick={() => setOpen(true)} aria-label="Abrir menu"><Icon name="menu" /></button>
          <div className="spacer" />
          <Link to="/minha-conta" className="user-chip" title="Minha conta / alterar senha">
            <div className="avatar">{user.name.slice(0, 1).toUpperCase()}</div>
            <div className="meta"><div style={{ color: 'var(--text)', fontWeight: 600 }}>{user.name}</div><small>{ROLE_LABELS[user.role]}</small></div>
          </Link>
          <button className="btn btn-ghost" onClick={logout} title="Sair"><Icon name="logout" /><span className="hide-sm">Sair</span></button>
        </header>
        {import.meta.env.VITE_DEMO && (
          <div className="demo-bar">
            Modo demonstração: os dados ficam salvos apenas neste navegador.
            <button className="btn btn-sm" onClick={() => (confirmReset ? window.__erpDemo?.reset() : setConfirmReset(true))}>
              {confirmReset ? 'Clique de novo para apagar tudo e restaurar' : 'Restaurar dados de exemplo'}
            </button>
          </div>
        )}
        <main className="content"><Outlet /></main>
      </div>
    </div>
  );
}
