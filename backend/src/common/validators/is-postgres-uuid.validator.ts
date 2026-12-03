import { ValidateBy, buildMessage, type ValidationOptions } from 'class-validator';

const POSTGRES_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const IS_POSTGRES_UUID = 'isPostgresUuid';

/**
 * Valida cadenas UUID en formato canónico 8-4-4-4-12 aceptado por PostgreSQL,
 * incluyendo UUIDv4 y semillas deterministas históricas (e.g. USR-001..USR-004).
 */
export function isPostgresUuid(value: unknown): value is string {
  return typeof value === 'string' && POSTGRES_UUID_REGEX.test(value);
}

export function IsPostgresUuid(validationOptions?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: IS_POSTGRES_UUID,
      validator: {
        validate: (value: unknown) => isPostgresUuid(value),
        defaultMessage: buildMessage(
          (eachPrefix) => `${eachPrefix}$property must be a UUID`,
          validationOptions,
        ),
      },
    },
    validationOptions,
  );
}
