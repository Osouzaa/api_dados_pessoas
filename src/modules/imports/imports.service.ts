import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { parse } from 'csv-parse';
import { createReadStream } from 'fs';
import { unlink } from 'fs/promises';
import { extname } from 'path';
import { DataSource, Repository } from 'typeorm';
import * as XLSX from 'xlsx';

import { MunicipeImportacao } from '../../db/entities/Municipe/municipe-importacao.entity';
import {
  isIbirite,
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
  | 'logradouro'
  | 'numero'
  | 'bairro'
  | 'cep';

type RawRow = Record<string, unknown>;

export interface ImportUploadResult {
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

  constructor(
    @InjectRepository(MunicipeImportacao)
    private readonly municipeImportacaoRepository: Repository<MunicipeImportacao>,
    private readonly dataSource: DataSource,
  ) {}

  async importFile(
    file: Express.Multer.File,
    origem: string,
  ): Promise<ImportUploadResult> {
    const normalizedOrigin = truncate(normalizeText(origem), 100);

    this.logger.log(
      `Iniciando importacao: arquivo=${file.originalname}, origem=${normalizedOrigin}`,
    );

    try {
      const result = await this.processUploadedFile({
        file,
        origem: normalizedOrigin,
      });

      this.logger.log(
        `Importacao finalizada: lidas=${result.totalLido}, importadas=${result.totalImportado}, ignoradas=${result.totalIgnorado}`,
      );

      await this.processImportedMunicipes();

      return result;
    } finally {
      await this.removeTemporaryFile(file);
    }
  }

  private async processUploadedFile(params: {
    file: Express.Multer.File;
    origem: string | null;
  }): Promise<ImportUploadResult> {
    const extension = extname(params.file.originalname).toLowerCase();

    if (extension === '.csv') {
      return this.processCsvStream(params);
    }

    return this.processExcelFile(params);
  }

  private async processCsvStream(params: {
    file: Express.Multer.File;
    origem: string | null;
  }): Promise<ImportUploadResult> {
    const { file, origem } = params;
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
          nomeArquivo: file.originalname,
          linhaOrigem: totalLido + CSV_HEADER_LINE,
        });

        if (!result) {
          totalIgnorado++;
          continue;
        }

        batch.push(result);

        if (batch.length >= BATCH_SIZE) {
          totalImportado += await this.saveBatch(batch);
          batch = [];
        }
      }
    } catch (error) {
      if (error instanceof InternalServerErrorException) {
        throw error;
      }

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
      totalImportado += await this.saveBatch(batch);
    }

    return {
      origem: origem ?? '',
      totalLido,
      totalImportado,
      totalIgnorado,
    };
  }

  private async processExcelFile(params: {
    file: Express.Multer.File;
    origem: string | null;
  }): Promise<ImportUploadResult> {
    const { file, origem } = params;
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
        nomeArquivo: file.originalname,
        linhaOrigem: index + 2,
      });

      if (!result) {
        totalIgnorado++;
        continue;
      }

      batch.push(result);

      if (batch.length >= BATCH_SIZE) {
        totalImportado += await this.saveBatch(batch);
        batch = [];
      }
    }

    if (batch.length > 0) {
      totalImportado += await this.saveBatch(batch);
    }

    return {
      origem: origem ?? '',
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

      const worksheet = workbook.Sheets[firstSheetName];

      return XLSX.utils.sheet_to_json<RawRow>(worksheet, {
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
    origem: string | null;
    nomeArquivo: string;
    linhaOrigem: number;
  }): MunicipeImportacao | null {
    try {
      if (this.isEmptyRow(params.row)) {
        return null;
      }

      const entity = this.buildImportEntity(params);

      if (!this.hasAnyRelevantData(entity)) {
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
    const headers = this.collectHeaders(rows);

    return this.buildColumnMapFromHeaders(headers);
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
    const hasCoreField = Boolean(
      columnMap.nome || columnMap.cpf || columnMap.telefone,
    );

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
    origem: string | null;
    nomeArquivo: string;
    linhaOrigem: number;
  }): MunicipeImportacao {
    const { row, columnMap, origem, nomeArquivo, linhaOrigem } = params;
    const cpf = normalizeCpf(this.getMappedValue(row, columnMap, 'cpf'));
    const telefone = normalizePhone(
      this.getMappedValue(row, columnMap, 'telefone'),
    );
    const cidade = normalizeText(this.getMappedValue(row, columnMap, 'cidade'));
    const cpfValido = isValidCpf(cpf);
    const telefoneValido = isValidPhone(telefone);

    return this.municipeImportacaoRepository.create({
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
      cidade: truncate(cidade, 150),
      estado: truncate(
        normalizeText(this.getMappedValue(row, columnMap, 'estado')),
        2,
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
      score_confianca: this.calculateScore({
        cpfValido,
        telefoneValido,
        telefone,
        cidade,
      }),
      status_processamento: 'PENDENTE',
      processado_mestre: false,
      linha_origem: linhaOrigem,
    });
  }

  private calculateScore(params: {
    cpfValido: boolean;
    telefoneValido: boolean;
    telefone: string | null;
    cidade: string | null;
  }): number {
    let score = 0;

    if (params.cpfValido) {
      score += 40;
    }

    if (params.telefoneValido) {
      score += 30;
    }

    if (params.telefone?.startsWith('31')) {
      score += 20;
    }

    if (isIbirite(params.cidade)) {
      score += 10;
    }

    return score;
  }

  private async saveBatch(batch: MunicipeImportacao[]): Promise<number> {
    try {
      await this.municipeImportacaoRepository.insert(batch);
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

  private hasAnyRelevantData(entity: MunicipeImportacao): boolean {
    return Boolean(
      entity.nome ||
      entity.cpf ||
      entity.telefone ||
      entity.data_nascimento ||
      entity.cidade ||
      entity.logradouro ||
      entity.bairro ||
      entity.cep,
    );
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

  private async processImportedMunicipes(): Promise<void> {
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
    } catch (error) {
      this.logger.error(
        `Falha ao executar procedure dbo.sp_processar_municipes_importacao: ${this.getErrorMessage(error)}`,
      );
      throw new InternalServerErrorException(
        'Importacao salva, mas falhou ao processar municipes importados.',
      );
    }
  }
}
