import { Type } from 'class-transformer';
import {
  ArrayUnique, IsArray, IsBoolean, IsIn, IsInt, IsObject, IsString, IsUUID,
  Length, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import type {
  DeliverableConfigOrigin,
  DeliverableConfigRequirement,
  DeliverableEcsLinkMode,
} from '../deliverables/validate-deliverables.js';

const ORIGINS: DeliverableConfigOrigin[] = ['SNAPSHOT_PROPOSAL', 'OFFICIAL_MATCHED', 'OFFICIAL_ONLY', 'CUSTOM'];
const REQUIREMENTS: DeliverableConfigRequirement[] = [
  'MANDATORY_GATE',
  'MANDATORY_BASELINE',
  'OPTIONAL',
  'UNCLASSIFIED_OFFICIAL',
];
const ECS_MODES: DeliverableEcsLinkMode[] = ['NONE', 'SUGGESTED', 'OFFICIAL', 'NEW_CANDIDATE'];

export class DeliverableConfigItemDto {
  @IsString()
  @Length(1, 180)
  key!: string;

  @IsString()
  @Length(1, 100)
  code!: string;

  @IsString()
  @Length(1, 250)
  name!: string;

  @IsString()
  @MaxLength(2000)
  description!: string;

  @IsIn(ORIGINS)
  origin!: DeliverableConfigOrigin;

  @IsIn(REQUIREMENTS)
  requirement!: DeliverableConfigRequirement;

  @IsBoolean()
  isMandatory!: boolean;

  @IsString()
  @Length(1, 80)
  ecsType!: string;

  @IsString()
  @MaxLength(100)
  phaseCode!: string;

  @IsString()
  @MaxLength(32)
  dueDate!: string;

  @IsString()
  @MaxLength(500)
  suggestedPath!: string;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  milestoneCodes!: string[];

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  activityCodes!: string[];

  @IsString()
  @MaxLength(64)
  accountableUserId!: string;

  @IsString()
  @MaxLength(64)
  responsibleUserId!: string;

  @IsIn(ECS_MODES)
  ecsMode!: DeliverableEcsLinkMode;

  @IsString()
  @MaxLength(100)
  ecsCode!: string;

  @IsString()
  @MaxLength(250)
  ecsName!: string;

  @IsString()
  @MaxLength(80)
  ecsItemType!: string;

  @IsString()
  @MaxLength(500)
  ecsPath!: string;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  officialEcsId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  officialDeliverableId!: string | null;
}

export class SaveDeliverablesDraftDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  planningRevisionId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  teamRevisionId!: string | null;

  @IsInt()
  @Min(0)
  baseVersion!: number;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  expectedRevision!: string | null;

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DeliverableConfigItemDto)
  items!: DeliverableConfigItemDto[];
}

export class ConfirmDeliverablesDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  planningRevisionId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  teamRevisionId!: string | null;

  @IsUUID()
  draftRevision!: string;
}
