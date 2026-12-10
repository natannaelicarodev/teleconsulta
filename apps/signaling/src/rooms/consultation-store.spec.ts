import {
  ConsultationStore,
  EMPTY_CONSULTATION_TTL_MS,
  MAX_CONSULTATIONS,
  PATIENT_SEAT_RESERVATION_MS,
  UNUSED_CONSULTATION_TTL_MS,
  type Clock,
} from './consultation-store';

class FakeClock implements Clock {
  time = 1_000_000;
  now(): number {
    return this.time;
  }
  advance(ms: number): void {
    this.time += ms;
  }
}

function setup() {
  const clock = new FakeClock();
  const store = new ConsultationStore(clock);
  const created = store.create();
  if (!created.ok) {
    throw new Error('could not create a consultation');
  }
  return { clock, store, ...created };
}

function patientToken(
  result: ReturnType<ConsultationStore['joinPatient']>,
): string {
  if (!result.ok) {
    throw new Error(`patient join failed: ${result.error}`);
  }
  return result.participantToken;
}

describe('ConsultationStore', () => {
  describe('create', () => {
    it('creates a consultation with a doctor key', () => {
      const { store, consultationId, doctorKey } = setup();
      expect(store.exists(consultationId)).toBe(true);
      expect(doctorKey).toHaveLength(43);
    });
  });

  describe('doctor', () => {
    it('joins with the doctor key', () => {
      const { store, consultationId, doctorKey } = setup();
      expect(store.joinDoctor(consultationId, doctorKey, 'd1')).toEqual({
        ok: true,
        replacedConnectionId: null,
        patient: null,
        patientConnectionId: null,
      });
    });

    it('is refused with a wrong key, or a key of another length', () => {
      const { store, consultationId } = setup();
      const other = setup();
      expect(store.joinDoctor(consultationId, other.doctorKey, 'd1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
      expect(store.joinDoctor(consultationId, 'short', 'd1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
    });

    it('gets not-found for an unknown consultation', () => {
      const { store, doctorKey } = setup();
      expect(
        store.joinDoctor(
          '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e',
          doctorKey,
          'd1',
        ),
      ).toEqual({ ok: false, error: 'not-found' });
    });

    it('replaces their previous connection (page reload)', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const result = store.joinDoctor(consultationId, doctorKey, 'd2');
      expect(result).toMatchObject({ ok: true, replacedConnectionId: 'd1' });
      // The replaced connection is unbound: closing it reports nothing.
      expect(store.disconnect('d1')).toBeNull();
    });

    it('sees a connected patient when joining late, but not one who is away', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinPatient(consultationId, 'Maria', undefined, 'p1');
      expect(store.joinDoctor(consultationId, doctorKey, 'd1')).toMatchObject({
        patient: { name: 'Maria', status: 'waiting' },
        patientConnectionId: 'p1',
      });
      store.disconnect('p1');
      expect(store.joinDoctor(consultationId, doctorKey, 'd2')).toMatchObject({
        patient: null,
      });
    });

    it('cannot bind one connection twice', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      expect(store.joinDoctor(consultationId, doctorKey, 'd1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
    });
  });

  describe('patient', () => {
    it('joins waiting and gets a token; the doctor is told', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const result = store.joinPatient(
        consultationId,
        'Maria',
        undefined,
        'p1',
      );
      expect(result).toMatchObject({
        ok: true,
        status: 'waiting',
        doctorConnectionId: 'd1',
        notifyDoctor: 'waiting',
      });
      expect(patientToken(result)).toHaveLength(43);
    });

    it('gets room-full when another patient holds the seat', () => {
      const { store, consultationId } = setup();
      store.joinPatient(consultationId, 'Maria', undefined, 'p1');
      expect(
        store.joinPatient(consultationId, 'João', undefined, 'p2'),
      ).toEqual({ ok: false, error: 'room-full' });
    });

    it('replaces a live connection with the token without telling the doctor', () => {
      const { store, consultationId } = setup();
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      expect(
        store.joinPatient(consultationId, 'Maria', token, 'p2'),
      ).toMatchObject({
        ok: true,
        participantToken: token,
        replacedConnectionId: 'p1',
        notifyDoctor: null,
      });
      expect(store.disconnect('p1')).toBeNull();
    });
  });

  describe('seat reservation (60 s)', () => {
    function droppedPatient() {
      const context = setup();
      const { store, consultationId, doctorKey } = context;
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      expect(store.disconnect('p1')).toEqual({
        consultationId,
        role: 'patient',
        peerConnectionId: 'd1',
      });
      return { ...context, token };
    }

    it('lets the patient come back with the token within 60 s', () => {
      const { clock, store, consultationId, token } = droppedPatient();
      clock.advance(PATIENT_SEAT_RESERVATION_MS - 1);
      expect(
        store.joinPatient(consultationId, 'Maria', token, 'p2'),
      ).toMatchObject({
        ok: true,
        participantToken: token,
        status: 'waiting',
        replacedConnectionId: null,
        notifyDoctor: 'waiting',
      });
    });

    it('refuses a new patient within 60 s', () => {
      const { clock, store, consultationId } = droppedPatient();
      clock.advance(PATIENT_SEAT_RESERVATION_MS - 1);
      expect(
        store.joinPatient(consultationId, 'João', undefined, 'p2'),
      ).toEqual({ ok: false, error: 'room-full' });
    });

    it('accepts a new patient after 60 s', () => {
      const { clock, store, consultationId, token } = droppedPatient();
      clock.advance(PATIENT_SEAT_RESERVATION_MS);
      const result = store.joinPatient(consultationId, 'João', undefined, 'p2');
      expect(result).toMatchObject({ ok: true, status: 'waiting' });
      expect(patientToken(result)).not.toBe(token);
    });

    it('no longer honors the old token after 60 s', () => {
      const { clock, store, consultationId, token } = droppedPatient();
      clock.advance(PATIENT_SEAT_RESERVATION_MS);
      // The seat is free: the old token gets a brand-new seat, not the old one.
      const result = store.joinPatient(consultationId, 'Maria', token, 'p2');
      expect(patientToken(result)).not.toBe(token);
      // And once someone else holds the seat, the old token is refused.
      expect(store.joinPatient(consultationId, 'Maria', token, 'p3')).toEqual({
        ok: false,
        error: 'room-full',
      });
    });

    it('resumes an admitted patient and tells the doctor they returned', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      store.admit(consultationId, 'd1');
      store.disconnect('p1');
      expect(
        store.joinPatient(consultationId, 'Maria', token, 'p2'),
      ).toMatchObject({
        ok: true,
        status: 'admitted',
        notifyDoctor: 'returned',
      });
    });
  });

  describe('admit and deny', () => {
    function waiting() {
      const context = setup();
      const { store, consultationId, doctorKey } = context;
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      return { ...context, token };
    }

    it('admits the waiting patient', () => {
      const { store, consultationId } = waiting();
      expect(store.admit(consultationId, 'd1')).toEqual({
        ok: true,
        patientConnectionId: 'p1',
      });
      expect(store.peerOf('d1')).toEqual({ ok: true, peerConnectionId: 'p1' });
      expect(store.peerOf('p1')).toEqual({ ok: true, peerConnectionId: 'd1' });
    });

    it('only the doctor connection of that consultation decides', () => {
      const { store, consultationId } = waiting();
      expect(store.admit(consultationId, 'p1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
      const other = setup();
      other.store.joinDoctor(other.consultationId, other.doctorKey, 'x1');
      expect(store.admit(consultationId, 'x1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
    });

    it('cannot admit twice, nor a patient who is away', () => {
      const { store, consultationId } = waiting();
      store.admit(consultationId, 'd1');
      expect(store.admit(consultationId, 'd1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
      const second = waiting();
      second.store.disconnect('p1');
      expect(second.store.admit(second.consultationId, 'd1')).toEqual({
        ok: false,
        error: 'forbidden',
      });
    });

    it('refuses the denied token while the consultation exists', () => {
      const { clock, store, consultationId, token } = waiting();
      expect(store.deny(consultationId, 'd1')).toEqual({
        ok: true,
        patientConnectionId: 'p1',
      });
      // Unbound before the gateway closes it: no peer:left.
      expect(store.disconnect('p1')).toBeNull();
      clock.advance(PATIENT_SEAT_RESERVATION_MS * 10);
      expect(store.joinPatient(consultationId, 'Maria', token, 'p2')).toEqual({
        ok: false,
        error: 'forbidden',
      });
    });

    it('lets a patient without a token join after a refusal', () => {
      const { store, consultationId } = waiting();
      store.deny(consultationId, 'd1');
      expect(
        store.joinPatient(consultationId, 'João', undefined, 'p2'),
      ).toMatchObject({ ok: true, status: 'waiting', notifyDoctor: 'waiting' });
    });
  });

  describe('relay', () => {
    it('is not allowed before admission', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      store.joinPatient(consultationId, 'Maria', undefined, 'p1');
      expect(store.peerOf('d1')).toEqual({ ok: false, error: 'not-admitted' });
      expect(store.peerOf('p1')).toEqual({ ok: false, error: 'not-admitted' });
      expect(store.peerOf('unknown')).toEqual({
        ok: false,
        error: 'not-admitted',
      });
    });
  });

  describe('expiry', () => {
    it('drops a consultation nobody joined after 15 minutes', () => {
      const { clock, store, consultationId } = setup();
      clock.advance(UNUSED_CONSULTATION_TTL_MS - 1);
      expect(store.exists(consultationId)).toBe(true);
      clock.advance(1);
      expect(store.exists(consultationId)).toBe(false);
    });

    it('keeps a used consultation 2 hours after the last participant left', () => {
      const { clock, store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      clock.advance(UNUSED_CONSULTATION_TTL_MS * 4);
      expect(store.exists(consultationId)).toBe(true);
      store.disconnect('d1');
      clock.advance(EMPTY_CONSULTATION_TTL_MS - 1);
      expect(store.exists(consultationId)).toBe(true);
      clock.advance(1);
      expect(store.exists(consultationId)).toBe(false);
    });
  });

  describe('capacity', () => {
    it('discards the oldest idle consultation instead of refusing', () => {
      const clock = new FakeClock();
      const store = new ConsultationStore(clock);
      const ids: string[] = [];
      for (let index = 0; index < MAX_CONSULTATIONS; index += 1) {
        const created = store.create();
        if (!created.ok) throw new Error('unexpected capacity');
        ids.push(created.consultationId);
        clock.advance(1);
      }
      const extra = store.create();
      expect(extra.ok).toBe(true);
      expect(store.size).toBe(MAX_CONSULTATIONS);
      expect(store.exists(ids[0] ?? '')).toBe(false);
      expect(store.exists(ids[1] ?? '')).toBe(true);
    });

    it('answers capacity only when every consultation has someone connected', () => {
      const clock = new FakeClock();
      const store = new ConsultationStore(clock);
      for (let index = 0; index < MAX_CONSULTATIONS; index += 1) {
        const created = store.create();
        if (!created.ok) throw new Error('unexpected capacity');
        store.joinDoctor(
          created.consultationId,
          created.doctorKey,
          `d${index}`,
        );
      }
      expect(store.create()).toEqual({ ok: false, error: 'capacity' });
    });
  });

  describe('end', () => {
    function admittedSetup() {
      const context = setup();
      const { store, consultationId, doctorKey } = context;
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      store.admit(consultationId, 'd1');
      return { ...context, token };
    }

    it('deletes the consultation and every binding to it', () => {
      const { store, consultationId, doctorKey } = admittedSetup();

      expect(store.end('d1')).toEqual({
        ok: true,
        consultationId,
        role: 'doctor',
        peerConnectionId: 'p1',
      });

      expect(store.exists(consultationId)).toBe(false);
      expect(store.size).toBe(0);
      expect(store.peerOf('p1')).toEqual({ ok: false, error: 'not-admitted' });
      expect(store.disconnect('d1')).toBeNull();
      expect(store.disconnect('p1')).toBeNull();
      expect(store.joinDoctor(consultationId, doctorKey, 'd2')).toEqual({
        ok: false,
        error: 'not-found',
      });
      expect(store.authorizeIceServers(consultationId, doctorKey)).toEqual({
        ok: false,
        error: 'not-found',
      });
    });

    it('is open to the admitted patient too', () => {
      const { store, consultationId } = admittedSetup();
      expect(store.end('p1')).toEqual({
        ok: true,
        consultationId,
        role: 'patient',
        peerConnectionId: 'd1',
      });
      expect(store.size).toBe(0);
    });

    it('ends without the other side, and the reserved seat cannot bring it back', () => {
      const { clock, store, consultationId, token } = admittedSetup();
      store.disconnect('p1');

      expect(store.end('d1')).toEqual({
        ok: true,
        consultationId,
        role: 'doctor',
        peerConnectionId: null,
      });

      clock.advance(PATIENT_SEAT_RESERVATION_MS / 2);
      expect(store.joinPatient(consultationId, 'Maria', token, 'p2')).toEqual({
        ok: false,
        error: 'not-found',
      });
    });

    it('ends nothing before the admission', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      store.joinPatient(consultationId, 'Maria', undefined, 'p1');

      expect(store.end('d1')).toEqual({ ok: false, error: 'not-admitted' });
      expect(store.end('p1')).toEqual({ ok: false, error: 'not-admitted' });
      expect(store.end('unknown')).toEqual({
        ok: false,
        error: 'not-admitted',
      });
      expect(store.exists(consultationId)).toBe(true);
      expect(store.admit(consultationId, 'd1')).toEqual({
        ok: true,
        patientConnectionId: 'p1',
      });
    });

    it('refuses the second end', () => {
      const { store } = admittedSetup();
      expect(store.end('d1').ok).toBe(true);
      expect(store.end('p1')).toEqual({ ok: false, error: 'not-admitted' });
    });
  });

  describe('media state', () => {
    const MUTED = { audio: false, video: true };
    const CAMERA_OFF = { audio: true, video: false };

    function admittedSetup() {
      const context = setup();
      const { store, consultationId, doctorKey } = context;
      store.joinDoctor(consultationId, doctorKey, 'd1');
      const token = patientToken(
        store.joinPatient(consultationId, 'Maria', undefined, 'p1'),
      );
      store.admit(consultationId, 'd1');
      return { ...context, token };
    }

    it('records each side and tells who the peer is', () => {
      const { store } = admittedSetup();

      expect(store.setMediaState('d1', MUTED)).toEqual({
        ok: true,
        changed: true,
        peerConnectionId: 'p1',
      });
      expect(store.setMediaState('d1', MUTED)).toEqual({
        ok: true,
        changed: false,
        peerConnectionId: 'p1',
      });
      expect(store.setMediaState('p1', CAMERA_OFF)).toMatchObject({
        ok: true,
        peerConnectionId: 'd1',
      });

      expect(store.peerMediaStateFor('p1')).toEqual(MUTED);
      expect(store.peerMediaStateFor('d1')).toEqual(CAMERA_OFF);
    });

    it('records with the other side away, within the reservation', () => {
      const { store } = admittedSetup();
      store.disconnect('p1');

      expect(store.setMediaState('d1', MUTED)).toEqual({
        ok: true,
        changed: true,
        peerConnectionId: null,
      });
    });

    it('refuses before the admission and without a binding', () => {
      const { store, consultationId, doctorKey } = setup();
      store.joinDoctor(consultationId, doctorKey, 'd1');
      store.joinPatient(consultationId, 'Maria', undefined, 'p1');

      for (const id of ['d1', 'p1', 'unknown']) {
        expect(store.setMediaState(id, MUTED)).toEqual({
          ok: false,
          error: 'not-admitted',
        });
        expect(store.peerMediaStateFor(id)).toBeNull();
      }
    });

    it('refuses once the reservation has expired, with no purge in between', () => {
      const { clock, store } = admittedSetup();
      store.disconnect('p1');
      clock.advance(PATIENT_SEAT_RESERVATION_MS);

      expect(store.setMediaState('d1', MUTED)).toEqual({
        ok: false,
        error: 'not-admitted',
      });
    });

    it('does not hand a new patient the previous call state', () => {
      const { clock, store, consultationId } = admittedSetup();
      store.setMediaState('d1', MUTED);
      store.setMediaState('p1', CAMERA_OFF);
      store.disconnect('p1');
      clock.advance(PATIENT_SEAT_RESERVATION_MS);

      store.joinPatient(consultationId, 'João', undefined, 'p2');
      store.admit(consultationId, 'd1');

      expect(store.peerMediaStateFor('p2')).toBeNull();
      expect(store.peerMediaStateFor('d1')).toBeNull();
    });

    it('returns copies, so a caller cannot change what is recorded', () => {
      const { store } = admittedSetup();
      const sent = { ...MUTED };
      store.setMediaState('d1', sent);
      sent.audio = true;

      const handed = store.peerMediaStateFor('p1');
      if (handed) {
        handed.video = false;
      }

      expect(store.peerMediaStateFor('p1')).toEqual(MUTED);
    });

    it('goes away with the consultation', () => {
      const { store, consultationId, doctorKey } = admittedSetup();
      store.setMediaState('d1', MUTED);
      store.end('p1');

      expect(store.peerMediaStateFor('d1')).toBeNull();
      expect(store.joinDoctor(consultationId, doctorKey, 'd2')).toEqual({
        ok: false,
        error: 'not-found',
      });
    });
  });
});
