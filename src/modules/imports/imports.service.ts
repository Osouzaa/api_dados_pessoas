import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { parse } from 'csv-parse';
import { createReadStream } from 'fs';
import { unlink } from 'fs/promises';
import { extname } from 'path';
import { DataSource, QueryRunner, Repository } from 'typeorm';
import * as XLSX from 'xlsx';

import { MunicipeImportacao } from '../../db/entities/Municipe/municipe-importacao.entity';
import {
  isValidCpf,
  isValidPhone,
  normalizeCep,
  normalizeCpf,
  normalizePhone,
  normalizeText,
  parseDateValue,
  truncate,
} from '../../common/utils/normalize';

type ImportField =
  | 'nome'
  | 'cpf'
  | 'telefone'
  | 'data_nascimento'
  | 'cidade'
  | 'estado'
  | 'tipo_logradouro'
  | 'logradouro'
  | 'numero'
  | 'bairro'
  | 'cep';

type RawRow = Record<string, unknown>;
export type TipoImportacao = 'COMPLETA' | 'INCREMENTAL';

export interface ImportFileOptions {
  origem: string;
  tipoImportacao: TipoImportacao;
  usuarioUpload: string;
}

export interface ProcessamentoResumo {
  qtd_municipes_afetados: number;
  qtd_telefones_gerados: number;
  qtd_enderecos_gerados: number;
  qtd_consolidados_atualizados: number;
  total_bases_importadas: number;
}

export interface ImportUploadResult {
  sucesso: boolean;
  id_lote: string;
  origem: string;
  nome_arquivo: string;
  tipo_importacao: TipoImportacao;
  totalLido: number;
  totalImportado: number;
  totalIgnorado: number;
  linhas_lidas: number;
  linhas_importadas: number;
  linhas_com_erro: number;
  processamento: ProcessamentoResumo;
}

interface ImportCounters {
  origem: string;
  totalLido: number;
  totalImportado: number;
  totalIgnorado: number;
}

const FIELD_ALIASES: Record<ImportField, string[]> = {
  nome: [
    'nome',
    'nome_completo',
    'nomeCompleto',
    'nomeServidor',
    'no_cidadao',
    'p.nom_pessoa',
    'nom_pessoa',
    'nome_pessoa',
    'nome_do_cidadao',
    'nome_cidadao',
    'nome_do_municipe',
    'municipe',
    'cidadao',
    'responsavel',
  ],
  cpf: [
    'cpf',
    'cpf_cidadao',
    'cpf_do_cidadao',
    'cpf_municipe',
    'nu_cpf_cidadao',
    'num_cpf_pessoa',
    'p.num_cpf_pessoa',
    'nr_cpf',
    'numero_cpf',
    'documento',
  ],
  telefone: [
    'telefone',
    'celular',
    'contatoCelular',
    'nu_telefone_celular',
    'num_tel_contato_1_fam',
    'fone',
    'tel',
    'whatsapp',
    'telefone_1',
    'telefone1',
    'telefone_principal',
    'celular_1',
    'celular1',
    'contato',
  ],
  data_nascimento: [
    'data_nascimento',
    'dt_nascimento',
    'dta_nascimento',
    'nascimento',
    'dt_nasc',
    'data_de_nascimento',
    'data_nasc',
    'nasc',
    'dn',
  ],
  cidade: [
    'cidade',
    'municipio',
    'cidade_residencia',
    'municipio_residencia',
    'municipio_domicilio',
    'no_municipio_tb_cidadao',
    'no_municipio_domicilio',
  ],
  estado: ['estado', 'uf', 'sg_uf', 'uf_municipio', 'uf_residencia'],
  tipo_logradouro: ['tipo_logradouro', 'tipo', 'tp_logradouro'],
  logradouro: [
    'logradouro',
    'endereco',
    'endereco_completo',
    'endereco_residencial',
    'rua',
    'avenida',
    'ds_logradouro_tb_cidadao',
    'd.nom_logradouro_fam',
    'nom_logradouro_fam',
  ],
  numero: [
    'numero',
    'numero_residencia',
    'num_residencia',
    'numero_endereco',
    'nr_logradouro',
    'n',
  ],
  bairro: [
    'bairro',
    'no_bairro',
    'bairro_domicilio',
    'bairro_residencia',
    'nom_bairro_fam',
  ],
  cep: ['cep', 'nu_cep', 'cep_logradouro', 'num_cep', 'cep_residencia'],
};

