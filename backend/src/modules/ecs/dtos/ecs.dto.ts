import {
  ArrayMinSize,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export const ALLOWED_ECS_ITEM_TYPES = [
  'CODIGO_FUENTE',
  'DOCUMENTO_TECNICO',
  'ESQUEMA_BD',
  'SCRIPT_DESPLIEGUE',
  'SOURCE_CODE',
  'DOCUMENT',
  'DB_SCHEMA',
  'BUILD_SCRIPT',
] as const;

export const ALLOWED_ECS_LIBRARIES = ['TRABAJO', 'SOPORTE', 'MAESTRA'] as const;
export const ALLOWED_RESOURCE_KINDS = ['FILE', 'DIRECTORY'] as const;

export class CreateEcsDto {
  @IsString()
  @IsNotEmpty({ message: 'El código del ECS es obligatorio.' })
  @MinLength(3)
  @MaxLength(50)
  code!: string;

  @IsString()
  @IsNotEmpty({ message: 'El nombre del ECS es obligatorio.' })
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsString()
  @IsIn([...ALLOWED_ECS_ITEM_TYPES], { message: 'Tipo de ECS no permitido por el catálogo.' })
  itemType!: (typeof ALLOWED_ECS_ITEM_TYPES)[number];

  @IsOptional()
  @IsString()
  @IsIn([...ALLOWED_ECS_LIBRARIES], { message: 'Biblioteca SCM inválida (TRABAJO, SOPORTE, MAESTRA).' })
  currentLibrary?: (typeof ALLOWED_ECS_LIBRARIES)[number];

  @IsString()
  @IsNotEmpty({ message: 'La ruta de recurso en el repositorio es obligatoria.' })
  @MaxLength(255)
  filePath!: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetBranch?: string;

  @IsOptional()
  @IsString()
  @IsIn([...ALLOWED_RESOURCE_KINDS], { message: 'resourceKind debe ser FILE o DIRECTORY.' })
  resourceKind?: (typeof ALLOWED_RESOURCE_KINDS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  authorId?: string;
}

export class UpdateEcsDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(600)
  description?: string;

  @IsOptional()
  @IsString()
  @IsIn([...ALLOWED_ECS_ITEM_TYPES], { message: 'Tipo de ECS no permitido por el catálogo.' })
  itemType?: (typeof ALLOWED_ECS_ITEM_TYPES)[number];

  @IsOptional()
  @IsString()
  @MaxLength(255)
  filePath?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  targetBranch?: string;

  @IsOptional()
  @IsString()
  @IsIn([...ALLOWED_RESOURCE_KINDS], { message: 'resourceKind debe ser FILE o DIRECTORY.' })
  resourceKind?: (typeof ALLOWED_RESOURCE_KINDS)[number];

  @IsOptional()
  @IsString()
  @MaxLength(64)
  authorId?: string | null;

  // Campos explícitamente bloqueados ante edición directa (controlados por RFC/ECN):
  @IsOptional()
  @IsString()
  currentVersion?: string;

  @IsOptional()
  @IsString()
  currentLibrary?: string;
}

export class CreateBaselineDto {
  @IsString()
  @IsNotEmpty({ message: 'El código de la línea base es obligatorio.' })
  @MinLength(3)
  @MaxLength(30)
  code!: string;

  @IsString()
  @IsNotEmpty({ message: 'El nombre descriptivo de la línea base es obligatorio.' })
  @MinLength(3)
  @MaxLength(120)
  name!: string;

  @IsString()
  @IsNotEmpty({ message: 'La etiqueta de versión (RN-02) es obligatoria.' })
  @Matches(/^v?\d+\.\d+\.\d+$/, {
    message: 'La versión de línea base debe cumplir el formato mayor.menor.parche (ej. v1.0.0 o 1.0.0).',
  })
  @MaxLength(30)
  versionLabel!: string;

  @IsArray({ message: 'Debe seleccionar al menos una versión autorizada de ECS.' })
  @ArrayMinSize(1, { message: 'La línea base requiere al menos un ECS congelado.' })
  @IsUUID('4', { each: true, message: 'Cada versión ECS seleccionada debe ser un UUID válido.' })
  ecsVersionIds!: string[];
}

export class MarkBaselineObsoleteDto {
  @IsOptional()
  @IsString()
  @MinLength(5, { message: 'El motivo debe tener al menos 5 caracteres.' })
  @MaxLength(400)
  reason?: string;
}
