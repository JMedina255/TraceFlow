import { Module, forwardRef } from '@nestjs/common';
import { GitHubModule } from '../github/github.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { RfcsModule } from '../rfcs/rfcs.module.js';
import { EcnsController } from './ecns.controller.js';
import { EcnsRepository } from './ecns.repository.js';
import { EcnsService } from './ecns.service.js';

@Module({
  imports: [
    ProjectsModule,
    RfcsModule,
    forwardRef(() => OrganizationsModule),
    forwardRef(() => GitHubModule),
  ],
  controllers: [EcnsController],
  providers: [EcnsService, EcnsRepository],
  exports: [EcnsService, EcnsRepository],
})
export class EcnsModule {}
