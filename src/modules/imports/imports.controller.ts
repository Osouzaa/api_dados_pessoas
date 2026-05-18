import {
  BadRequestException,
  Body,
  Controller,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

import { ImportsService } from './imports.service';

@Controller('imports')
export class ImportsController {
  constructor(private readonly importsService: ImportsService) {}

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: {
        fileSize: 50 * 1024 * 1024,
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
  ) {
    if (!file) {
      throw new BadRequestException('Arquivo de importacao nao informado.');
    }

    if (!origem?.trim()) {
      throw new BadRequestException('Origem da importacao nao informada.');
    }

    return this.importsService.importFile(file, origem);
  }
}
