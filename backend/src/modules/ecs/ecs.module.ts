import { Module, forwardRef } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { GitHubModule } from '../github/github.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { UsersModule } from '../users/users.module.js';
import { BaselinesController, EcsController } from './ecs.controller.js';
import { EcsRepository } from './ecs.repository.js';
import { EcsService } from './ecs.service.js';

@Module({
  imports: [
    DatabaseModule,
    AuditModule,
    forwardRef(() => AuthModule),
    forwardRef(() => OrganizationsModule),
    forwardRef(() => ProjectsModule),
    forwardRef(() => UsersModule),
    forwardRef(() => GitHubModule),
  ],
  controllers: [EcsController, BaselinesController],
  providers: [EcsRepository, EcsService],
  exports: [EcsRepository, EcsService],
})
export class EcsModule {}
