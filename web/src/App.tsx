import {
  BarChart3,
  Download,
  Eraser,
  Info,
  Home,
  Loader2,
  MapPinned,
  Percent,
  Phone,
  PhoneOff,
  RefreshCcw,
  Search,
  TableProperties,
  Upload,
  UserRoundSearch,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import {
  apiGet,
  CampanhaItem,
  CampanhaResponse,
  ChartItem,
  ClassificacaoTelefone,
  Filters,
  MunicipeDetalhe,
  Resumo,
  uploadImportFile,
} from './api';
import logoPrefeitura from '../assets/logo-pmi-positiva.png';

type Tab = 'geral' | 'campanhas' | 'detalhe' | 'enderecos';

const CLASS_COLORS: Record<ClassificacaoTelefone, string> = {
  MUITO_FORTE: '#166534',
  FORTE: '#22C55E',
  MEDIO: '#F59E0B',
  BAIXO: '#F97316',
  MUITO_BAIXO: '#EF4444',
  SEM_TELEFONE: '#9CA3AF',
};

const emptyResumo: Resumo = {
  totalMunicipes: 0,
  comTelefone: 0,
  semTelefone: 0,
  percentualComTelefone: 0,
  alcancaveis2Bases: 0,
  alcancaveis3Bases: 0,
  scoreMedioTelefone: 0,
  scoreMedioEndereco: 0,
  semBairro: 0,
};

export function App() {
  const [tab, setTab] = useState<Tab>('geral');
  const [detailCpf, setDetailCpf] = useState<string | null>(null);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={logoPrefeitura} alt="Prefeitura de Ibirité" />
          <div>
            <strong>Gestão de Pessoas</strong>
            <span>Qualidade da base</span>
          </div>
        </div>
        <nav className="nav">
          <NavButton active={tab === 'geral'} icon={<BarChart3 />} onClick={() => setTab('geral')}>
            Visão Geral
          </NavButton>
          <NavButton active={tab === 'campanhas'} icon={<TableProperties />} onClick={() => setTab('campanhas')}>
            Campanhas
          </NavButton>
          <NavButton active={tab === 'detalhe'} icon={<UserRoundSearch />} onClick={() => setTab('detalhe')}>
            Detalhe
          </NavButton>
          <NavButton active={tab === 'enderecos'} icon={<MapPinned />} onClick={() => setTab('enderecos')}>
            Endereços
          </NavButton>
        </nav>
      </aside>

      <main className="content">
        <header className="page-header">
          <div>
            <p>Dashboard operacional</p>
            <h1>{pageTitle(tab)}</h1>
          </div>
          <div className="header-pill">
            <Home size={16} />
            Ibirité
          </div>
        </header>

        {tab === 'geral' && <Overview />}
        {tab === 'campanhas' && (
          <Campaigns
            onOpenDetail={(cpf) => {
              setDetailCpf(cpf);
              setTab('detalhe');
            }}
          />
        )}
        {tab === 'detalhe' && <Detail initialCpf={detailCpf} />}
        {tab === 'enderecos' && <Addresses />}
      </main>
    </div>
  );
}

