# API Gestao de Pessoas

API NestJS para importar, tratar e consolidar bases de municipes de Ibirite.

## Tecnologias

- NestJS
- TypeORM
- SQL Server
- Multer
- XLSX

## Configuracao do banco

1. Crie o banco no SQL Server:

```sql
CREATE DATABASE pmi_gestao_pessoas;
GO
```

2. Copie o arquivo de exemplo:

```bash
copy .env.example .env
```

3. Ajuste o `.env` com os dados reais do SQL Server:

```env
PORT=3000
DB_HOST=localhost
DB_PORT=1433
DB_USERNAME=sa
DB_PASSWORD=SUA_SENHA_AQUI
DB_DATABASE=pmi_gestao_pessoas
DB_ENCRYPT=false
DB_TRUST_SERVER_CERTIFICATE=true
DB_LOGGING=false
```

Para SQL Server local ou rede interna, normalmente `DB_ENCRYPT=false` e
`DB_TRUST_SERVER_CERTIFICATE=true` funcionam bem. Em producao com certificado
valido, use `DB_ENCRYPT=true`.

> A API esta com `synchronize: false`. Isso evita alteracoes automaticas no
> banco em producao. Crie a tabela por migration ou pelo script SQL abaixo.

## Tabela inicial

```sql
USE pmi_gestao_pessoas;
GO

CREATE TABLE dbo.municipes_importacao (
  id_municipes_importacao uniqueidentifier NOT NULL DEFAULT NEWID(),
  origem varchar(100) NULL,
  nome_arquivo varchar(255) NULL,
  nome varchar(255) NULL,
  cpf varchar(11) NULL,
  telefone varchar(11) NULL,
  data_nascimento date NULL,
  cidade varchar(150) NULL,
  estado varchar(2) NULL,
  logradouro varchar(255) NULL,
  numero varchar(30) NULL,
  bairro varchar(150) NULL,
  cep varchar(8) NULL,
  cpf_valido bit NOT NULL DEFAULT 0,
  telefone_valido bit NOT NULL DEFAULT 0,
  score_confianca int NOT NULL DEFAULT 0,
  status_processamento varchar(30) NOT NULL DEFAULT 'PENDENTE',
  processado_mestre bit NOT NULL DEFAULT 0,
  linha_origem int NULL,
  data_criacao datetime2 NOT NULL DEFAULT SYSDATETIME(),
  CONSTRAINT PK_municipes_importacao PRIMARY KEY (id_municipes_importacao)
);
GO

CREATE INDEX IDX_MUNICIPES_IMPORTACAO_CPF
ON dbo.municipes_importacao (cpf);
GO

CREATE INDEX IDX_MUNICIPES_IMPORTACAO_TELEFONE
ON dbo.municipes_importacao (telefone);
GO
```

Se a tabela ja existe, garanta as colunas de processamento:

```sql
IF COL_LENGTH('dbo.municipes_importacao', 'status_processamento') IS NULL
  ALTER TABLE dbo.municipes_importacao
  ADD status_processamento varchar(30) NOT NULL
    CONSTRAINT DF_municipes_importacao_status_processamento DEFAULT 'PENDENTE';
GO

IF COL_LENGTH('dbo.municipes_importacao', 'processado_mestre') IS NULL
  ALTER TABLE dbo.municipes_importacao
  ADD processado_mestre bit NOT NULL
    CONSTRAINT DF_municipes_importacao_processado_mestre DEFAULT 0;
GO

UPDATE dbo.municipes_importacao
SET status_processamento = ISNULL(status_processamento, 'PENDENTE'),
    processado_mestre = ISNULL(processado_mestre, 0);
GO
```

## Rodando a API

```bash
npm install
npm run start:dev
```

A API sobe por padrao em:

```txt
http://localhost:3000
```

## Dashboard web

O dashboard React fica em `web/` e consome a API pelo prefixo `/api`.

Em desenvolvimento, deixe a API rodando em `http://localhost:3000` e suba o
frontend:

```bash
npm run web:dev
```

Acesse:

```txt
http://127.0.0.1:5173
```

Build de producao do frontend:

```bash
npm run web:build
```

Arquivos gerados em `dist-web/`.

