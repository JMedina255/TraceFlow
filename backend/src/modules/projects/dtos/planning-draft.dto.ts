import { Type } from 'class-transformer';
import {
  ArrayUnique, IsArray, IsInt, IsObject, IsString, IsUUID, Length, Matches, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import type { ProposedActivity } from '../planning/shared/schedule.js';

class ProposedActivityDto implements ProposedActivity {
  @IsString()
  @Length(1, 100)
  code!: string;

  @IsString()
  @Length(1, 250)
  @Matches(/\S/)
  name!: string;

  @IsString()
  @Length(1, 100)
  phaseCode!: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 100)
  parentCode?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Length(1, 100)
  deliverableCode?: string;

  @IsInt()
  requestedStart!: number;

  @IsInt()
  @Min(1)
  duration!: number;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  dependencies!: string[];
}

export class SavePlanningDraftDto {
  @IsUUID()
  snapshotId!: string;

  @IsInt()
  @Min(0)
  baseVersion!: number;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  expectedRevision!: string | null;

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ProposedActivityDto)
  activities!: ProposedActivityDto[];
}

export class ConfirmPlanningDto {
  @IsUUID()
  snapshotId!: string;

  @IsUUID()
  draftRevision!: string;
}
