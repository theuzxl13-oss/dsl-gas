import { describe, it, expect, beforeAll } from 'vitest';
import { setup, login } from './helpers.js';

let app, admin, func;
beforeAll(async () => {
  ({ app } = await setup());
  admin = await login(app, 'admin');
  func = await login(app, 'func');
});

describe('Clientes', () => {
  it('valida CPF/CNPJ e e-mail', async () => {
    expect((await func.post('/api/clients').send({ type: 'PF', name: 'A', document: '123.456.789-00' })).status).toBe(400);
    expect((await func.post('/api/clients').send({ type: 'PJ', name: 'B', document: '11.111.111/1111-11' })).status).toBe(400);
    expect((await func.post('/api/clients').send({ type: 'PF', name: 'C', email: 'invalido' })).status).toBe(400);
  });

  it('cadastra PF e PJ, normaliza documento e impede duplicidade', async () => {
    const pf = await func.post('/api/clients').send({
      type: 'PF', name: 'João da Silva', document: '529.982.247-25', phone: '(11) 3333-4444', whatsapp: '(11) 99999-8888',
      email: 'joao@exemplo.com', cep: '01001-000', street: 'Praça da Sé', number: '1', city: 'São Paulo', state: 'sp', notes: 'Cliente antigo',
    });
    expect(pf.status).toBe(201);
    expect(pf.body.document).toBe('52998224725');
    expect(pf.body.state).toBe('SP');
    expect(pf.body.created_at).toMatch(/^\d{4}-\d{2}-\d{2} /);
    const pj = await func.post('/api/clients').send({ type: 'PJ', name: 'Empresa LTDA', document: '11.222.333/0001-81' });
    expect(pj.status).toBe(201);
    expect((await func.post('/api/clients').send({ type: 'PF', name: 'Outro', document: '52998224725' })).status).toBe(409);
  });

  it('busca por nome, documento e cidade', async () => {
    expect((await func.get('/api/clients?q=joão')).body).toHaveLength(1);
    expect((await func.get('/api/clients?q=529.982')).body).toHaveLength(1);
    expect((await func.get('/api/clients?q=São Paulo')).body).toHaveLength(1);
  });

  it('edição gera histórico de alterações', async () => {
    const list = await admin.get('/api/clients?q=Empresa');
    const c = list.body[0];
    await admin.put(`/api/clients/${c.id}`).send({ ...c, phone: '1144445555', document: '11222333000181' });
    const d = await admin.get(`/api/clients/${c.id}`);
    const h = d.body.history.find((x) => x.action === 'CLIENTE_ALTERADO');
    expect(JSON.parse(h.after_json)).toEqual({ phone: '1144445555' });
    expect(d.body.sales).toEqual([]);
  });
});
