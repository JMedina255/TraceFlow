import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { Priority } from '../../../common/types/index.js';

export class ReviewRfcDto {
  @IsIn(['ADMIT', 'OBSERVE', 'DISMISS'], {
    message: 'La decisión de revisión CU-05 debe ser ADMIT, OBSERVE o DISMISS.',
  })
  decision!: 'ADMIT' | 'OBSERVE' | 'DISMISS';

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  notes?: string;
}

export class ResubmitRfcDto {
  @IsOptional()
  @IsIn(['RESUBMIT', 'WITHDRAW'])
  action?: 'RESUBMIT' | 'WITHDRAW';

  @IsOptional()
  @IsString()
  @MinLength(10, { message: 'El título debe tener al menos 10 caracteres.' })
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(20, { message: 'La descripción debe tener al menos 20 caracteres.' })
  description?: string;

  @IsOptional()
  @IsString()
  @MinLength(20, { message: 'La justificación debe tener al menos 20 caracteres.' })
  justification?: string;

  @IsOptional()
  @IsIn(['BAJA', 'MEDIA', 'ALTA', 'CRITICA'])
  priority?: Priority;

  @IsOptional()
  @IsString()
  targetEcsId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1500)
  notes?: string;
}

export class CreateImpactAssessmentDto {
  @IsIn(['CAMBIO_MENOR', 'CAMBIO_MAYOR'], {
    message: 'La clasificación debe ser CAMBIO_MENOR o CAMBIO_MAYOR.',
  })
  classification!: 'CAMBIO_MENOR' | 'CAMBIO_MAYOR';

  @IsString()
  @IsNotEmpty({ message: 'El análisis de impacto arquitectónico es obligatorio.' })
  @MinLength(20, { message: 'El análisis técnico debe tener al menos 20 caracteres.' })
  architectureImpact!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  dependenciesImpact?: string;

  @IsArray({ message: 'Debe indicar al menos un ECS afectado.' })
  @ArrayMinSize(1, { message: 'Debe seleccionar al menos un ECS afectado.' })
  @IsString({ each: true })
  affectedEcsIds!: string[];

  @IsInt()
  @Min(1, { message: 'El esfuerzo estimado debe ser mayor o igual a 1 hora.' })
  effortHours!: number;

  @IsNumber()
  @Min(0, { message: 'El costo estimado no puede ser negativo.' })
  estimatedCost!: number;

  @IsInt()
  @Min(1, { message: 'Los días estimados deben ser mayores o iguales a 1.' })
  estimatedDays!: number;

  @IsIn(['BAJO', 'MEDIO', 'ALTO'], {
    message: 'El nivel de riesgo técnico debe ser BAJO, MEDIO o ALTO.',
  })
  technicalRisk!: 'BAJO' | 'MEDIO' | 'ALTO';

  @IsOptional()
  @IsBoolean()
  scopeAffected?: boolean;

  @IsOptional()
  @IsBoolean()
  scheduleAffected?: boolean;

  @IsOptional()
  @IsBoolean()
  costAffected?: boolean;
}

export class MinorAuthorizationDto {
  @IsIn(['APROBADO', 'RECHAZADO', 'REESCALADO_CCB'], {
    message: 'La decisión de doble llave debe ser APROBADO, RECHAZADO o REESCALADO_CCB.',
  })
  decision!: 'APROBADO' | 'RECHAZADO' | 'REESCALADO_CCB';

  @IsString()
  @IsNotEmpty({ message: 'La justificación de la decisión es obligatoria.' })
  @MinLength(10, { message: 'La justificación debe tener al menos 10 caracteres.' })
  @MaxLength(1500)
  justification!: string;
}

export class CastCcbVoteDto {
  @IsIn(['APROBAR', 'RECHAZAR', 'ABSTENERSE'], {
    message: 'El sentido del voto CCB debe ser APROBAR, RECHAZAR o ABSTENERSE.',
  })
  decision!: 'APROBAR' | 'RECHAZAR' | 'ABSTENERSE';

  @IsString()
  @IsNotEmpty({ message: 'La fundamentación del voto es obligatoria.' })
  @MinLength(10, { message: 'La fundamentación debe tener al menos 10 caracteres.' })
  @MaxLength(1500)
  justification!: string;
}

export class ResolveCcbDto {
  @IsIn(['AUTORIZADA', 'RECHAZADA'], {
    message: 'La resolución oficial del CCB debe ser AUTORIZADA o RECHAZADA.',
  })
  decision!: 'AUTORIZADA' | 'RECHAZADA';

  @IsString()
  @IsNotEmpty({ message: 'Las observaciones de resolución son obligatorias.' })
  @MinLength(10, { message: 'Las observaciones deben tener al menos 10 caracteres.' })
  @MaxLength(2000)
  observations!: string;
}