Para publicar o dashboard em um caminho de rede como
`http://gestao-pessoal/dados`, gere o build assim no PowerShell:

```powershell
$env:VITE_BASE_PATH='/dados/'
$env:VITE_API_BASE_URL='/dados'
npm run web:build
```

Nesse modo, o frontend chama a API por `/dados/api` e o upload por
`/dados/imports`, permitindo que o IIS faça proxy dentro do mesmo aplicativo
virtual.

Principais endpoints do dashboard:

- `GET /api/dashboard/resumo`
- `GET /api/dashboard/classificacao-telefone`
- `GET /api/dashboard/qtd-bases-telefone`
- `GET /api/dashboard/bairros`
- `GET /api/dashboard/faixa-etaria`
- `GET /api/dashboard/campanha`
- `GET /api/dashboard/enderecos`
- `GET /api/dashboard/municipes/:cpf`
- `GET /api/dashboard/municipes/:cpf/telefones`
- `GET /api/dashboard/municipes/:cpf/enderecos`

## Upload das bases

Endpoint:

```txt
POST /imports/upload
Content-Type: multipart/form-data
```

Campos:

- `file`: arquivo `.xlsx`, `.xls` ou `.csv`
- `origem`: campo obrigatorio com o nome da base de origem, por exemplo `SAUDE`, `PSS`, `CADUNICO`

Exemplo com cURL:

```bash
curl -X POST http://localhost:3000/imports/upload ^
  -F "origem=SAUDE" ^
  -F "file=@C:\bases\saude.xlsx"
```

Exemplo com PowerShell:

```powershell
$form = @{
  origem = 'SAUDE'
  file = Get-Item 'C:\bases\saude.xlsx'
}

Invoke-RestMethod -Uri 'http://localhost:3000/imports/upload' -Method Post -Form $form
```

Exemplo de resposta:

```json
{
  "origem": "SAUDE",
  "totalLido": 12000,
  "totalImportado": 11880,
  "totalIgnorado": 120
}
```

## Processamento por stream

O upload usa arquivo temporario em disco, nao memoria. Isso evita estourar RAM em
arquivos grandes.

- CSV: processado linha a linha por stream com `csv-parse`.
- Excel: salvo em arquivo temporario e aberto pelo `xlsx` a partir do disco.
- Banco: registros gravados em lotes pequenos para respeitar o limite de 2100 parametros do SQL Server.
- Ao final, o arquivo temporario e removido automaticamente.
- Ao finalizar a importacao, executa `dbo.sp_processar_municipes_importacao`.

Arquivos CSV grandes sao o melhor formato para importacoes massivas. Para bases
Excel muito grandes, prefira exportar para CSV antes de subir.

## Como o importador trabalha

- Le a primeira aba do Excel ou o conteudo do CSV.
- Identifica colunas equivalentes automaticamente.
- Remove mascaras de CPF, telefone e CEP.
- Padroniza textos em uppercase.
- Remove espacos duplicados.
- Valida CPF.
- Valida telefone com 10 ou 11 digitos.
- Considera `IBIRITE` e `IBIRITE` com acento como morador local.
- Ignora linhas vazias.
- Salva em lotes para suportar milhares de registros.
- Mantem `linha_origem` para auditoria e reprocessamento.

## Score de confianca

- CPF valido: +40
- Telefone valido: +30
- Telefone com DDD 31: +20
- Cidade Ibirite: +10

## Colunas reconhecidas

Alguns exemplos ja suportados:

- Nome: `nome`, `nome_completo`, `nomeCompleto`, `nomeServidor`, `no_cidadao`, `p.nom_pessoa`
- CPF: `cpf`, `nu_cpf_cidadao`, `num_cpf_pessoa`, `p.num_cpf_pessoa`
- Telefone: `telefone`, `contatoCelular`, `nu_telefone_celular`, `num_tel_contato_1_fam`
- Cidade: `cidade`, `no_municipio_tb_cidadao`, `no_municipio_domicilio`
- Logradouro: `logradouro`, `ds_logradouro_tb_cidadao`, `d.nom_logradouro_fam`

## Validacao

```bash
npm run build
npm run lint
npm test
```
