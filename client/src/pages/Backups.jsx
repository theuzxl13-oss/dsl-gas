import { useState } from 'react';
import { api, download } from '../lib/api.js';
import { useFetch } from '../lib/hooks.js';
import { num } from '../lib/format.js';
import { Button, PageHeader, Table, ErrorAlert, useToast, Card } from '../components/ui.jsx';

export default function Backups() {
  const toast = useToast();
  const { data, loading, error, reload } = useFetch('/backups');
  const [busy, setBusy] = useState(false);
  const create = async () => {
    setBusy(true);
    try { const b = await api.post('/backups'); toast.success(`Backup ${b.name} criado`); reload(); } catch (e) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHeader title="Backup" subtitle="Cópias de segurança do banco de dados">
        <Button variant="primary" icon="database" loading={busy} onClick={create}>Gerar backup agora</Button>
      </PageHeader>
      <Card className="mb-2">
        <p style={{ margin: 0 }}>
          O sistema gera backups automáticos na inicialização e periodicamente (padrão: a cada 24 horas), mantendo os mais recentes.
          Os backups são cópias consistentes do banco SQLite feitas com a API de backup online. Recomenda-se baixar
          e guardar cópias em local externo (nuvem ou mídia removível). A restauração está descrita na documentação (README).
        </p>
      </Card>
      <ErrorAlert error={error} />
      <Table loading={loading} rows={data?.map((b) => ({ ...b, id: b.name }))} empty="Nenhum backup gerado" columns={[
        { key: 'name', label: 'Arquivo' },
        { key: 'created_at', label: 'Data/hora', render: (b) => new Date(b.created_at).toLocaleString('pt-BR') },
        { key: 'size', label: 'Tamanho', num: true, render: (b) => `${num(Math.ceil(b.size / 1024))} KB` },
        { key: 'act', label: '', render: (b) => <Button size="sm" icon="download" onClick={() => download(`/backups/${encodeURIComponent(b.name)}`).catch((e) => toast.error(e.message))}>Baixar</Button> },
      ]} />
    </>
  );
}
