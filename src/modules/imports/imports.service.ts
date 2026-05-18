import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
  | 'tipo_logradouro'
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
  ],
  cpf: ['cpf', 'nu_cpf_cidadao', 'num_cpf_pessoa', 'p.num_cpf_pessoa'],
  telefone: [
    'telefone',
    'celular',
    'contatoCelular',
    'nu_telefone_celular',
    'num_tel_contato_1_fam',
    'fone',
    'tel',
  ],
  data_nascimento: [
    'data_nascimento',
    'dt_nascimento',
    'dta_nascimento',
    'nascimento',
    'dt_nasc',
  ],
  cidade: [
    'cidade',
    'municipio',
    'no_municipio_tb_cidadao',
    'no_municipio_domicilio',
  ],
  estado: ['estado', 'uf', 'sg_uf', 'uf_municipio'],
  tipo_logradouro: ['tipo_logradouro', 'tipo', 'tp_logradouro'],
  logradouro: [
    'logradouro',
    'endereco',
    'ds_logradouro_tb_cidadao',
    'd.nom_logradouro_fam',
    'nom_logradouro_fam',
  ],
  numero: ['numero', 'num_residencia', 'numero_endereco', 'nr_logradouro'],
  bairro: ['bairro', 'no_bairro', 'bairro_domicilio', 'nom_bairro_fam'],
  cep: ['cep', 'nu_cep', 'cep_logradouro', 'num_cep'],
};

const BATCH_SIZE = 1000;

@Injectable()
export class ImportsService {
  private readonly logger = new Logger(ImportsService.name);

  constructor(
    @InjectRepository(MunicipeImportacao)
    private readonly municipeImportacaoRepository: Repository<MunicipeImportacao>,
  ) {}

  async importFile(
    file: Express.Multer.File,
    origem: string,
  ): Promise<ImportUploadResult> {
    const normalizedOrigin = truncate(normalizeText(origem), 100);

    this.logger.log(
      `Iniciando importacao: arquivo=${file.originalname}, origem=${normalizedOrigin}`,
    );

    const rows = this.readWorkbookRows(file);
    const columnMap = this.buildColumnMap(rows);

    let totalImportado = 0;
    let totalIgnorado = 0;
    let batch: MunicipeImportacao[] = [];

    for (const [index, row] of rows.entries()) {
      try {
        if (this.isEmptyRow(row)) {
          totalIgnorado++;
          continue;
        }

        const entity = this.buildImportEntity({
          row,
          columnMap,
          origem: normalizedOrigin,
          nomeArquivo: file.originalname,
          linhaOrigem: index + 2,
        });

        if (!this.hasAnyRelevantData(entity)) {
          totalIgnorado++;
          continue;
        }

        batch.push(entity);

        if (batch.length >= BATCH_SIZE) {
          totalImportado += await this.saveBatch(batch);
          batch = [];
        }
      } catch (error) {
        totalIgnorado++;
        this.logger.warn(
          `Linha ${index + 2} ignorada por erro de tratamento: ${this.getErrorMessage(error)}`,
        );
      }
    }

    if (batch.length > 0) {
      totalImportado += await this.saveBatch(batch);
    }

    this.logger.log(
      `Importacao finalizada: lidas=${rows.length}, importadas=${totalImportado}, ignoradas=${totalIgnorado}`,
    );

    return {
      origem: normalizedOrigin ?? '',
      totalLido: rows.length,
      totalImportado,
      totalIgnorado,
    };
  }

  private readWorkbookRows(file: Express.Multer.File): RawRow[] {
    try {
      const workbook = XLSX.read(file.buffer, {
        type: 'buffer',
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

  private buildColumnMap(rows: RawRow[]): Partial<Record<ImportField, string>> {
    const headers = this.collectHeaders(rows);
    const normalizedHeaders = new Map<string, string>();

    // Normaliza os cabecalhos uma unica vez para suportar bases com nomes variados.
    for (const header of headers) {
      normalizedHeaders.set(this.normalizeColumnName(header), header);
    }

    return Object.entries(FIELD_ALIASES).reduce<
      Partial<Record<ImportField, string>>
    >((map, [field, aliases]) => {
      const matchingHeader = aliases
        .map((alias) => normalizedHeaders.get(this.normalizeColumnName(alias)))
        .find(Boolean);

      if (matchingHeader) {
        map[field as ImportField] = matchingHeader;
      }

      return map;
    }, {});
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
      score_confianca: this.calculateScore({
        cpfValido,
        telefoneValido,
        telefone,
        cidade,
      }),
      status_processamento: 'PENDENTE',
      linha_origem: linhaOrigem,
      observacao: null,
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
      await this.municipeImportacaoRepository.save(batch, { chunk: 250 });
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
}
