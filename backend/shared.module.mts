import { Module } from '@nestjs/common';
import { Pool } from 'pg';
import { ProjectsController, AuthController } from './controllers.mjs';
import { ProjectService } from './project.service.mjs';
import { SessionService, OriginGuard, AccountGuard } from './session.mjs';
@Module({
  controllers: [AuthController, ProjectsController],
  providers: [
    SessionService,
    OriginGuard,
    AccountGuard,
    ProjectService,
    {
      provide: Pool,
      useFactory: () => {
        const env = process.env;
        const pool = new Pool({
          connectionString: env.DATABASE_URL,
          max: 10,
          connectionTimeoutMillis: 5000,
          statement_timeout: 5000,
        });
        pool.on('error', (error) =>
          console.error('Database connection error', 'code' in error ? error.code : error.name),
        );
        return pool;
      },
    },
  ],
})
export class SharedModule {}
