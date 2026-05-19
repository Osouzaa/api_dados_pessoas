import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity('municipes_importacao')
export class MunicipeImportacao {
  @PrimaryGeneratedColumn('uuid')
  id_municipes_importacao!: string;

  @Index('IDX_MUNICIPES_IMPORTACAO_ID_LOTE')
  @Column({ name: 'id_lote', type: 'uniqueidentifier', nullable: true })
  id_lote!: string | null;

  @Column({ name: 'origem', type: 'varchar', length: 100, nullable: true })
  origem!: string | null;

  @Column({
    name: 'nome_arquivo',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  nome_arquivo!: string | null;

  @Column({ name: 'nome', type: 'varchar', length: 255, nullable: true })
  nome!: string | null;

  @Index('IDX_MUNICIPES_IMPORTACAO_CPF')
  @Column({ name: 'cpf', type: 'varchar', length: 11, nullable: true })
  cpf!: string | null;

  @Index('IDX_MUNICIPES_IMPORTACAO_TELEFONE')
  @Column({ name: 'telefone', type: 'varchar', length: 11, nullable: true })
  telefone!: string | null;

  @Column({ name: 'data_nascimento', type: 'date', nullable: true })
  data_nascimento!: Date | null;

  @Column({ name: 'cidade', type: 'varchar', length: 150, nullable: true })
  cidade!: string | null;

  @Column({ name: 'estado', type: 'varchar', length: 2, nullable: true })
  estado!: string | null;

  @Column({
    name: 'tipo_logradouro',
    type: 'varchar',
    length: 80,
    nullable: true,
  })
  tipo_logradouro!: string | null;

  @Column({ name: 'logradouro', type: 'varchar', length: 255, nullable: true })
  logradouro!: string | null;

  @Column({ name: 'numero', type: 'varchar', length: 30, nullable: true })
  numero!: string | null;

  @Column({ name: 'bairro', type: 'varchar', length: 150, nullable: true })
  bairro!: string | null;

  @Column({ name: 'cep', type: 'varchar', length: 8, nullable: true })
  cep!: string | null;

  @Column({ name: 'cpf_valido', type: 'bit', default: false })
  cpf_valido!: boolean;

  @Column({ name: 'telefone_valido', type: 'bit', default: false })
  telefone_valido!: boolean;

  @Column({ name: 'score_confianca', type: 'int', default: 0 })
  score_confianca!: number;

  @Column({
    name: 'status_processamento',
    type: 'varchar',
    length: 30,
    nullable: true,
    default: 'PENDENTE',
  })
  status_processamento!: string | null;

  @Column({ name: 'linha_origem', type: 'int', nullable: true })
  linha_origem!: number | null;

  @Column({ name: 'observacao', type: 'varchar', length: 500, nullable: true })
  observacao!: string | null;

  @Column({ name: 'processado_mestre', type: 'bit', default: false })
  processado_mestre!: boolean;

  @CreateDateColumn({ name: 'data_criacao', type: 'datetime2' })
  data_criacao!: Date;
}
