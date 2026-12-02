import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import {
  GIT_STRATEGY_CONTRACTS,
  PROPOSED_BRANCH_PURPOSES,
  type GitStrategyCode,
  type ProposedBranchPurpose,
} from '../github-config-context.js';

const STRATEGY_CODES = Object.keys(GIT_STRATEGY_CONTRACTS) as GitStrategyCode[];

export class GitConfigProposedBranchDto {
  @IsString()
  @Length(1, 100)
  name!: string;

  @IsIn(PROPOSED_BRANCH_PURPOSES)
  purpose!: ProposedBranchPurpose;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  baseBranch?: string;

  @IsOptional()
  @IsBoolean()
  protected?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(250)
  ecsPathPrefix?: string;
}

export class SaveGitConfigDraftDto {
  @IsInt()
  @Min(1)
  installationId!: number;

  @IsInt()
  @Min(1)
  repoId!: number;

  @IsString()
  @Length(1, 100)
  repoOwner!: string;

  @IsString()
  @Length(1, 100)
  repoName!: string;

  @IsIn(STRATEGY_CODES)
  strategy!: GitStrategyCode;

  @IsString()
  @Length(1, 100)
  primaryBranch!: string;

  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => GitConfigProposedBranchDto)
  proposedBranches!: GitConfigProposedBranchDto[];

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  deliverablesRevisionId!: string | null;

  @IsInt()
  @Min(0)
  baseVersion!: number;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  expectedRevision!: string | null;
}

export class ConfirmGitConfigDto {
  @IsUUID()
  draftRevision!: string;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  snapshotId!: string | null;

  @ValidateIf((_, value) => value !== null)
  @IsUUID()
  deliverablesRevisionId!: string | null;
}
