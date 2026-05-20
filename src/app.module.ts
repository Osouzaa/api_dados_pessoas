import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

import { DashboardModule } from './modules/dashboard/dashboard.module';
import { ImportsModule } from './modules/imports/imports.module';
import { MunicipesModule } from './modules/municipes/municipes.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env'],
    }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'mssql',
        host: configService.get<string>('DB_HOST', 'localhost'),
        port: Number(configService.get<string>('DB_PORT', '1433')),
        username: configService.get<string>('DB_USERNAME', 'sa'),
        password: configService.get<string>('DB_PASSWORD', ''),
        database: configService.get<string>(
          'DB_DATABASE',
          'pmi_gestao_pessoas',
        ),
        autoLoadEntities: true,
        synchronize: false,
        logging: configService.get<string>('DB_LOGGING', 'false') === 'true',
        connectionTimeout: Number(
          configService.get<string>('DB_CONNECTION_TIMEOUT_MS', '30000'),
        ),
        requestTimeout: Number(
          configService.get<string>('DB_REQUEST_TIMEOUT_MS', '300000'),
        ),
        pool: {
          max: Number(configService.get<string>('DB_POOL_MAX', '10')),
          min: Number(configService.get<string>('DB_POOL_MIN', '0')),
        },
        options: {
          encrypt: configService.get<string>('DB_ENCRYPT', 'false') === 'true',
          trustServerCertificate:
            configService.get<string>('DB_TRUST_SERVER_CERTIFICATE', 'true') ===
            'true',
        },
      }),
    }),
    DashboardModule,
    ImportsModule,
    MunicipesModule,
  ],
  controllers: [],
  providers: [],
})
export class AppModule {}
