import { Module } from '@nestjs/common';
import { MunicipesService } from './municipes.service';

@Module({
  providers: [MunicipesService],
})
export class MunicipesModule {}
