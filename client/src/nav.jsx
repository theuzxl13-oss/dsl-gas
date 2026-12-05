import Dashboard from './pages/Dashboard.jsx';
import Products from './pages/Products.jsx';
import Movements from './pages/Movements.jsx';
import Sales from './pages/Sales.jsx';
import Clients from './pages/Clients.jsx';
import Employees from './pages/Employees.jsx';
import Cash from './pages/Cash.jsx';
import Reports from './pages/Reports.jsx';
import Audit from './pages/Audit.jsx';
import Backups from './pages/Backups.jsx';

export const NAV = [
  { section: 'Principal' },
  { to: '/', label: 'Dashboard', icon: 'dashboard', perm: 'dashboard.ver', element: <Dashboard /> },
  { to: '/vendas', label: 'Vendas (PDV)', icon: 'cart', perm: 'vendas.registrar', element: <Sales /> },
  { to: '/caixa', label: 'Fluxo de caixa', icon: 'cash', perm: 'caixa.operar', element: <Cash /> },
  { section: 'Estoque' },
  { to: '/produtos', label: 'Produtos', icon: 'box', perm: 'produtos.ver', element: <Products /> },
  { to: '/movimentacoes', label: 'Entradas e saídas', icon: 'swap', perm: 'produtos.ver', element: <Movements /> },
  { section: 'Cadastros' },
  { to: '/clientes', label: 'Clientes', icon: 'users', perm: 'clientes.ver', element: <Clients /> },
  { to: '/funcionarios', label: 'Funcionários', icon: 'badge', perm: 'funcionarios.ver', element: <Employees /> },
  { section: 'Gestão' },
  { to: '/relatorios', label: 'Relatórios', icon: 'chart', perm: 'relatorios.ver', element: <Reports /> },
  { to: '/auditoria', label: 'Auditoria', icon: 'shield', perm: 'auditoria.ver', element: <Audit /> },
  { to: '/backup', label: 'Backup', icon: 'database', perm: 'backup.gerenciar', element: <Backups /> },
];