function Overview() {
  const [filters, setFilters] = useState<Filters>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resumo, setResumo] = useState<Resumo>(emptyResumo);
  const [classificacao, setClassificacao] = useState<ChartItem[]>([]);
  const [bases, setBases] = useState<ChartItem[]>([]);
  const [bairros, setBairros] = useState<ChartItem[]>([]);
  const [faixas, setFaixas] = useState<ChartItem[]>([]);
  const [campanha, setCampanha] = useState<CampanhaItem[]>([]);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiGet<Resumo>('/api/dashboard/resumo', filters),
      apiGet<ChartItem[]>('/api/dashboard/classificacao-telefone', filters),
      apiGet<ChartItem[]>('/api/dashboard/qtd-bases-telefone', filters),
      apiGet<ChartItem[]>('/api/dashboard/bairros', filters),
      apiGet<ChartItem[]>('/api/dashboard/faixa-etaria', filters),
      apiGet<{ items: CampanhaItem[] }>('/api/dashboard/campanha', {
        ...filters,
        page: 1,
        pageSize: 10,
        scoreMin: 33,
      }),
    ])
      .then(([resumoData, classificacaoData, basesData, bairrosData, faixasData, campanhaData]) => {
        setResumo(resumoData);
        setClassificacao(classificacaoData);
        setBases(basesData);
        setBairros(bairrosData.slice(0, 10));
        setFaixas(faixasData);
        setCampanha(campanhaData.items);
        setError('');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [filters]);

  if (loading) return <LoadingState />;
  if (error) return <EmptyState message={error} />;

  const phonePie = [
    { name: 'Com telefone', value: resumo.comTelefone, color: '#166534' },
    { name: 'Sem telefone', value: resumo.semTelefone, color: '#9CA3AF' },
  ];

  return (
    <section className="page-stack">
      <div className="overview-actions">
        <DashboardFilters
          filters={filters}
          onChange={setFilters}
          onClear={() => setFilters({})}
        />
        <UploadImportBox />
      </div>

      <div className="metric-grid">
        <Metric label="Total de Munícipes" value={formatNumber(resumo.totalMunicipes)} icon={<Users />} tone="blue" />
        <Metric label="Com Telefone" value={formatNumber(resumo.comTelefone)} icon={<Phone />} tone="green" />
        <Metric label="% Com Telefone" value={`${formatDecimal(resumo.percentualComTelefone)}%`} icon={<Percent />} tone="cyan" />
        <Metric label="Alcançáveis 2+ Bases" value={formatNumber(resumo.alcancaveis2Bases)} icon={<Users />} tone="purple" />
        <Metric label="Alcançáveis 3+ Bases" value={formatNumber(resumo.alcancaveis3Bases)} icon={<Users />} tone="blue" />
        <Metric label="Sem Telefone" value={formatNumber(resumo.semTelefone)} icon={<PhoneOff />} tone="red" />
      </div>

      <div className="overview-layout">
        <Panel title="Confiança dos Telefones Consolidados">
          <HorizontalClassificationChart data={classificacao} />
        </Panel>
        <Panel title="Com telefone x sem telefone">
          <ResponsiveContainer width="100%" height={310}>
            <PieChart>
              <Pie
                data={phonePie}
                dataKey="value"
                nameKey="name"
                innerRadius={62}
                outerRadius={92}
                paddingAngle={3}
                label={({ name, percent }) =>
                  `${name}: ${formatDecimal((percent ?? 0) * 100)}%`
                }
              >
                {phonePie.map((item) => (
                  <Cell key={item.name} fill={item.color} />
                ))}
              </Pie>
              <Tooltip formatter={(value) => formatNumber(Number(value))} />
              <text x="50%" y="48%" textAnchor="middle" className="donut-total">
                {formatNumber(resumo.totalMunicipes)}
              </text>
              <text x="50%" y="56%" textAnchor="middle" className="donut-caption">
                Total de Munícipes
              </text>
            </PieChart>
          </ResponsiveContainer>
        </Panel>
        <Panel title="Munícipes por Bairro (Top 10)" wide>
          <HorizontalRankingChart
            data={bairros}
            labelKey="bairro"
            valueKey="total"
            maxLabelLength={24}
          />
        </Panel>
        <Panel title="Quantidade de Bases Confirmando o Telefone">
          <BasesChart data={bases} />
        </Panel>
        <Panel title="Base para Campanha">
          <MiniCampaignTable rows={campanha} />
        </Panel>
        <Panel title="Distribuição por faixa etária">
          <SimpleBarChart data={faixas} xKey="faixa" yKey="total" />
        </Panel>
      </div>

      <footer className="dashboard-footer">
        <span>Atualização dos dados: {new Date().toLocaleString('pt-BR')}</span>
        <span>Fonte: Base Municipal Consolidada</span>
        <span>Filtros ativos: {countActiveFilters(filters) || 'Nenhum'}</span>
      </footer>
    </section>
  );
}

