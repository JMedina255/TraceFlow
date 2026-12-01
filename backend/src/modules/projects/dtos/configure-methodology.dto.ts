/**
 * ============================================================================
 * TRACEFLOW SCM — DTO DE CONFIGURACIÓN Y APLICACIÓN DE METODOLOGÍA
 * Archivo: backend/src/modules/projects/dtos/configure-methodology.dto.ts
 *
 * Mantiene total compatibilidad con llamadas históricas de H03 mientras
 * soporta la configuración enriquecida y parametrización de MIMCP (H02-B1.4).
 * ============================================================================
 */
import { IsOptional, IsInt, Min, Max, IsIn, IsObject, IsString } from 'class-validator';

export class ConfigureMethodologyDto {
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
  @IsString()
  activePhaseCode?: string;

  @IsOptional()
  @IsObject()
  configurationParams?: Record<string, any>;

  @IsOptional()
  @IsObject()
  customParameters?: Record<string, any>;
}
