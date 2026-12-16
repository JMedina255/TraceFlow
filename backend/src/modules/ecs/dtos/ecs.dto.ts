import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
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
