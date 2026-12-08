import {
  ConsultationIdSchema,
  type ConsultationStatusResponse,
  type CreateConsultationResponse,
} from '@teleconsulta/contracts';
import type { FastifyInstance } from 'fastify';
import type { ConsultationStore } from '../rooms/consultation-store';

export interface ConsultationRoutesOptions {
  store: ConsultationStore;
}

export async function consultationRoutes(
  app: FastifyInstance,
  { store }: ConsultationRoutesOptions,
): Promise<void> {
  // The doctor creates a consultation and keeps the doctor key in the tab.
  app.post('/consultations', async (_request, reply) => {
    const result = store.create();
    if (!result.ok) {
      app.log.warn('consultation capacity reached');
      return reply.code(503).send({ error: 'capacity' });
    }
    const body: CreateConsultationResponse = {
      consultationId: result.consultationId,
      doctorKey: result.doctorKey,
    };
    return reply.code(201).send(body);
  });

  // The patient's page checks the link before joining. An invalid id is a
  // plain 404: the response never says which ids exist beyond this one.
  app.get<{ Params: { id: string } }>(
    '/consultations/:id',
    async (request, reply) => {
      const id = ConsultationIdSchema.safeParse(request.params.id);
      if (!id.success || !store.exists(id.data)) {
        return reply.code(404).send({ error: 'not-found' });
      }
      const body: ConsultationStatusResponse = {
        consultationId: id.data,
        status: 'open',
      };
      return body;
    },
  );
}
