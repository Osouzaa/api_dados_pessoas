import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

type QueryParams = Record<string, string | undefined>;
type DashboardRow = Record<string, unknown>;

interface SqlFilter {
  where: string;
  params: unknown[];
}

interface BaseColumns {
  id: string;
  nome: string;
  cpf: string;
  idade: string;
  telefone: string;
  bairro: string;
  cidade: string;
  uf: string;
  scoreTelefone: string;
  qtdBasesTelefone: string;
  basesTelefone: string;
  scoreEndereco: string;
  qtdBasesEndereco: string;
  basesEndereco: string;
}

const BASE_VIEW = 'vw_municipes_base_consolidada';
const BASE_TABLE = `dbo.${BASE_VIEW}`;

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);
  private readonly columnCache = new Map<string, Set<string>>();

  constructor(private readonly dataSource: DataSource) {}

  async getResumo(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);
    const [row] = await this.queryRows<DashboardRow>(
      `
      SELECT
        COUNT(1) AS totalMunicipes,
        SUM(CASE WHEN ${columns.telefone} IS NOT NULL AND LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) <> '' THEN 1 ELSE 0 END) AS comTelefone,
        SUM(CASE WHEN ${columns.telefone} IS NULL OR LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) = '' THEN 1 ELSE 0 END) AS semTelefone,
        CAST(
          CASE WHEN COUNT(1) = 0 THEN 0
               ELSE 100.0 * SUM(CASE WHEN ${columns.telefone} IS NOT NULL AND LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) <> '' THEN 1 ELSE 0 END) / COUNT(1)
          END AS decimal(10,2)
        ) AS percentualComTelefone,
        SUM(CASE WHEN ISNULL(${columns.qtdBasesTelefone}, 0) >= 2 THEN 1 ELSE 0 END) AS alcancaveis2Bases,
        SUM(CASE WHEN ISNULL(${columns.qtdBasesTelefone}, 0) >= 3 THEN 1 ELSE 0 END) AS alcancaveis3Bases,
        CAST(AVG(CAST(ISNULL(${columns.scoreTelefone}, 0) AS decimal(10,2))) AS decimal(10,2)) AS scoreMedioTelefone,
        CAST(AVG(CAST(ISNULL(${columns.scoreEndereco}, 0) AS decimal(10,2))) AS decimal(10,2)) AS scoreMedioEndereco,
        SUM(CASE WHEN ${columns.bairro} IS NULL OR LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))) = '' THEN 1 ELSE 0 END) AS semBairro
      FROM ${BASE_TABLE}
      ${filter.where}
      `,
      filter.params,
    );

    return this.normalizeNumbers(row ?? {});
  }

  async getClassificacaoTelefone(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);

    return this.queryRows<DashboardRow>(
      `
      SELECT classificacao AS classificacao, COUNT(1) AS total
      FROM (
        SELECT ${this.classificationSql(columns.scoreTelefone)} AS classificacao
        FROM ${BASE_TABLE}
        ${filter.where}
      ) dados
      GROUP BY classificacao
      ORDER BY
        CASE classificacao
          WHEN 'MUITO_FORTE' THEN 1
          WHEN 'FORTE' THEN 2
          WHEN 'MEDIO' THEN 3
          WHEN 'BAIXO' THEN 4
          WHEN 'MUITO_BAIXO' THEN 5
          ELSE 6
        END
      `,
      filter.params,
    );
  }

  async getQtdBasesTelefone(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);

    return this.queryRows<DashboardRow>(
      `
      SELECT ISNULL(${columns.qtdBasesTelefone}, 0) AS qtd_bases_telefone, COUNT(1) AS total
      FROM ${BASE_TABLE}
      ${filter.where}
      GROUP BY ISNULL(${columns.qtdBasesTelefone}, 0)
      ORDER BY ISNULL(${columns.qtdBasesTelefone}, 0)
      `,
      filter.params,
    );
  }

  async getBairros(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);

    return this.queryRows<DashboardRow>(
      `
      SELECT TOP 200
        ISNULL(NULLIF(LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))), ''), 'SEM BAIRRO') AS bairro,
        ${columns.uf} AS uf,
        COUNT(1) AS total,
        SUM(CASE WHEN ${columns.telefone} IS NOT NULL AND LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) <> '' THEN 1 ELSE 0 END) AS comTelefone,
        SUM(CASE WHEN ${columns.telefone} IS NULL OR LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) = '' THEN 1 ELSE 0 END) AS semTelefone,
        CAST(AVG(CAST(ISNULL(${columns.scoreTelefone}, 0) AS decimal(10,2))) AS decimal(10,2)) AS scoreMedioTelefone
      FROM ${BASE_TABLE}
      ${filter.where}
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))), ''), 'SEM BAIRRO'), ${columns.uf}
      ORDER BY COUNT(1) DESC
      `,
      filter.params,
    );
  }

  async getFaixaEtaria(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);

    return this.queryRows<DashboardRow>(
      `
      SELECT faixa, COUNT(1) AS total
      FROM (
        SELECT
          CASE
            WHEN ${columns.idade} BETWEEN 0 AND 17 THEN '0-17'
            WHEN ${columns.idade} BETWEEN 18 AND 29 THEN '18-29'
            WHEN ${columns.idade} BETWEEN 30 AND 44 THEN '30-44'
            WHEN ${columns.idade} BETWEEN 45 AND 59 THEN '45-59'
            WHEN ${columns.idade} >= 60 THEN '60+'
            ELSE 'SEM IDADE'
          END AS faixa
        FROM ${BASE_TABLE}
        ${filter.where}
      ) dados
      GROUP BY faixa
      ORDER BY
        CASE faixa
          WHEN '0-17' THEN 1
          WHEN '18-29' THEN 2
          WHEN '30-44' THEN 3
          WHEN '45-59' THEN 4
          WHEN '60+' THEN 5
          ELSE 6
        END
      `,
      filter.params,
    );
  }

  async getCampanha(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const page = this.toPositiveInt(query.page, 1);
    const pageSize = Math.min(this.toPositiveInt(query.pageSize, 25), 200);
    const offset = (page - 1) * pageSize;
    const filter = this.buildFilter(query, columns);

    const [countRow] = await this.queryRows<{ total: number }>(
      `
      SELECT COUNT(1) AS total
      FROM ${BASE_TABLE}
      ${filter.where}
      `,
      filter.params,
    );

    const items = await this.queryRows<DashboardRow>(
      `
      SELECT
        ${columns.id} AS id_municipe,
        ${columns.nome} AS nome,
        ${columns.cpf} AS cpf,
        ${columns.idade} AS idade,
        ${columns.telefone} AS telefone,
        ${columns.bairro} AS bairro,
        ${columns.uf} AS uf,
        ISNULL(${columns.scoreTelefone}, 0) AS score_telefone,
        ${this.classificationSql(columns.scoreTelefone)} AS classificacao_telefone,
        ${columns.basesTelefone} AS bases_telefone,
        ISNULL(${columns.scoreEndereco}, 0) AS score_endereco,
        ${columns.basesEndereco} AS bases_endereco
      FROM ${BASE_TABLE}
      ${filter.where}
      ORDER BY ISNULL(${columns.scoreTelefone}, 0) DESC, ${columns.nome} ASC
      OFFSET @${filter.params.length} ROWS
      FETCH NEXT @${filter.params.length + 1} ROWS ONLY
      `,
      [...filter.params, offset, pageSize],
    );

    return {
      total: Number(countRow?.total ?? 0),
      page,
      pageSize,
      items,
    };
  }

  async getEnderecos(query: QueryParams) {
    const columns = await this.getBaseColumns();
    const filter = this.buildFilter(query, columns);

    return this.queryRows<DashboardRow>(
      `
      SELECT TOP 500
        ISNULL(NULLIF(LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))), ''), 'SEM BAIRRO') AS bairro,
        ${columns.cidade} AS cidade,
        ${columns.uf} AS uf,
        COUNT(1) AS total,
        SUM(CASE WHEN ${columns.telefone} IS NOT NULL AND LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) <> '' THEN 1 ELSE 0 END) AS comTelefone,
        SUM(CASE WHEN ${columns.telefone} IS NULL OR LTRIM(RTRIM(CAST(${columns.telefone} AS varchar(50)))) = '' THEN 1 ELSE 0 END) AS semTelefone,
        CAST(AVG(CAST(ISNULL(${columns.scoreEndereco}, 0) AS decimal(10,2))) AS decimal(10,2)) AS score_endereco,
        CAST(AVG(CAST(ISNULL(${columns.qtdBasesEndereco}, 0) AS decimal(10,2))) AS decimal(10,2)) AS qtd_bases_endereco,
        MAX(CAST(${columns.basesEndereco} AS varchar(max))) AS bases_endereco
      FROM ${BASE_TABLE}
      ${filter.where}
      GROUP BY ISNULL(NULLIF(LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))), ''), 'SEM BAIRRO'), ${columns.cidade}, ${columns.uf}
      ORDER BY COUNT(1) DESC
      `,
      filter.params,
    );
  }

  async getMunicipe(cpf: string) {
    const columns = await this.getBaseColumns();
    const normalizedCpf = cpf.replace(/\D/g, '');
    const [municipe] = await this.queryRows<DashboardRow>(
      `
      SELECT TOP 1
        ${columns.id} AS id_municipe,
        ${columns.nome} AS nome,
        ${columns.cpf} AS cpf,
        ${columns.idade} AS idade,
        ${columns.telefone} AS telefone,
        ${columns.bairro} AS bairro,
        ${columns.cidade} AS cidade,
        ${columns.uf} AS uf,
        ${columns.scoreTelefone} AS score_telefone,
        ${this.classificationSql(columns.scoreTelefone)} AS classificacao_telefone,
        ${columns.basesTelefone} AS bases_telefone,
        ${columns.scoreEndereco} AS score_endereco,
        ${columns.basesEndereco} AS bases_endereco
      FROM ${BASE_TABLE}
      WHERE ${columns.cpf} = @0
      `,
      [normalizedCpf],
    );

    if (!municipe) {
      throw new NotFoundException('Municipe nao encontrado.');
    }

    const [telefones, enderecos, registrosBrutos] = await Promise.all([
      this.getTelefones(normalizedCpf),
      this.getEnderecosMunicipe(normalizedCpf),
      this.getRegistrosBrutos(normalizedCpf),
    ]);

    return {
      ...municipe,
      telefones,
      enderecos,
      registrosBrutos,
    };
  }

  async getTelefones(cpf: string) {
    const table = 'vw_municipes_telefones_todos';
    const columns = await this.getColumns(table);
    const cpfColumn = this.resolveColumn(columns, ['cpf'], 'NULL');
    const scoreColumn = this.resolveColumn(
      columns,
      ['score_telefone', 'score', 'score_confianca'],
      '0',
    );

    if (cpfColumn === 'NULL') {
      return [];
    }

    return this.queryRows<DashboardRow>(
      `
      SELECT *
      FROM dbo.${table}
      WHERE ${cpfColumn} = @0
      ORDER BY ISNULL(${scoreColumn}, 0) DESC
      `,
      [cpf.replace(/\D/g, '')],
    );
  }

  async getEnderecosMunicipe(cpf: string) {
    const table = 'vw_municipes_endereco_principal_score';
    const columns = await this.getColumns(table);
    const cpfColumn = this.resolveColumn(columns, ['cpf'], 'NULL');
    const scoreColumn = this.resolveColumn(
      columns,
      ['score_endereco', 'score', 'score_confianca'],
      '0',
    );

    if (cpfColumn === 'NULL') {
      return [];
    }

    return this.queryRows<DashboardRow>(
      `
      SELECT *
      FROM dbo.${table}
      WHERE ${cpfColumn} = @0
      ORDER BY ISNULL(${scoreColumn}, 0) DESC
      `,
      [cpf.replace(/\D/g, '')],
    );
  }

  private getRegistrosBrutos(cpf: string) {
    return this.queryRows<DashboardRow>(
      `
      SELECT TOP 100
        origem,
        nome_arquivo,
        nome,
        cpf,
        telefone,
        cidade,
        estado,
        logradouro,
        numero,
        bairro,
        cep,
        data_criacao
      FROM dbo.municipes_importacao
      WHERE cpf = @0
      ORDER BY data_criacao DESC
      `,
      [cpf],
    );
  }

  private buildFilter(query: QueryParams, columns: BaseColumns): SqlFilter {
    const conditions: string[] = [];
    const params: unknown[] = [];

    this.addMultiTextSearchFilter(
      conditions,
      params,
      columns.bairro,
      query.bairro,
    );
    this.addTextFilter(conditions, params, columns.uf, query.uf);

    if (query.idadeMin && columns.idade !== 'NULL') {
      conditions.push(`${columns.idade} >= @${params.length}`);
      params.push(Number(query.idadeMin));
    }

    if (query.idadeMax && columns.idade !== 'NULL') {
      conditions.push(`${columns.idade} <= @${params.length}`);
      params.push(Number(query.idadeMax));
    }

    if (query.classificacaoTelefone) {
      conditions.push(
        `${this.classificationSql(columns.scoreTelefone)} = @${params.length}`,
      );
      params.push(query.classificacaoTelefone);
    }

    if (query.scoreMin) {
      conditions.push(
        `ISNULL(${columns.scoreTelefone}, 0) >= @${params.length}`,
      );
      params.push(Number(query.scoreMin));
    }

    if (query.qtdBasesMin) {
      conditions.push(
        `ISNULL(${columns.qtdBasesTelefone}, 0) >= @${params.length}`,
      );
      params.push(Number(query.qtdBasesMin));
    }

    if (query.temBairro === 'true') {
      conditions.push(
        `${columns.bairro} IS NOT NULL AND LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))) <> ''`,
      );
    }

    if (query.temBairro === 'false') {
      conditions.push(
        `${columns.bairro} IS NULL OR LTRIM(RTRIM(CAST(${columns.bairro} AS varchar(255)))) = ''`,
      );
    }

    return {
      where: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
      params,
    };
  }

  private addTextFilter(
    conditions: string[],
    params: unknown[],
    column: string,
    value?: string,
  ): void {
    if (!value || column === 'NULL') {
      return;
    }

    conditions.push(`${column} = @${params.length}`);
    params.push(value);
  }

  private addMultiTextSearchFilter(
    conditions: string[],
    params: unknown[],
    column: string,
    value?: string,
  ): void {
    if (!value || column === 'NULL') {
      return;
    }

    const values = value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    if (values.length === 0) {
      return;
    }

    const placeholders = values.map((item) => {
      const placeholder = `@${params.length}`;
      params.push(`%${item}%`);
      return placeholder;
    });

    conditions.push(
      `(${placeholders
        .map((placeholder) => `${column} LIKE ${placeholder}`)
        .join(' OR ')})`,
    );
  }

  private classificationSql(scoreColumn: string): string {
    return `
      CASE
        WHEN ISNULL(${scoreColumn}, 0) >= 83 THEN 'MUITO_FORTE'
        WHEN ISNULL(${scoreColumn}, 0) >= 67 THEN 'FORTE'
        WHEN ISNULL(${scoreColumn}, 0) >= 50 THEN 'MEDIO'
        WHEN ISNULL(${scoreColumn}, 0) >= 33 THEN 'BAIXO'
        WHEN ISNULL(${scoreColumn}, 0) > 0 THEN 'MUITO_BAIXO'
        ELSE 'SEM_TELEFONE'
      END
    `;
  }

  private async getBaseColumns(): Promise<BaseColumns> {
    const columns = await this.getColumns(BASE_VIEW);
    const dataNascimento = this.resolveColumn(
      columns,
      ['data_nascimento', 'dt_nascimento', 'nascimento'],
      'NULL',
    );

    return {
      id: this.resolveColumn(
        columns,
        ['id_municipe', 'id', 'id_pessoa', 'cpf'],
        'NEWID()',
      ),
      nome: this.resolveColumn(
        columns,
        ['nome', 'nome_completo', 'nom_pessoa'],
        'NULL',
      ),
      cpf: this.resolveColumn(
        columns,
        ['cpf', 'num_cpf_pessoa', 'nu_cpf_cidadao'],
        'NULL',
      ),
      idade: this.resolveAgeColumn(columns, dataNascimento),
      telefone: this.resolveColumn(
        columns,
        ['telefone', 'telefone_principal', 'celular', 'fone'],
        'NULL',
      ),
      bairro: this.resolveColumn(columns, ['bairro', 'no_bairro'], 'NULL'),
      cidade: this.resolveColumn(
        columns,
        ['cidade', 'municipio', 'no_municipio', 'cidade_endereco'],
        'NULL',
      ),
      uf: this.resolveColumn(columns, ['uf', 'estado', 'sg_uf'], 'NULL'),
      scoreTelefone: this.resolveColumn(
        columns,
        ['score_telefone', 'score_tel', 'score_confianca_telefone'],
        '0',
      ),
      qtdBasesTelefone: this.resolveColumn(
        columns,
        [
          'qtd_bases_telefone',
          'quantidade_bases_telefone',
          'qtd_origens_telefone',
        ],
        '0',
      ),
      basesTelefone: this.resolveColumn(
        columns,
        ['bases_telefone', 'origens_telefone', 'fontes_telefone'],
        'NULL',
      ),
      scoreEndereco: this.resolveColumn(
        columns,
        ['score_endereco', 'score_end', 'score_confianca_endereco'],
        '0',
      ),
      qtdBasesEndereco: this.resolveColumn(
        columns,
        [
          'qtd_bases_endereco',
          'quantidade_bases_endereco',
          'qtd_origens_endereco',
        ],
        '0',
      ),
      basesEndereco: this.resolveColumn(
        columns,
        ['bases_endereco', 'origens_endereco', 'fontes_endereco'],
        'NULL',
      ),
    };
  }

  private resolveAgeColumn(
    columns: Set<string>,
    dataNascimento: string,
  ): string {
    const idade = this.resolveColumn(columns, ['idade'], '');

    if (idade) {
      return idade;
    }

    if (dataNascimento !== 'NULL') {
      return `DATEDIFF(YEAR, ${dataNascimento}, GETDATE())`;
    }

    return 'NULL';
  }

  private resolveColumn(
    columns: Set<string>,
    candidates: string[],
    fallback: string,
  ): string {
    const normalizedColumns = new Map(
      Array.from(columns).map((column) => [column.toLowerCase(), column]),
    );

    const found = candidates
      .map((candidate) => normalizedColumns.get(candidate.toLowerCase()))
      .find(Boolean);

    return found ? `[${found}]` : fallback;
  }

  private async getColumns(tableName: string): Promise<Set<string>> {
    const cached = this.columnCache.get(tableName);

    if (cached) {
      return cached;
    }

    const rows = await this.queryRows<{ COLUMN_NAME: string }>(
      `
      SELECT COLUMN_NAME
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo'
        AND TABLE_NAME = @0
      `,
      [tableName],
    );
    const columns = new Set(rows.map((row) => row.COLUMN_NAME));

    this.logger.log(
      `Colunas detectadas em dbo.${tableName}: ${Array.from(columns).join(', ')}`,
    );
    this.columnCache.set(tableName, columns);

    return columns;
  }

  private normalizeNumbers(row: Record<string, unknown>) {
    return Object.entries(row ?? {}).reduce<Record<string, number>>(
      (result, [key, value]) => {
        result[key] = Number(value ?? 0);
        return result;
      },
      {},
    );
  }

  private toPositiveInt(value: string | undefined, fallback: number): number {
    const parsed = Number(value);

    return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
  }

  private async queryRows<T extends DashboardRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    try {
      const result = (await this.dataSource.query(sql, params)) as unknown;

      return Array.isArray(result) ? (result as T[]) : [];
    } catch (error) {
      this.logger.error(
        `Falha SQL dashboard: ${error instanceof Error ? error.message : String(error)}`,
      );
      throw error;
    }
  }
}