function DashboardFilters({
  filters,
  onChange,
  onClear,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onClear: () => void;
}) {
  function set<K extends keyof Filters>(key: K, value: Filters[K]) {
    onChange({ ...filters, [key]: value || undefined });
  }

  return (
    <Panel title="Filtros do dashboard">
      <div className="dashboard-filter-grid">
        <input
          className="filter-bairro"
          placeholder="Bairros separados por vírgula. Ex: CENTRO, PALMEIRAS"
          value={filters.bairro ?? ''}
          onChange={(event) => set('bairro', event.target.value)}
        />
        <input placeholder="UF" value={filters.uf ?? ''} onChange={(event) => set('uf', event.target.value.toUpperCase())} />
        <input type="number" placeholder="Idade mínima" value={filters.idadeMin ?? ''} onChange={(event) => set('idadeMin', event.target.value)} />
        <input type="number" placeholder="Idade máxima" value={filters.idadeMax ?? ''} onChange={(event) => set('idadeMax', event.target.value)} />
        <select value={filters.classificacaoTelefone ?? ''} onChange={(event) => set('classificacaoTelefone', event.target.value)}>
          <option value="">Classificação</option>
          <option value="MUITO_FORTE">Muito forte</option>
          <option value="FORTE">Forte</option>
          <option value="MEDIO">Médio</option>
          <option value="BAIXO">Baixo</option>
          <option value="MUITO_BAIXO">Muito baixo</option>
          <option value="SEM_TELEFONE">Sem telefone</option>
        </select>
        <input type="number" placeholder="Score mínimo" value={filters.scoreMin ?? ''} onChange={(event) => set('scoreMin', event.target.value)} />
        <input type="number" placeholder="Mín. bases" value={filters.qtdBasesMin ?? ''} onChange={(event) => set('qtdBasesMin', event.target.value)} />
        <select value={filters.temBairro ?? ''} onChange={(event) => set('temBairro', event.target.value)}>
          <option value="">Bairro</option>
          <option value="true">Com bairro</option>
          <option value="false">Sem bairro</option>
        </select>
      </div>
      <div className="action-row">
        <button onClick={onClear}>
          <RefreshCcw size={16} />
          Limpar
        </button>
      </div>
    </Panel>
  );
}

