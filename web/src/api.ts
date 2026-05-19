export type Resumo = {
  totalMunicipes: number;
  comTelefone: number;
  semTelefone: number;
  percentualComTelefone: number;
  alcancaveis2Bases: number;
  alcancaveis3Bases: number;
  scoreMedioTelefone: number;
  scoreMedioEndereco: number;
  semBairro: number;
};

export type ClassificacaoTelefone =
  | 'MUITO_FORTE'
  | 'FORTE'
  | 'MEDIO'
  | 'BAIXO'
  | 'MUITO_BAIXO'
  | 'SEM_TELEFONE';

export type ChartItem = Record<string, string | number | null>;

export type CampanhaItem = {
  id_municipe: string;
  nome: string;
  cpf: string;
  idade: number | null;
  telefone: string | null;
  bairro: string | null;
  uf: string | null;
  score_telefone: number;
  classificacao_telefone: ClassificacaoTelefone;
  bases_telefone: string | null;
  score_endereco: number;
  bases_endereco: string | null;
};

export type CampanhaResponse = {
  total: number;
  page: number;
  pageSize: number;
  items: CampanhaItem[];
};

export type Filters = {
  bairro?: string;
  uf?: string;
  idadeMin?: string;
  idadeMax?: string;
  classificacaoTelefone?: string;
  scoreMin?: string;
  qtdBasesMin?: string;
  temBairro?: string;
};

export type MunicipeDetalhe = CampanhaItem & {
  cidade?: string | null;
  telefones: ChartItem[];
  enderecos: ChartItem[];
  registrosBrutos: ChartItem[];
};

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? '';

export async function apiGet<T>(
  path: string,
  params?: Record<string, string | number | undefined>,
): Promise<T> {
  const searchParams = new URLSearchParams();

  Object.entries(params ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      searchParams.set(key, String(value));
    }
  });

  const response = await fetch(
    `${API_BASE}${path}${searchParams.size ? `?${searchParams}` : ''}`,
  );

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message ?? 'Falha ao consultar API.');
  }

  return response.json() as Promise<T>;
}

export async function uploadImportFile(
  file: File,
  origem: string,
  tipoImportacao = 'COMPLETA',
  usuarioUpload = 'DASHBOARD',
) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('origem', origem);
  formData.append('tipo_importacao', tipoImportacao);
  formData.append('usuario_upload', usuarioUpload);

  const response = await fetch(`${API_BASE}/api/municipes/importacao`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message ?? 'Falha ao enviar arquivo.');
  }

  return response.json() as Promise<{
    origem: string;
    totalLido: number;
    totalImportado: number;
    totalIgnorado: number;
  }>;
}
