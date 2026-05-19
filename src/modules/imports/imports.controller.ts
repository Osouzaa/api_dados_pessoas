import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { extname, join } from 'path';

import { ImportsService } from './imports.service';

const UPLOAD_TEMP_DIR = join(process.cwd(), '.temp', 'imports');

type TipoImportacao = 'COMPLETA' | 'INCREMENTAL';

@Controller()
export class ImportsController {
  constructor(private readonly importsService: ImportsService) {}

  @Post(['imports/upload', 'api/municipes/importacao'])
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: (_request, _file, callback) => {
          if (!existsSync(UPLOAD_TEMP_DIR)) {
            mkdirSync(UPLOAD_TEMP_DIR, { recursive: true });
          }

          callback(null, UPLOAD_TEMP_DIR);
        },
        filename: (_request, file, callback) => {
          const extension = extname(file.originalname).toLowerCase();
          callback(null, `${Date.now()}-${randomUUID()}${extension}`);
        },
      }),
      limits: {
        fileSize: 300 * 1024 * 1024,
      },
      fileFilter: (_request, file, callback) => {
        const allowedExtensions = /\.(csv|xls|xlsx)$/i;

        if (!allowedExtensions.test(file.originalname)) {
          callback(
            new BadRequestException('Envie um arquivo Excel ou CSV valido.'),
            false,
          );
          return;
        }

        callback(null, true);
      },
    }),
  )
  upload(
    @UploadedFile() file: Express.Multer.File,
    @Body('origem') origem?: string,
    @Body('tipo_importacao') tipoImportacao?: TipoImportacao,
    @Body('usuario_upload') usuarioUpload?: string,
  ) {
    if (!file) {
      throw new BadRequestException('Arquivo de importacao nao informado.');
    }

    if (!origem?.trim()) {
      throw new BadRequestException('Origem da importacao nao informada.');
    }

    return this.importsService.importFile(file, {
      origem,
      tipoImportacao: tipoImportacao ?? 'COMPLETA',
      usuarioUpload: usuarioUpload ?? 'SISTEMA',
    });
  }

  @Get('api/municipes/importacao/lotes')
  listLotes() {
    return this.importsService.listLotes();
  }

  @Get('api/municipes/importacao/lotes/:id_lote')
  getLote(@Param('id_lote') idLote: string) {
    return this.importsService.getLote(idLote);
  }

  @Post('api/municipes/importacao/lotes/:id_lote/reprocessar')
  reprocessarLote(@Param('id_lote') idLote: string) {
    return this.importsService.reprocessarLote(idLote);
  }

  @Post('api/municipes/consolidacao/reprocessar-tudo')
  reprocessarTudo() {
    return this.importsService.reprocessarTudo();
  }
}
