import { Module, forwardRef } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { UsersModule } from '../users/users.module.js';
import { ProjectsController } from './projects.controller.js';
import { MethodologiesController } from './mimcp/controllers/methodologies.controller.js';
import { ProjectsService } from './projects.service.js';
import { ProjectsRepository } from './projects.repository.js';
import { ProjectPlanningService } from './project-planning.service.js';
import { ProjectPlanningRepository } from './project-planning.repository.js';
import { MethodologyCatalogService } from './mimcp/catalog/methodology-catalog.service.js';
import { ProjectPlanGeneratorService } from './mimcp/generator/project-plan-generator.service.js';
import { MethodologyPersistenceRepository } from './mimcp/persistence/methodology-persistence.repository.js';

@Module({
  imports: [
    DatabaseModule,
    forwardRef(() => AuthModule),
    AuditModule,
    forwardRef(() => OrganizationsModule),
    UsersModule,
  ],
  controllers: [ProjectsController, MethodologiesController],
  providers: [
    ProjectsService,
    ProjectsRepository,
    ProjectPlanningService,
    ProjectPlanningRepository,
    MethodologyCatalogService,
    ProjectPlanGeneratorService,
    MethodologyPersistenceRepository,
  ],
  exports: [
    ProjectsService,
    ProjectsRepository,
    ProjectPlanningService,
    ProjectPlanningRepository,
    MethodologyCatalogService,
    ProjectPlanGeneratorService,
    MethodologyPersistenceRepository,
  ],
})
export class ProjectsModule {}