const FIELD_KEYWORDS: Record<ImportField, string[]> = {
  nome: ['nome', 'municipe', 'cidadao', 'pessoa'],
  cpf: ['cpf'],
  telefone: ['telefone', 'celular', 'whatsapp', 'fone', 'contato'],
  data_nascimento: ['nascimento', 'nasc'],
  cidade: ['cidade', 'municipio'],
  estado: ['estado', 'uf'],
  tipo_logradouro: ['tipologradouro', 'logradourotipo'],
  logradouro: ['logradouro', 'endereco', 'rua', 'avenida'],
  numero: ['numero', 'numlogradouro', 'nrlogradouro'],
  bairro: ['bairro'],
  cep: ['cep'],
};

const BATCH_SIZE = 75;
const CSV_HEADER_LINE = 1;

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);
  private loteColumnsCache: Set<string> | null = null;

  constructor(
    @InjectRepository(MunicipeImportacao)
    private readonly municipeImportacaoRepository: Repository<MunicipeImportacao>,
    private readonly dataSource: DataSource,
  ) {}

  async importFile(
    file: Express.Multer.File,
    options: ImportFileOptions,
  ): Promise<ImportUploadResult> {
    const origem = truncate(normalizeText(options.origem), 100);
    const usuarioUpload =
      truncate(normalizeText(options.usuarioUpload), 150) ?? 'SISTEMA';
    const tipoImportacao = this.normalizeTipoImportacao(options.tipoImportacao);

    if (!origem) {
      throw new BadRequestException('Origem da importacao nao informada.');
    }

    let idLote: string | null = null;
    let queryRunner: QueryRunner | null = null;

    try {
      idLote = await this.createLote({
        origem,
        nomeArquivo: file.originalname,
        usuarioUpload,
      });

      queryRunner = this.dataSource.createQueryRunner();
      await queryRunner.connect();
      await queryRunner.startTransaction();

      const counters = await this.processUploadedFile({
        file,
        origem,
        idLote,
        queryRunner,
      });

      await this.finalizeLote(queryRunner, {
        idLote,
        origem,
        counters,
        tipoImportacao,
      });

      await queryRunner.commitTransaction();
      await queryRunner.release();
      queryRunner = null;

      const processamento = await this.processImportedMunicipes();

      return {
        sucesso: true,
        id_lote: idLote,
        origem,
        nome_arquivo: file.originalname,
        tipo_importacao: tipoImportacao,
        totalLido: counters.totalLido,
        totalImportado: counters.totalImportado,
        totalIgnorado: counters.totalIgnorado,
        linhas_lidas: counters.totalLido,
        linhas_importadas: counters.totalImportado,
        linhas_com_erro: counters.totalIgnorado,
        processamento,
      };
    } catch (error) {
      if (queryRunner) {
        await queryRunner.rollbackTransaction().catch(() => undefined);
        await queryRunner.release().catch(() => undefined);
      }

      if (idLote) {
        await this.markLoteErro(idLote, this.getErrorMessage(error));
      }

      throw error;
    } finally {
      await this.removeTemporaryFile(file);
    }
  }

  async listLotes() {
    const hasUsuarioUpload = await this.hasLoteColumn('usuario_upload');
    const usuarioUploadSelect = hasUsuarioUpload
      ? 'usuario_upload'
      : 'CAST(NULL AS VARCHAR(150)) AS usuario_upload';

    return this.queryRows<Record<string, unknown>>(`
      SELECT
        id_lote,
        origem,
        nome_arquivo,
        status_lote,
        ${usuarioUploadSelect},
        qtd_registros,
        data_inicio,
        data_fim,
        observacao
      FROM dbo.municipes_importacao_lote
      ORDER BY data_inicio DESC
    `);
  }

  async getLote(idLote: string) {
    const rows = await this.queryRows<Record<string, unknown>>(
      `
      SELECT TOP 1 *
      FROM dbo.municipes_importacao_lote
      WHERE id_lote = @0
      `,
      [idLote],
    );

    if (!rows[0]) {
      throw new NotFoundException('Lote nao encontrado.');
    }

    return rows[0];
  }

  async reprocessarLote(idLote: string) {
    await this.getLote(idLote);
    const processamento = await this.processImportedMunicipes();

    return {
      sucesso: true,
      id_lote: idLote,
      processamento,
    };
  }

  async reprocessarTudo() {
    await this.dataSource.query(`
      EXEC dbo.sp_processar_municipes_importacao
        @ReprocessarTudo = 1,
        @MarcarProcessado = 0
    `);

    return {
      sucesso: true,
      processamento: await this.getProcessamentoResumo(),
    };
  }

  private async processUploadedFile(params: {
    file: Express.Multer.File;
    origem: string;
    idLote: string;
    queryRunner: QueryRunner;
  }): Promise<ImportCounters> {
    const extension = extname(params.file.originalname).toLowerCase();

    if (extension === '.csv') {
      return this.processCsvStream(params);
    }

    return this.processExcelFile(params);
  }

  private async processCsvStream(params: {
    file: Express.Multer.File;
    origem: string;
    idLote: string;
    queryRunner: QueryRunner;
  }): Promise<ImportCounters> {
    const { file, origem, idLote, queryRunner } = params;
    const parser = createReadStream(file.path).pipe(
      parse({
        bom: true,
        columns: true,
        delimiter: [',', ';', '\t'],
        relax_column_count: true,
        skip_empty_lines: false,
        trim: true,
      }),
    );

    let totalLido = 0;
    let totalImportado = 0;
    let totalIgnorado = 0;
    let batch: MunicipeImportacao[] = [];
    let columnMap: Partial<Record<ImportField, string>> | null = null;

    try {
      for await (const row of parser as AsyncIterable<RawRow>) {
        totalLido++;

        if (!columnMap) {
          columnMap = this.buildColumnMapFromHeaders(Object.keys(row));
          this.assertUsefulColumnMap(
            columnMap,
            Object.keys(row),
            file.originalname,
          );
        }

        const result = this.prepareEntityFromRow({
          row,
          columnMap,
          origem,
          idLote,
          nomeArquivo: file.originalname,
          linhaOrigem: totalLido + CSV_HEADER_LINE,
        });

        if (!result) {
          totalIgnorado++;
          continue;
        }

        batch.push(result);

        if (batch.length >= BATCH_SIZE) {
          totalImportado += await this.saveBatch(queryRunner, batch);
          batch = [];
        }
      }
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      this.logger.error(
        `Falha ao processar CSV ${file.originalname}: ${this.getErrorMessage(error)}`,
      );
      throw new BadRequestException(
        'Nao foi possivel processar o CSV informado.',
      );
    }

    if (batch.length > 0) {
      totalImportado += await this.saveBatch(queryRunner, batch);
    }

    return {
      origem,
      totalLido,
      totalImportado,
      totalIgnorado,
    };
  }

  private async processExcelFile(params: {
    file: Express.Multer.File;
    origem: string;
    idLote: string;
    queryRunner: QueryRunner;
  }): Promise<ImportCounters> {
    const { file, origem, idLote, queryRunner } = params;
    const rows = this.readWorkbookRows(file);
    const columnMap = this.buildColumnMap(rows);
    this.assertUsefulColumnMap(
      columnMap,
      this.collectHeaders(rows),
      file.originalname,
    );
    let totalImportado = 0;
    let totalIgnorado = 0;
    let batch: MunicipeImportacao[] = [];

    for (const [index, row] of rows.entries()) {
      const result = this.prepareEntityFromRow({
        row,
        columnMap,
        origem,
        idLote,
        nomeArquivo: file.originalname,
        linhaOrigem: index + 2,
      });

      if (!result) {
        totalIgnorado++;
        continue;
      }

      batch.push(result);

      if (batch.length >= BATCH_SIZE) {
        totalImportado += await this.saveBatch(queryRunner, batch);
        batch = [];
      }
    }

    if (batch.length > 0) {
      totalImportado += await this.saveBatch(queryRunner, batch);
    }

    return {
      origem,
      totalLido: rows.length,
      totalImportado,
      totalIgnorado,
    };
  }

  private readWorkbookRows(file: Express.Multer.File): RawRow[] {
    try {
      const workbook = XLSX.readFile(file.path, {
        cellDates: true,
        raw: false,
      });
      const firstSheetName = workbook.SheetNames[0];

      if (!firstSheetName) {
        throw new BadRequestException('Arquivo sem planilhas para importacao.');
      }

      return XLSX.utils.sheet_to_json<RawRow>(workbook.Sheets[firstSheetName], {
        defval: null,
        raw: false,
      });
    } catch (error) {
      if (error instanceof BadRequestException) {
        throw error;
      }

      this.logger.error(
        `Falha ao ler arquivo ${file.originalname}: ${this.getErrorMessage(error)}`,
      );
      throw new BadRequestException(
        'Nao foi possivel ler o arquivo informado.',
      );
    }
  }

  private prepareEntityFromRow(params: {
    row: RawRow;
    columnMap: Partial<Record<ImportField, string>>;
    origem: string;
    idLote: string;
    nomeArquivo: string;
    linhaOrigem: number;
  }): MunicipeImportacao | null {
    try {
      if (this.isEmptyRow(params.row)) {
        return null;
      }

      const entity = this.buildImportEntity(params);

      if (!this.hasMinimumIdentityData(entity)) {
        return null;
      }

      return entity;
    } catch (error) {
      this.logger.warn(
        `Linha ${params.linhaOrigem} ignorada por erro de tratamento: ${this.getErrorMessage(error)}`,
      );
      return null;
    }
  }

  private buildColumnMap(rows: RawRow[]): Partial<Record<ImportField, string>> {
    return this.buildColumnMapFromHeaders(this.collectHeaders(rows));
  }

  private buildColumnMapFromHeaders(
    headers: string[],
  ): Partial<Record<ImportField, string>> {
    const normalizedHeaders = new Map<string, string>();
    const normalizedHeaderEntries = headers.map((header) => ({
      original: header,
      normalized: this.normalizeColumnName(header),
    }));

    for (const header of headers) {
      normalizedHeaders.set(this.normalizeColumnName(header), header);
    }

    return Object.entries(FIELD_ALIASES).reduce<
      Partial<Record<ImportField, string>>
    >((map, [field, aliases]) => {
      const matchingHeader = aliases
        .map((alias) => normalizedHeaders.get(this.normalizeColumnName(alias)))
        .find(Boolean);
      const keywordHeader =
        matchingHeader ??
        this.findHeaderByKeywords(
          field as ImportField,
          normalizedHeaderEntries,
        );

      if (keywordHeader) {
        map[field as ImportField] = keywordHeader;
      }

      return map;
    }, {});
  }

  private findHeaderByKeywords(
    field: ImportField,
    headers: Array<{ original: string; normalized: string }>,
  ): string | undefined {
    const keywords = FIELD_KEYWORDS[field].map((keyword) =>
      this.normalizeColumnName(keyword),
    );

    return headers.find((header) =>
      keywords.some((keyword) => header.normalized.includes(keyword)),
    )?.original;
  }

  private assertUsefulColumnMap(
    columnMap: Partial<Record<ImportField, string>>,
    headers: string[],
    fileName: string,
  ): void {
    const mappedFields = Object.keys(columnMap);
    const hasCoreField = Boolean(columnMap.nome || columnMap.cpf);

    this.logger.log(
      `Mapeamento do arquivo ${fileName}: ${JSON.stringify(columnMap)}`,
    );

    if (mappedFields.length === 0 || !hasCoreField) {
      const detectedHeaders = headers.slice(0, 30).join(', ');

      throw new BadRequestException(
        `Nenhuma coluna principal reconhecida no arquivo. Cabecalhos detectados: ${detectedHeaders}`,
      );
    }
  }

  private buildImportEntity(params: {
    row: RawRow;
    columnMap: Partial<Record<ImportField, string>>;
    origem: string;
    idLote: string;
    nomeArquivo: string;
    linhaOrigem: number;
  }): MunicipeImportacao {
    const { row, columnMap, origem, idLote, nomeArquivo, linhaOrigem } = params;
    const cpf = normalizeCpf(this.getMappedValue(row, columnMap, 'cpf'));
    const telefone = normalizePhone(
      this.getMappedValue(row, columnMap, 'telefone'),
    );
    const cpfValido = isValidCpf(cpf);
    const telefoneValido = isValidPhone(telefone);

    return this.municipeImportacaoRepository.create({
      id_lote: idLote,
      origem,
      nome_arquivo: truncate(nomeArquivo, 255),
      nome: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'nome')),
        255,
      ),
      cpf,
      telefone,
      data_nascimento: parseDateValue(
        this.getMappedValue(row, columnMap, 'data_nascimento'),
      ),
      cidade: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'cidade')),
        150,
      ),
      estado: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'estado')),
        2,
      ),
      tipo_logradouro: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'tipo_logradouro')),
        80,
      ),
      logradouro: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'logradouro')),
        255,
      ),
      numero: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'numero')),
        30,
      ),
      bairro: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'bairro')),
        150,
      ),
      cep: normalizeCep(this.getMappedValue(row, columnMap, 'cep')),
      cpf_valido: cpfValido,
      telefone_valido: telefoneValido,
      score_confianca: 0,
      status_processamento: 'PENDENTE',
      processado_mestre: false,
      linha_origem: linhaOrigem,
      observacao: null,
    });
  }

  private async createLote(params: {
    origem: string;
    nomeArquivo: string;
    usuarioUpload: string;
  }): Promise<string> {
    const hasUsuarioUpload = await this.hasLoteColumn('usuario_upload');
    const usuarioColumn = hasUsuarioUpload ? ', usuario_upload' : '';
    const usuarioValue = hasUsuarioUpload ? ', @2' : '';
    const queryParams = hasUsuarioUpload
      ? [params.origem, truncate(params.nomeArquivo, 255), params.usuarioUpload]
      : [params.origem, truncate(params.nomeArquivo, 255)];

    const rows = await this.queryRows<{ id_lote: string }>(
      `
      INSERT INTO dbo.municipes_importacao_lote (
        origem,
        nome_arquivo,
        status_lote,
        qtd_registros,
        data_inicio
        ${usuarioColumn}
      )
      OUTPUT INSERTED.id_lote
      VALUES (
        @0,
        @1,
        'EM_IMPORTACAO',
        0,
        SYSDATETIME()
        ${usuarioValue}
      );
      `,
      queryParams,
    );

    const idLote = rows[0]?.id_lote;

    if (!idLote) {
      throw new InternalServerErrorException('Nao foi possivel criar lote.');
    }

    return idLote;
  }

  private async finalizeLote(
    queryRunner: QueryRunner,
    params: {
      idLote: string;
      origem: string;
      counters: ImportCounters;
      tipoImportacao: TipoImportacao;
    },
  ): Promise<void> {
    const hasStatus = await this.hasLoteColumn('status');
    const hasAtivo = await this.hasLoteColumn('ativo');
    const hasTotalLido = await this.hasLoteColumn('total_lido');
    const hasTotalImportado = await this.hasLoteColumn('total_importado');
    const hasTotalIgnorado = await this.hasLoteColumn('total_ignorado');
    const statusUpdate = hasStatus ? ",\n        status = 'CONCLUIDO'" : '';
    const ativoUpdate = hasAtivo ? ',\n        ativo = 1' : '';
    const totalLidoUpdate = hasTotalLido ? ',\n        total_lido = @2' : '';
    const totalImportadoUpdate = hasTotalImportado
      ? ',\n        total_importado = @3'
      : '';
    const totalIgnoradoUpdate = hasTotalIgnorado
      ? ',\n        total_ignorado = @4'
      : '';

    await queryRunner.query(
      `
      UPDATE dbo.municipes_importacao_lote
      SET
        status_lote = 'ATIVO',
        qtd_registros = @0,
        data_fim = SYSDATETIME()
        ${statusUpdate}
        ${ativoUpdate}
        ${totalLidoUpdate}
        ${totalImportadoUpdate}
        ${totalIgnoradoUpdate}
      WHERE id_lote = @1;
      `,
      [
        params.counters.totalImportado,
        params.idLote,
        params.counters.totalLido,
        params.counters.totalImportado,
        params.counters.totalIgnorado,
      ],
    );

    if (params.tipoImportacao === 'COMPLETA') {
      const substitutedStatusUpdate = hasStatus
        ? ",\n          status = 'SUBSTITUIDO'"
        : '';
      const substitutedAtivoUpdate = hasAtivo ? ',\n          ativo = 0' : '';

      await queryRunner.query(
        `
        UPDATE dbo.municipes_importacao_lote
        SET
          status_lote = 'SUBSTITUIDO',
          data_fim = SYSDATETIME(),
          observacao = CONCAT(
            ISNULL(observacao, ''),
            ' Substituido pelo lote ',
            CONVERT(VARCHAR(36), @0),
            ' em ',
            CONVERT(VARCHAR(30), SYSDATETIME(), 121)
          )
          ${substitutedStatusUpdate}
          ${substitutedAtivoUpdate}
        WHERE origem = @1
          AND id_lote <> @0
          AND status_lote = 'ATIVO';
        `,
        [params.idLote, params.origem],
      );
    }
  }

  private async markLoteErro(idLote: string, message: string): Promise<void> {
    const hasStatus = await this.hasLoteColumn('status');
    const hasAtivo = await this.hasLoteColumn('ativo');
    const statusUpdate = hasStatus ? ",\n        status = 'ERRO'" : '';
    const ativoUpdate = hasAtivo ? ',\n        ativo = 0' : '';

    await this.dataSource.query(
      `
      UPDATE dbo.municipes_importacao_lote
      SET
        status_lote = 'ERRO',
        data_fim = SYSDATETIME(),
        observacao = @0
        ${statusUpdate}
        ${ativoUpdate}
      WHERE id_lote = @1;
      `,
      [truncate(message, 500), idLote],
    );
  }

  private async saveBatch(
    queryRunner: QueryRunner,
    batch: MunicipeImportacao[],
  ): Promise<number> {
    try {
      await queryRunner.manager.insert(MunicipeImportacao, batch);
      return batch.length;
    } catch (error) {
      this.logger.error(
        `Falha ao salvar lote de importacao: ${this.getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException(
        'Falha ao salvar dados importados no banco.',
      );
    }
  }

  private async processImportedMunicipes(): Promise<ProcessamentoResumo> {
    try {
      this.logger.log(
        'Executando procedure dbo.sp_processar_municipes_importacao',
      );
      await this.dataSource.query(`
        EXEC dbo.sp_processar_municipes_importacao
          @ReprocessarTudo = 0,
          @MarcarProcessado = 1
      `);
      this.logger.log(
        'Procedure dbo.sp_processar_municipes_importacao finalizada',
      );

      return this.getProcessamentoResumo();
    } catch (error) {
      this.logger.error(
        `Falha ao executar procedure dbo.sp_processar_municipes_importacao: ${this.getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException(
        'Importacao salva, mas falhou ao processar municipes importados.',
      );
    }
  }

  private async getProcessamentoResumo(): Promise<ProcessamentoResumo> {
    const [row] = await this.queryRows<ProcessamentoResumo>(`
      SELECT
        (SELECT COUNT(1) FROM dbo.municipes_consolidado) AS qtd_municipes_afetados,
        (SELECT COUNT(1) FROM dbo.municipes_telefone_score) AS qtd_telefones_gerados,
        (SELECT COUNT(1) FROM dbo.municipes_endereco_score) AS qtd_enderecos_gerados,
        (SELECT COUNT(1) FROM dbo.municipes_consolidado) AS qtd_consolidados_atualizados,
        (SELECT COUNT(DISTINCT origem) FROM dbo.municipes_importacao_lote WHERE status_lote = 'ATIVO') AS total_bases_importadas
    `);

    return {
      qtd_municipes_afetados: Number(row?.qtd_municipes_afetados ?? 0),
      qtd_telefones_gerados: Number(row?.qtd_telefones_gerados ?? 0),
      qtd_enderecos_gerados: Number(row?.qtd_enderecos_gerados ?? 0),
      qtd_consolidados_atualizados: Number(
        row?.qtd_consolidados_atualizados ?? 0,
      ),
      total_bases_importadas: Number(row?.total_bases_importadas ?? 0),
    };
  }

  private getMappedValue(
    row: RawRow,
    columnMap: Partial<Record<ImportField, string>>,
    field: ImportField,
  ): unknown {
    const header = columnMap[field];

    return header ? row[header] : null;
  }

  private collectHeaders(rows: RawRow[]): string[] {
    const headers = new Set<string>();

    for (const row of rows.slice(0, 50)) {
      Object.keys(row).forEach((header) => headers.add(header));
    }

    return Array.from(headers);
  }

  private normalizeColumnName(value: string): string {
    return value
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase();
  }

  private isEmptyRow(row: RawRow): boolean {
    return Object.values(row).every((value) => {
      if (value === null || value === undefined) {
        return true;
      }

      if (typeof value === 'string') {
        return value.trim() === '';
      }

      return false;
    });
  }

  private hasMinimumIdentityData(entity: MunicipeImportacao): boolean {
    return Boolean(
      (entity.nome && entity.cpf) ||
      (entity.nome && entity.data_nascimento) ||
      entity.cpf,
    );
  }

  private normalizeTipoImportacao(value: TipoImportacao): TipoImportacao {
    return value === 'INCREMENTAL' ? 'INCREMENTAL' : 'COMPLETA';
  }

  private async hasLoteColumn(columnName: string): Promise<boolean> {
    const columns = await this.getLoteColumns();

    return columns.has(columnName.toLowerCase());
  }

  private async getLoteColumns(): Promise<Set<string>> {
    if (this.loteColumnsCache) {
      return this.loteColumnsCache;
    }

    const rows = await this.queryRows<{ column_name: string }>(`
      SELECT LOWER(COLUMN_NAME) AS column_name
      FROM INFORMATION_SCHEMA.COLUMNS
      WHERE TABLE_SCHEMA = 'dbo'
        AND TABLE_NAME = 'municipes_importacao_lote'
    `);

    this.loteColumnsCache = new Set(
      rows.map((row) => String(row.column_name).toLowerCase()),
    );

    return this.loteColumnsCache;
  }

  private getErrorMessage(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }

    return String(error);
  }

  private async removeTemporaryFile(file: Express.Multer.File): Promise<void> {
    if (!file.path) {
      return;
    }

    try {
      await unlink(file.path);
    } catch (error) {
      this.logger.warn(
        `Nao foi possivel remover arquivo temporario ${file.path}: ${this.getErrorMessage(error)}`,
      );
    }
  }

  private async queryRows<T>(
    sql: string,
    params: unknown[] = [],
  ): Promise<T[]> {
    const result = (await this.dataSource.query(sql, params)) as unknown;

    return Array.isArray(result) ? (result as T[]) : [];
  }
}
