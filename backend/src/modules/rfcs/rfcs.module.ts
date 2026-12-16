import { Module, forwardRef } from '@nestjs/common';
import { RfcsController } from './rfcs.controller.js';
import { RfcsService } from './rfcs.service.js';
import { RfcsRepository } from './rfcs.repository.js';
import { ProjectsModule } from '../projects/projects.module.js';
import { OrganizationsModule } from '../organizations/organizations.module.js';
import { GitHubModule } from '../github/github.module.js';

@Module({
  imports: [ProjectsModule, forwardRef(() => OrganizationsModule), forwardRef(() => GitHubModule)],
  controllers: [RfcsController],
  providers: [RfcsService, RfcsRepository],
  exports: [RfcsService, RfcsRepository],
})
export class RfcsModule {}