function UploadImportBox() {
  const [file, setFile] = useState<File | null>(null);
  const [origem, setOrigem] = useState('');
  const [tipoImportacao, setTipoImportacao] = useState('COMPLETA');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function handleUpload() {
    if (!file || !origem.trim()) {
      setMessage('Informe origem e arquivo.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const result = await uploadImportFile(file, origem, tipoImportacao);
      setMessage(
        `${result.totalImportado} importados de ${result.totalLido} registros lidos.`,
      );
      setFile(null);
      setOrigem('');
    } catch (err) {
      setMessage((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <Panel title="Upload de base">
      <div className="upload-box">
        <input placeholder="Origem" value={origem} onChange={(event) => setOrigem(event.target.value.toUpperCase())} />
        <select value={tipoImportacao} onChange={(event) => setTipoImportacao(event.target.value)}>
          <option value="COMPLETA">Completa</option>
          <option value="INCREMENTAL">Incremental</option>
        </select>
        <label className="file-input">
          <Upload size={16} />
          <span>{file?.name ?? 'Selecionar arquivo'}</span>
          <input
            type="file"
            accept=".csv,.xls,.xlsx"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </label>
        <button className="primary-button" disabled={loading} onClick={() => void handleUpload()}>
          {loading ? <Loader2 className="spin" size={16} /> : <Upload size={16} />}
          Enviar
        </button>
      </div>
      {message && <div className="upload-message">{message}</div>}
    </Panel>
  );
}

function Campaigns({ onOpenDetail }: { onOpenDetail: (cpf: string) => void }) {
  const [filters, setFilters] = useState<Filters>({});
  const [page, setPage] = useState(1);
  const [data, setData] = useState<CampanhaResponse>({ total: 0, page: 1, pageSize: 25, items: [] });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    apiGet<CampanhaResponse>('/api/dashboard/campanha', { ...filters, page, pageSize: 25 })
      .then((result) => {
        setData(result);
        setError('');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [filters, page]);

  const totalPages = Math.max(1, Math.ceil(data.total / data.pageSize));

  return (
    <section className="page-stack">
      <FilterPanel
        filters={filters}
        onChange={(next) => {
          setFilters(next);
          setPage(1);
        }}
        onClear={() => {
          setFilters({});
          setPage(1);
        }}
        onExport={() => exportCampaignCsv(data.items)}
      />

      <Panel title={`Lista para campanha (${formatNumber(data.total)})`}>
        {error && <EmptyState message={error} />}
        {loading && <LoadingState compact />}
        {!loading && !error && (
          <>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Nome</th>
                    <th>CPF</th>
                    <th>Idade</th>
                    <th>Telefone</th>
                    <th>Bairro</th>
                    <th>UF</th>
                    <th>Score tel.</th>
                    <th>Classificação</th>
                    <th>Score end.</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item) => (
                    <tr key={`${item.cpf}-${item.telefone}`}>
                      <td>{item.nome}</td>
                      <td>{formatCpf(item.cpf)}</td>
                      <td>{item.idade ?? '-'}</td>
                      <td>{formatPhone(item.telefone)}</td>
                      <td>{item.bairro ?? 'SEM BAIRRO'}</td>
                      <td>{item.uf ?? '-'}</td>
                      <td>{item.score_telefone}</td>
                      <td><ClassBadge value={item.classificacao_telefone} /></td>
                      <td>{item.score_endereco}</td>
                      <td>
                        <button className="icon-button" title="Ver detalhes" onClick={() => onOpenDetail(item.cpf)}>
                          <Search size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.items.length === 0 && <EmptyState message="Nenhum munícipe encontrado para os filtros atuais." />}
            <div className="pagination">
              <button disabled={page <= 1} onClick={() => setPage((current) => current - 1)}>Anterior</button>
              <span>Página {page} de {totalPages}</span>
              <button disabled={page >= totalPages} onClick={() => setPage((current) => current + 1)}>Próxima</button>
            </div>
          </>
        )}
      </Panel>
    </section>
  );
}

function Detail({ initialCpf }: { initialCpf: string | null }) {
  const [term, setTerm] = useState(initialCpf ?? '');
  const [detail, setDetail] = useState<MunicipeDetalhe | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialCpf) {
      void search(initialCpf);
    }
  }, [initialCpf]);

  async function search(value = term) {
    if (!value.trim()) return;
    setLoading(true);
    setError('');
    try {
      const result = await apiGet<MunicipeDetalhe>(`/api/dashboard/municipes/${value}`);
      setDetail(result);
    } catch (err) {
      setError((err as Error).message);
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="page-stack">
      <Panel title="Busca por CPF">
        <div className="search-row">
          <input value={term} onChange={(event) => setTerm(event.target.value)} placeholder="Digite o CPF" />
          <button className="primary-button" onClick={() => void search()}>
            <Search size={16} />
            Buscar
          </button>
        </div>
      </Panel>

      {loading && <LoadingState />}
      {error && <EmptyState message={error} />}
      {detail && (
        <div className="detail-grid">
          <Panel title="Dados principais">
            <DetailInfo label="Nome" value={detail.nome} />
            <DetailInfo label="CPF" value={formatCpf(detail.cpf)} />
            <DetailInfo label="Idade" value={detail.idade ?? '-'} />
            <DetailInfo label="Bairro" value={detail.bairro ?? 'SEM BAIRRO'} />
            <DetailInfo label="UF" value={detail.uf ?? '-'} />
          </Panel>
          <Panel title="Telefone principal">
            <DetailInfo label="Telefone" value={formatPhone(detail.telefone)} />
            <DetailInfo label="Score" value={detail.score_telefone} />
            <DetailInfo label="Classificação" value={<ClassBadge value={detail.classificacao_telefone} />} />
            <DetailInfo label="Bases" value={detail.bases_telefone ?? '-'} />
          </Panel>
          <Panel title="Endereço principal">
            <DetailInfo label="Cidade" value={detail.cidade ?? '-'} />
            <DetailInfo label="Bairro" value={detail.bairro ?? 'SEM BAIRRO'} />
            <DetailInfo label="Score" value={detail.score_endereco} />
            <DetailInfo label="Bases" value={detail.bases_endereco ?? '-'} />
          </Panel>
          <DataList title="Telefones alternativos" rows={detail.telefones} />
          <DataList title="Endereços" rows={detail.enderecos} />
          <DataList title="Registros brutos/origens" rows={detail.registrosBrutos} />
        </div>
      )}
    </section>
  );
}

function Addresses() {
  const [rows, setRows] = useState<ChartItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    apiGet<ChartItem[]>('/api/dashboard/enderecos')
      .then((data) => {
        setRows(data);
        setError('');
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  const topValidPhone = [...rows].sort((a, b) => Number(b.comTelefone ?? 0) - Number(a.comTelefone ?? 0)).slice(0, 10);
  const topWithoutPhone = [...rows].sort((a, b) => Number(b.semTelefone ?? 0) - Number(a.semTelefone ?? 0)).slice(0, 10);
  const scoreData = groupScore(rows, 'score_endereco');
  const basesData = groupRounded(rows, 'qtd_bases_endereco');

  if (loading) return <LoadingState />;
  if (error) return <EmptyState message={error} />;

  return (
    <section className="page-stack">
      <div className="chart-grid">
        <Panel title="Total por bairro">
          <SimpleBarChart data={rows.slice(0, 10)} xKey="bairro" yKey="total" />
        </Panel>
        <Panel title="Bairros com mais telefone válido">
          <SimpleBarChart data={topValidPhone} xKey="bairro" yKey="comTelefone" />
        </Panel>
        <Panel title="Bairros com mais cadastros sem telefone">
          <SimpleBarChart data={topWithoutPhone} xKey="bairro" yKey="semTelefone" />
        </Panel>
        <Panel title="Endereços por score">
          <SimpleBarChart data={scoreData} xKey="faixa" yKey="total" />
        </Panel>
        <Panel title="Endereços por bases" wide>
          <SimpleBarChart data={basesData} xKey="qtd" yKey="total" />
        </Panel>
      </div>
      <Panel title="Bairros e endereços">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Bairro</th>
                <th>Cidade</th>
                <th>UF</th>
                <th>Total</th>
                <th>Com telefone</th>
                <th>Sem telefone</th>
                <th>Score endereço</th>
                <th>Bases endereço</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.bairro}-${row.cidade}-${row.uf}`}>
                  <td>{row.bairro}</td>
                  <td>{row.cidade ?? '-'}</td>
                  <td>{row.uf ?? '-'}</td>
                  <td>{formatNumber(Number(row.total ?? 0))}</td>
                  <td>{formatNumber(Number(row.comTelefone ?? 0))}</td>
                  <td>{formatNumber(Number(row.semTelefone ?? 0))}</td>
                  <td>{formatDecimal(Number(row.score_endereco ?? 0))}</td>
                  <td>{String(row.bases_endereco ?? '-')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </section>
  );
}

function FilterPanel({
  filters,
  onChange,
  onClear,
  onExport,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
  onClear: () => void;
  onExport: () => void;
}) {
  function set<K extends keyof Filters>(key: K, value: Filters[K]) {
    onChange({ ...filters, [key]: value || undefined });
  }

  return (
    <Panel title="Filtros da campanha">
      <div className="filter-grid">
        <input placeholder="Bairros separados por vírgula" value={filters.bairro ?? ''} onChange={(event) => set('bairro', event.target.value)} />
        <input placeholder="UF" value={filters.uf ?? ''} onChange={(event) => set('uf', event.target.value.toUpperCase())} />
        <input type="number" placeholder="Idade mínima" value={filters.idadeMin ?? ''} onChange={(event) => set('idadeMin', event.target.value)} />
        <input type="number" placeholder="Idade máxima" value={filters.idadeMax ?? ''} onChange={(event) => set('idadeMax', event.target.value)} />
        <select value={filters.classificacaoTelefone ?? ''} onChange={(event) => set('classificacaoTelefone', event.target.value)}>
          <option value="">Classificação</option>
          <option value="MUITO_FORTE">Muito forte</option>
          <option value="FORTE">Forte</option>
          <option value="MEDIO">Médio</option>
          <option value="BAIXO">Baixo</option>
          <option value="MUITO_BAIXO">Muito baixo</option>
          <option value="SEM_TELEFONE">Sem telefone</option>
        </select>
        <input type="number" placeholder="Score mínimo" value={filters.scoreMin ?? ''} onChange={(event) => set('scoreMin', event.target.value)} />
        <input type="number" placeholder="Mín. bases telefone" value={filters.qtdBasesMin ?? ''} onChange={(event) => set('qtdBasesMin', event.target.value)} />
        <select value={filters.temBairro ?? ''} onChange={(event) => set('temBairro', event.target.value)}>
          <option value="">Com/sem bairro</option>
          <option value="true">Com bairro</option>
          <option value="false">Sem bairro</option>
        </select>
      </div>
      <div className="action-row">
        <button onClick={onExport}>
          <Download size={16} />
          Exportar CSV
        </button>
        <button onClick={onClear}>
          <Eraser size={16} />
          Limpar filtros
        </button>
      </div>
    </Panel>
  );
}

function NavButton({ active, icon, children, onClick }: { active: boolean; icon: React.ReactNode; children: React.ReactNode; onClick: () => void }) {
  return (
    <button className={active ? 'nav-button active' : 'nav-button'} onClick={onClick}>
      {icon}
      {children}
    </button>
  );
}

function Panel({ title, wide, children }: { title: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <section className={wide ? 'panel wide' : 'panel'}>
      <h2>
        {title}
        <Info size={15} />
      </h2>
      {children}
    </section>
  );
}

function MiniCampaignTable({ rows }: { rows: CampanhaItem[] }) {
  if (!rows.length) {
    return <EmptyState message="Nenhum registro disponível para campanha." />;
  }

  return (
    <div className="mini-table-wrap">
      <table className="mini-table">
        <thead>
          <tr>
            <th>Nome</th>
            <th>CPF</th>
            <th>Telefone</th>
            <th>Bairro</th>
            <th>Score</th>
            <th>Bases</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={`${row.cpf}-${row.telefone}`}>
              <td>{row.nome}</td>
              <td>{row.cpf}</td>
              <td>{row.telefone}</td>
              <td>{row.bairro ?? 'SEM BAIRRO'}</td>
              <td>
                <span className={scoreClass(row.score_telefone)}>
                  {row.score_telefone}
                </span>
              </td>
              <td>{row.bases_telefone ?? '-'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Metric({
  label,
  value,
  icon,
  tone,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  tone: 'blue' | 'green' | 'cyan' | 'purple' | 'red';
}) {
  return (
    <div className={`metric ${tone ?? ''}`}>
      <div className="metric-icon">{icon}</div>
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
    </div>
  );
}

function SimpleBarChart({ data, xKey, yKey }: { data: ChartItem[]; xKey: string; yKey: string }) {
  if (!data.length) return <EmptyState message="Sem dados para exibir." />;

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} margin={{ left: 8, right: 18, top: 16, bottom: 76 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey={xKey} tick={{ fontSize: 11 }} interval={0} angle={-22} textAnchor="end" height={92} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(value) => formatNumber(Number(value))} />
        <Bar dataKey={yKey} fill="#00009B" radius={[4, 4, 0, 0]}>
          <LabelList
            dataKey={yKey}
            position="top"
            formatter={(value: unknown) => formatCompactNumber(Number(value))}
            className="chart-label"
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function BasesChart({ data }: { data: ChartItem[] }) {
  if (!data.length) return <EmptyState message="Sem dados para exibir." />;

  const chartData = data.map((item) => ({
    ...item,
    qtd_bases_telefone:
      Number(item.qtd_bases_telefone ?? 0) >= 6
        ? '6+'
        : String(item.qtd_bases_telefone ?? 0),
  }));

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={chartData} margin={{ left: 4, right: 18, top: 18, bottom: 30 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="qtd_bases_telefone" tick={{ fontSize: 12 }} />
        <YAxis tick={{ fontSize: 11 }} />
        <Tooltip formatter={(value) => formatNumber(Number(value))} />
        <Bar dataKey="total" fill="#2563EB" radius={[4, 4, 0, 0]}>
          <LabelList
            dataKey="total"
            position="top"
            formatter={(value: unknown) => formatCompactNumber(Number(value))}
            className="chart-label"
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function HorizontalRankingChart({
  data,
  labelKey,
  valueKey,
  maxLabelLength = 36,
}: {
  data: ChartItem[];
  labelKey: string;
  valueKey: string;
  maxLabelLength?: number;
}) {
  if (!data.length) return <EmptyState message="Sem dados para exibir." />;

  const chartData = data.map((item) => ({
    ...item,
    shortLabel: cleanNeighborhoodLabel(String(item[labelKey] ?? 'SEM BAIRRO'), maxLabelLength),
    fullLabel: String(item[labelKey] ?? 'SEM BAIRRO'),
  }));

  return (
    <ResponsiveContainer width="100%" height={360}>
      <BarChart data={chartData} layout="vertical" margin={{ left: 112, right: 42, top: 10, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11 }} />
        <YAxis dataKey="shortLabel" type="category" width={108} tick={{ fontSize: 12 }} />
        <Tooltip
          formatter={(value) => formatNumber(Number(value))}
          labelFormatter={(_, payload) => String(payload?.[0]?.payload?.fullLabel ?? '')}
        />
        <Bar dataKey={valueKey} fill="#2563EB" radius={[0, 4, 4, 0]}>
          <LabelList
            dataKey={valueKey}
            position="right"
            formatter={(value: unknown) => formatCompactNumber(Number(value))}
            className="chart-label"
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function HorizontalClassificationChart({ data }: { data: ChartItem[] }) {
  if (!data.length) return <EmptyState message="Sem dados para exibir." />;

  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={data} layout="vertical" margin={{ left: 24, right: 12, top: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" horizontal={false} />
        <XAxis type="number" tick={{ fontSize: 11 }} />
        <YAxis dataKey="classificacao" type="category" width={112} tick={{ fontSize: 11 }} />
        <Tooltip formatter={(value) => formatNumber(Number(value))} />
        <Bar dataKey="total" radius={[0, 4, 4, 0]}>
          <LabelList
            dataKey="total"
            position="right"
            formatter={(value: unknown) => formatCompactNumber(Number(value))}
            className="chart-label"
          />
          {data.map((entry) => (
            <Cell key={String(entry.classificacao)} fill={CLASS_COLORS[entry.classificacao as ClassificacaoTelefone] ?? '#2563EB'} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

function ClassBadge({ value }: { value: ClassificacaoTelefone }) {
  return (
    <span className="class-badge" style={{ backgroundColor: CLASS_COLORS[value] }}>
      {value.replaceAll('_', ' ')}
    </span>
  );
}

function DataList({ title, rows }: { title: string; rows: ChartItem[] }) {
  return (
    <Panel title={title} wide>
      {rows.length === 0 ? (
        <EmptyState message="Nenhum registro encontrado." />
      ) : (
        <div className="raw-list">
          {rows.slice(0, 10).map((row, index) => (
            <pre key={index}>{JSON.stringify(row, null, 2)}</pre>
          ))}
        </div>
      )}
    </Panel>
  );
}

function DetailInfo({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function LoadingState({ compact }: { compact?: boolean }) {
  return (
    <div className={compact ? 'loading compact' : 'loading'}>
      <Loader2 className="spin" size={18} />
      Carregando dados
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return (
    <div className="empty-state">
      <X size={16} />
      {message}
    </div>
  );
}

function pageTitle(tab: Tab) {
  return {
    geral: 'Visão Geral',
    campanhas: 'Campanhas',
    detalhe: 'Detalhe do Munícipe',
    enderecos: 'Endereços',
  }[tab];
}

function countActiveFilters(filters: Filters) {
  return Object.values(filters).filter(Boolean).length;
}

function formatNumber(value: number) {
  return new Intl.NumberFormat('pt-BR').format(value);
}

function formatCompactNumber(value: number) {
  return new Intl.NumberFormat('pt-BR', {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

function truncateLabel(value: string, maxLength: number) {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

function cleanNeighborhoodLabel(value: string, maxLength: number) {
  const cleaned = value
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+DE\s+BARROS\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  return truncateLabel(cleaned || value, maxLength);
}

function formatDecimal(value: number) {
  return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(value);
}

function formatCpf(value?: string | null) {
  const cpf = value?.replace(/\D/g, '') ?? '';
  if (cpf.length !== 11) return value ?? '-';
  return cpf.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
}

function formatPhone(value?: string | null) {
  const phone = value?.replace(/\D/g, '') ?? '';
  if (phone.length === 11) return phone.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (phone.length === 10) return phone.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return value ?? '-';
}

function scoreClass(score: number) {
  if (score >= 83) return 'score-pill score-high';
  if (score >= 67) return 'score-pill score-medium';
  return 'score-pill score-low';
}

function exportCampaignCsv(items: CampanhaItem[]) {
  const columns = [
    'nome',
    'cpf',
    'idade',
    'telefone',
    'bairro',
    'uf',
    'score_telefone',
    'classificacao_telefone',
    'bases_telefone',
    'score_endereco',
    'bases_endereco',
  ];
  const csv = [
    columns.join(';'),
    ...items.map((item) =>
      columns
        .map((column) => `"${String(item[column as keyof CampanhaItem] ?? '').replaceAll('"', '""')}"`)
        .join(';'),
    ),
  ].join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'campanha-municipes.csv';
  anchor.click();
  URL.revokeObjectURL(url);
}

function groupScore(rows: ChartItem[], key: string): ChartItem[] {
  const buckets = [
    { faixa: '0-32', min: 0, max: 32, total: 0 },
    { faixa: '33-49', min: 33, max: 49, total: 0 },
    { faixa: '50-66', min: 50, max: 66, total: 0 },
    { faixa: '67-82', min: 67, max: 82, total: 0 },
    { faixa: '83+', min: 83, max: 999, total: 0 },
  ];

  rows.forEach((row) => {
    const value = Number(row[key] ?? 0);
    const total = Number(row.total ?? 0);
    const bucket = buckets.find((item) => value >= item.min && value <= item.max);
    if (bucket) bucket.total += total;
  });

  return buckets;
}

function groupRounded(rows: ChartItem[], key: string): ChartItem[] {
  const map = new Map<string, number>();

  rows.forEach((row) => {
    const qtd = String(Math.round(Number(row[key] ?? 0)));
    map.set(qtd, (map.get(qtd) ?? 0) + Number(row.total ?? 0));
  });

  return Array.from(map.entries())
    .map(([qtd, total]) => ({ qtd, total }))
    .sort((a, b) => Number(a.qtd) - Number(b.qtd));
}
