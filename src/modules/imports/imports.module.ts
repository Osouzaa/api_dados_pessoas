import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { MunicipeImportacao } from '../../db/entities/Municipe/municipe-importacao.entity';
import { ImportsController } from './imports.controller';
import { ImportsService } from './imports.service';

@Module({
  imports: [TypeOrmModule.forFeature([MunicipeImportacao])],
  controllers: [ImportsController],
  providers: [ImportsService],
})
export class ImportsModule {}
