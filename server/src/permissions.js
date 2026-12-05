// Catálogo de permissões e permissões padrão por papel.
export const PERMISSIONS = {
  'dashboard.ver': 'Ver dashboard',
  'produtos.ver': 'Ver produtos e categorias',
  'produtos.editar': 'Cadastrar/editar produtos e categorias',
  'estoque.movimentar': 'Registrar entradas e saídas de estoque',
  'estoque.autorizar_negativo': 'Autorizar saída sem saldo suficiente',
  'estoque.estornar': 'Estornar movimentações de estoque',
  'clientes.ver': 'Ver clientes',
  'clientes.editar': 'Cadastrar/editar clientes',
  'funcionarios.ver': 'Ver funcionários',
  'funcionarios.editar': 'Cadastrar/editar funcionários e permissões',
  'caixa.operar': 'Abrir, operar e fechar o próprio caixa',
  'caixa.ver_todos': 'Ver e fechar caixas de outros operadores',
  'caixa.autorizar_multiplo': 'Autorizar mais de um caixa aberto por operador',
  'caixa.estornar': 'Estornar lançamentos de caixa',
  'vendas.registrar': 'Registrar vendas',
  'vendas.cancelar': 'Cancelar vendas (estorno)',
  'relatorios.ver': 'Ver e exportar relatórios',
  'auditoria.ver': 'Ver auditoria',
  'backup.gerenciar': 'Gerar e baixar backups',
};

const ALL = Object.keys(PERMISSIONS);

export const ROLE_PERMISSIONS = {
  admin: ALL,
  gerente: ALL.filter((p) => !['funcionarios.editar', 'auditoria.ver', 'backup.gerenciar'].includes(p)),
  funcionario: [
    'dashboard.ver', 'produtos.ver', 'estoque.movimentar', 'clientes.ver', 'clientes.editar',
    'caixa.operar', 'vendas.registrar',
  ],
};

export const ROLE_LABELS = { admin: 'Administrador', gerente: 'Gerente', funcionario: 'Funcionário' };

/** Calcula as permissões efetivas: padrão do papel + concessões − revogações individuais. */
export function effectivePermissions(db, user) {
  const set = new Set(ROLE_PERMISSIONS[user.role] || []);
  const rows = db.prepare('SELECT permission, granted FROM user_permissions WHERE user_id = ?').all(user.id);
  for (const r of rows) {
    if (!PERMISSIONS[r.permission]) continue;
    if (r.granted) set.add(r.permission);
    else set.delete(r.permission);
  }
  // O administrador nunca perde a capacidade de gerenciar usuários (evita lock-out).
  if (user.role === 'admin') set.add('funcionarios.editar').add('funcionarios.ver');
  return [...set].sort();
}
