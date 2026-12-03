import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, it, expect } from 'vitest';
import { SaveDraftProgressDto } from '../src/modules/projects/dtos/project-setup.dto.js';

describe('QA-MVP-DEF-001 — Validación UUID en borrador de equipo', () => {
  const pipe = new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  });

  const metadata = {
    type: 'body' as const,
    metatype: SaveDraftProgressDto,
    data: '',
  };

  it('acepta UUIDs históricos (USR-001..USR-004) y UUIDv4 administrativos en teamDraft.assignments', async () => {
    const historicalAndAdminIds = [
      'a0000001-0000-0000-0000-000000000001',
      'a0000001-0000-0000-0000-000000000002',
      'a0000001-0000-0000-0000-000000000003',
      'a0000001-0000-0000-0000-000000000004',
      '3491daff-202c-4457-9816-693de42261d0',
    ];

    const dto = await pipe.transform(
      {
        teamDraft: {
          snapshotId: null,
          planningRevisionId: null,
          baseVersion: 0,
          expectedRevision: null,
          assignments: historicalAndAdminIds.map((userId) => ({
            userId,
            roleCodes: ['PU-06'],
            functionalTitle: 'Integrante',
            responsibilityIds: [],
            customResponsibility: '',
            activityCodes: [],
            deliverableLinks: [],
          })),
          invitations: [],
        },
      },
      metadata,
    );

    expect(dto.teamDraft?.assignments.map((a: { userId: string }) => a.userId)).toEqual(
      historicalAndAdminIds,
    );
  });

  it('rechaza códigos institucionales USR-XXX e identificadores no UUID sin debilitar validación', async () => {
    for (const invalidUserId of ['USR-001', 'USR-014', 'not-a-uuid', '', 'a0000001-0000-0000-0000-00000000000g']) {
      await expect(
        pipe.transform(
          {
            teamDraft: {
              snapshotId: null,
              planningRevisionId: null,
              baseVersion: 0,
              expectedRevision: null,
              assignments: [
                {
                  userId: invalidUserId,
                  roleCodes: ['PU-06'],
                  responsibilityIds: [],
                  activityCodes: [],
                  deliverableLinks: [],
                },
              ],
              invitations: [],
            },
          },
          metadata,
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
  });
});
