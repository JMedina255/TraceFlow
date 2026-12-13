import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class RegisterGitHubInstallationDto {
  @Type(() => Number)
  @IsInt({ message: 'installationId debe ser un entero positivo válido.' })
  @Min(1, { message: 'installationId debe ser mayor a 0.' })
  installationId!: number;

  @IsOptional()
  @IsString({ message: 'expectedAccountLogin debe ser una cadena de texto.' })
  @MaxLength(100, { message: 'expectedAccountLogin no puede exceder 100 caracteres.' })
  expectedAccountLogin?: string;
}
