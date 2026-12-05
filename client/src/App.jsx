import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import Layout from './components/Layout.jsx';
import { Spinner } from './components/ui.jsx';
import Login from './pages/Login.jsx';
import ChangePassword from './pages/ChangePassword.jsx';
import { NAV } from './nav.jsx';

export default function App() {
  const { user, can } = useAuth();
  if (user === undefined) return <Spinner />;
  if (!user) return <Routes><Route path="*" element={<Login />} /></Routes>;
  if (user.must_change_password) return <ChangePassword forced />;
  const allowed = NAV.filter((n) => n.to && can(n.perm));
  return (
    <Routes>
      <Route element={<Layout />}>
        {allowed.map((n) => <Route key={n.to} path={n.to} element={n.element} />)}
        <Route path="/minha-conta" element={<ChangePassword />} />
        <Route path="*" element={allowed[0] ? <Navigate to={allowed[0].to} replace /> : <NoAccess />} />
      </Route>
    </Routes>
  );
}

function NoAccess() {
  return <div className="card card-body">Seu usuário não possui permissões de acesso. Contate o administrador.</div>;
}
