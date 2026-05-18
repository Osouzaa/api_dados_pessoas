import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { MunicipeImportacao } from '../../db/entities/Municipe/municipe-importacao.entity';
import { ImportsService } from './imports.service';

describe('ImportsService', () => {
  let service: ImportsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ImportsService,
        {
          provide: getRepositoryToken(MunicipeImportacao),
          useValue: {
            create: jest.fn((value: MunicipeImportacao) => value),
            save: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<ImportsService>(ImportsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
