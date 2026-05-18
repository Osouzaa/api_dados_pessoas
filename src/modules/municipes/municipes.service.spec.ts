import { Test, TestingModule } from '@nestjs/testing';
import { MunicipesService } from './municipes.service';

describe('MunicipesService', () => {
  let service: MunicipesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [MunicipesService],
    }).compile();

    service = module.get<MunicipesService>(MunicipesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
