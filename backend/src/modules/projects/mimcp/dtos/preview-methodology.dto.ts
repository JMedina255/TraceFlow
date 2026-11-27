/**
 * ============================================================================
 * TRACEFLOW SCM — MIMCP: DTO DE PREVISUALIZACIÓN METODOLÓGICA
 * Archivo: backend/src/modules/projects/mimcp/dtos/preview-methodology.dto.ts
 *
 * Valida los parámetros de entrada para la generación en memoria sin efectos
 * secundarios del plan metodológico propuesto.
 * ============================================================================
 */
import { IsOptional, IsInt, Min, Max, IsIn, IsObject, IsString } from 'class-validator';

export class PreviewMethodologyDto {
  @IsOptional()
  @IsIn(['SCRUM', 'KANBAN', 'CASCADA', 'HIBRIDA', 'UPT_ACADEMICA'], {
    message: 'El tipo de metodología debe ser SCRUM, KANBAN, CASCADA, HIBRIDA o UPT_ACADEMICA.',
  })
  methodologyType?: 'SCRUM' | 'KANBAN' | 'CASCADA' | 'HIBRIDA' | 'UPT_ACADEMICA';

  @IsOptional()
  @IsString({ message: 'El templateId debe ser una cadena de texto.' })
  templateId?: string;

  @IsOptional()
  @IsString({ message: 'El templateCode debe ser una cadena de texto.' })
  templateCode?: string;

  @IsOptional()
  @IsString({ message: 'La fecha de inicio debe tener formato YYYY-MM-DD.' })
  startDate?: string;

  @IsOptional()
  @IsInt({ message: 'La duración total en días debe ser un número entero.' })
  @Min(1, { message: 'La duración mínima es de 1 día.' })
  totalDurationDays?: number;

  @IsOptional()
  @IsInt({ message: 'La duración de sprints en semanas debe ser un número entero.' })
  @Min(1, { message: 'La duración mínima de sprint es de 1 semana.' })
  @Max(8, { message: 'La duración máxima de sprint es de 8 semanas.' })
  sprintDurationWeeks?: number;

  @IsOptional()
  @IsInt({ message: 'La duración de iteraciones en semanas debe ser un número entero.' })
  @Min(1, { message: 'La duración mínima de iteración es de 1 semana.' })
  @Max(8, { message: 'La duración máxima de iteración es de 8 semanas.' })
  iterationDurationWeeks?: number;

  @IsOptional()
  @IsInt({ message: 'El número estimado de ciclos debe ser un entero positivo.' })
  @Min(1, { message: 'Debe haber al menos 1 ciclo estimado.' })
  totalCyclesEstimated?: number;

  @IsOptional()
  @IsInt({ message: 'El límite WIP por desarrollador debe ser un entero positivo.' })
  @Min(1, { message: 'El límite WIP mínimo es 1.' })
  wipLimitPerDeveloper?: number;

  @IsOptional()
  @IsInt({ message: 'El tamaño de equipo estimado debe ser un entero positivo.' })
  @Min(1, { message: 'El equipo estimado debe ser al menos 1.' })
  estimatedTeamSize?: number;

  @IsOptional()
  @IsObject({ message: 'Los parámetros personalizados deben ser un objeto clave-valor.' })
  customParameters?: Record<string, any>;

  @IsOptional()
  @IsObject({ message: 'Los parámetros de configuración deben ser un objeto clave-valor.' })
  configurationParams?: Record<string, any>;
}
