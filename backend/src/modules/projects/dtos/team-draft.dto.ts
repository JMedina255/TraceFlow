import { Type } from 'class-transformer';
import {
  ArrayUnique, IsArray, IsIn, IsInt, IsObject, IsOptional, IsString, IsUUID,
  Length, Matches, MaxLength, Min, ValidateIf, ValidateNested,
} from 'class-validator';
import type { CanonicalRoleId } from '../../../common/types/index.js';
import { IsPostgresUuid } from '../../../common/validators/is-postgres-uuid.validator.js';
import type { RaciRoleType } from '../mimcp/contracts/methodology-template.contract.js';

const CANONICAL_CODES: CanonicalRoleId[] = [
  'PU-01', 'PU-02', 'PU-03', 'PU-04', 'PU-05', 'PU-06', 'PU-07', 'PU-08', 'PU-09',
];
const RACI_ROLES: RaciRoleType[] = ['RESPONSIBLE', 'ACCOUNTABLE', 'CONSULTED', 'INFORMED'];

export class DeliverableRaciLinkDto {
  @IsString()
  @Length(1, 100)
  deliverableCode!: string;

  @IsIn(RACI_ROLES)
  raciRole!: RaciRoleType;
}

export class TeamAssignmentItemDto {
  @IsPostgresUuid()
  userId!: string;

  @IsArray()
  @ArrayUnique()
  @IsIn(CANONICAL_CODES, { each: true })
  roleCodes!: CanonicalRoleId[];

  @IsOptional()
  @IsString()
  @MaxLength(100)
  functionalTitle?: string;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  responsibilityIds!: string[];

  @IsOptional()
  @IsString()
  @MaxLength(250)
  customResponsibility?: string;

  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  activityCodes!: string[];

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => DeliverableRaciLinkDto)
  deliverableLinks!: DeliverableRaciLinkDto[];
}

export class TeamInvitationItemDto {
  @IsIn(['EMAIL', 'GITHUB'])
  channel!: 'EMAIL' | 'GITHUB';

  @IsString()
  @Length(2, 255)
  @Matches(/\S/)
  recipient!: string;

  @IsIn(CANONICAL_CODES)
  intendedProfile!: CanonicalRoleId;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  functionalTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  notes?: string;
}

export class SaveTeamDraftDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  planningRevisionId!: string | null;

  @IsInt()
  @Min(0)
  baseVersion!: number;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  expectedRevision!: string | null;

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TeamAssignmentItemDto)
  assignments!: TeamAssignmentItemDto[];

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => TeamInvitationItemDto)
  invitations!: TeamInvitationItemDto[];
}

export class ConfirmTeamDto {
  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  planningRevisionId!: string | null;

  @IsUUID()
  draftRevision!: string;
}
