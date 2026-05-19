import { Controller, Get, Param, Query } from '@nestjs/common';

import { DashboardService } from './dashboard.service';

@Controller('api/dashboard')
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get('resumo')
  getResumo(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getResumo(query);
  }

  @Get('classificacao-telefone')
  getClassificacaoTelefone(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getClassificacaoTelefone(query);
  }

  @Get('qtd-bases-telefone')
  getQtdBasesTelefone(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getQtdBasesTelefone(query);
  }

  @Get('bairros')
  getBairros(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getBairros(query);
  }

  @Get('faixa-etaria')
  getFaixaEtaria(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getFaixaEtaria(query);
  }

  @Get('campanha')
  getCampanha(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getCampanha(query);
  }

  @Get('enderecos')
  getEnderecos(@Query() query: Record<string, string | undefined>) {
    return this.dashboardService.getEnderecos(query);
  }

  @Get('municipes/:cpf')
  getMunicipe(@Param('cpf') cpf: string) {
    return this.dashboardService.getMunicipe(cpf);
  }

  @Get('municipes/:cpf/telefones')
  getTelefones(@Param('cpf') cpf: string) {
    return this.dashboardService.getTelefones(cpf);
  }

  @Get('municipes/:cpf/enderecos')
  getEnderecosMunicipe(@Param('cpf') cpf: string) {
    return this.dashboardService.getEnderecosMunicipe(cpf);
  }
}
