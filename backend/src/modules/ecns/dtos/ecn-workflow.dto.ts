import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class IssueEcnDto {
  @IsString()
  @IsNotEmpty({ message: 'La referencia de RFC es obligatoria.' })
  rfcId!: string;

  @IsString()
  @IsNotEmpty({ message: 'Debe asignar un desarrollador PU-06 responsable.' })
  assignedDeveloperId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  instructions?: string;
}

export class CheckOutEcnDto {
  @IsString()
  @MinLength(3, { message: 'La ruta de biblioteca de trabajo debe tener al menos 3 caracteres.' })
  @MaxLength(255)
  workLibraryPath!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetBranch?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  notes?: string;
}

export class SubmitImplementationDto {
  @IsString()
  @MinLength(10, { message: 'El resumen técnico de implementación requiere al menos 10 caracteres.' })
  @MaxLength(1500)
  summary!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{7,40}$/i, { message: 'El SHA de commit debe tener entre 7 y 40 caracteres hexadecimales.' })
  commitSha?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  branchName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  unitTestsSummary?: string;
}

export class SubmitQaDto {
  @IsIn(['CONFORME', 'NO_CONFORME'], { message: 'Resultado QA inválido (CONFORME | NO_CONFORME).' })
  result!: 'CONFORME' | 'NO_CONFORME';

  @IsString()
  @MinLength(10, { message: 'El resumen de pruebas QA requiere al menos 10 caracteres.' })
  @MaxLength(1500)
  testSuiteSummary!: string;

  @IsOptional()
  @IsBoolean()
  returnToDev?: boolean;
}

export class SubmitUatDto {
  @IsIn(['ACEPTADO', 'RECHAZADO'], { message: 'Resultado UAT inválido (ACEPTADO | RECHAZADO).' })
  result!: 'ACEPTADO' | 'RECHAZADO';

  @IsString()
  @MinLength(10, { message: 'Las observaciones UAT requieren al menos 10 caracteres.' })
  @MaxLength(1500)
  observations!: string;

  @IsOptional()
  @IsBoolean()
  returnToDev?: boolean;
}

export class CheckInEcnDto {
  @IsString()
  @Matches(/^\d+\.\d+\.\d+$/, { message: 'La versión debe cumplir formato SemVer X.Y.Z (RN-02).' })
  versionNumber!: string;

  @IsString()
  @MinLength(10, { message: 'El mensaje de Check-In requiere al menos 10 caracteres.' })
  @MaxLength(500)
  commitMessage!: string;

  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/i, { message: 'El checksum SHA-256 debe tener exactamente 64 caracteres hexadecimales.' })
  sha256Checksum?: string;

  @IsOptional()
  @IsString()
  @MaxLength(255)
  storagePath?: string;
}

export class RollbackEcnDto {
  @IsString()
  @MinLength(10, { message: 'La justificación de rollback/cancelación requiere al menos 10 caracteres.' })
  @MaxLength(1000)
  reason!: string;

  @IsOptional()
  @IsIn(['MAESTRA', 'SOPORTE'])
  restoreLibrary?: 'MAESTRA' | 'SOPORTE';
}
