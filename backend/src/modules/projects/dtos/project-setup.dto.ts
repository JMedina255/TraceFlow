import { IsInt, Min, Max, IsOptional, IsObject, IsArray, Matches, ValidateIf, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import { AssignTeamRoleDto } from './assign-team-role.dto.js';
import { ConfigureMethodologyDto } from './configure-methodology.dto.js';
import { CreatePhaseDto } from './create-phase.dto.js';
import { CreateMilestoneDto } from './create-milestone.dto.js';
import { CreateDeliverableDto } from './create-deliverable.dto.js';
import { ConfirmPlanningDto, SavePlanningDraftDto } from './planning-draft.dto.js';
import { ConfirmTeamDto, SaveTeamDraftDto } from './team-draft.dto.js';
import { ConfirmDeliverablesDto, SaveDeliverablesDraftDto } from './deliverables-draft.dto.js';

export class SaveDraftProgressDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(5)
  wizardStep?: number;

  @IsOptional()
  @IsObject()
  draftPayload?: Record<string, any>;

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => SavePlanningDraftDto)
  planningDraft?: SavePlanningDraftDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => SaveTeamDraftDto)
  teamDraft?: SaveTeamDraftDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => SaveDeliverablesDraftDto)
  deliverablesDraft?: SaveDeliverablesDraftDto;
}

export class SaveStep4DeliverablesDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ConfirmDeliverablesDto)
  deliverablesConfirmation?: ConfirmDeliverablesDto;
}

export class SaveStep2TeamDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AssignTeamRoleDto)
  members?: AssignTeamRoleDto[];

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ConfirmTeamDto)
  teamConfirmation?: ConfirmTeamDto;
}

export class ConfirmMethodologySnapshotDto {
  @Matches(/^[a-f0-9]{64}$/)
  previewHash!: string;

  @ValidateIf((_, value) => value !== null)
  @IsInt()
  @Min(1)
  baseSnapshotVersion!: number | null;
}

export class SaveStep3MethodologyDto {
  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ConfigureMethodologyDto)
  methodology?: ConfigureMethodologyDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ConfirmPlanningDto)
  planningConfirmation?: ConfirmPlanningDto;

  @ValidateIf((_, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => ConfirmMethodologySnapshotDto)
  confirmation?: ConfirmMethodologySnapshotDto;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePhaseDto)
  phases?: CreatePhaseDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateMilestoneDto)
  milestones?: CreateMilestoneDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateDeliverableDto)
  deliverables?: CreateDeliverableDto[];
}
