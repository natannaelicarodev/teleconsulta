import {
  CallEndSchema,
  MediaStateSchema,
  ConsultationJoinSchema,
  EmptyPayloadSchema,
  IceCandidateSchema,
  LobbyDecisionSchema,
  PatientReturnedSchema,
  PatientWaitingSchema,
  PeerLeftSchema,
  SDP_MAX_LENGTH,
  SessionDescriptionSchema,
  clientEventSchemas,
  serverEventSchemas,
} from './signaling-events.js';

const CONSULTATION_ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const TOKEN = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA';

describe('ConsultationJoinSchema', () => {
  const doctor = {
    consultationId: CONSULTATION_ID,
    role: 'doctor',
    displayName: 'Dra. Ana',
    doctorKey: TOKEN,
  };
  const patient = {
    consultationId: CONSULTATION_ID,
    role: 'patient',
    displayName: 'Maria',
  };

  it('accepts a doctor with the doctor key', () => {
    expect(ConsultationJoinSchema.safeParse(doctor).success).toBe(true);
  });

  it('requires the doctor key for a doctor', () => {
    expect(
      ConsultationJoinSchema.safeParse({ ...doctor, doctorKey: undefined })
        .success,
    ).toBe(false);
  });

  it('accepts a patient with or without a participant token', () => {
    expect(ConsultationJoinSchema.safeParse(patient).success).toBe(true);
    expect(
      ConsultationJoinSchema.safeParse({ ...patient, participantToken: TOKEN })
        .success,
    ).toBe(true);
  });

  it('rejects a doctor key sent by a patient', () => {
    expect(
      ConsultationJoinSchema.safeParse({ ...patient, doctorKey: TOKEN })
        .success,
    ).toBe(false);
  });

  it('rejects an unknown role', () => {
    expect(
      ConsultationJoinSchema.safeParse({ ...patient, role: 'admin' }).success,
    ).toBe(false);
  });

  it('rejects an invalid consultation id', () => {
    expect(
      ConsultationJoinSchema.safeParse({ ...patient, consultationId: 'x' })
        .success,
    ).toBe(false);
  });

  it('trims the display name and rejects control characters', () => {
    const parsed = ConsultationJoinSchema.parse({
      ...patient,
      displayName: '  Maria  ',
    });
    expect(parsed.displayName).toBe('Maria');
    expect(
      ConsultationJoinSchema.safeParse({
        ...patient,
        displayName: 'Maria\r\nSouza',
      }).success,
    ).toBe(false);
  });
});

describe('lobby payloads', () => {
  it('validates admit/deny with the consultation id only', () => {
    expect(
      LobbyDecisionSchema.safeParse({ consultationId: CONSULTATION_ID })
        .success,
    ).toBe(true);
    expect(
      LobbyDecisionSchema.safeParse({
        consultationId: CONSULTATION_ID,
        extra: 1,
      }).success,
    ).toBe(false);
  });

  it('validates the waiting patient name', () => {
    expect(
      PatientWaitingSchema.safeParse({ patientName: 'Maria' }).success,
    ).toBe(true);
    expect(PatientWaitingSchema.safeParse({ patientName: '' }).success).toBe(
      false,
    );
  });

  it('validates the returning admitted patient name', () => {
    expect(
      PatientReturnedSchema.safeParse({ patientName: 'Maria' }).success,
    ).toBe(true);
    expect(PatientReturnedSchema.safeParse({}).success).toBe(false);
  });

  it('accepts only an empty object for admitted/denied', () => {
    expect(EmptyPayloadSchema.safeParse({}).success).toBe(true);
    expect(EmptyPayloadSchema.safeParse({ a: 1 }).success).toBe(false);
  });
});

describe('SessionDescriptionSchema', () => {
  it.each(['offer', 'answer'])('accepts an %s', (type) => {
    expect(
      SessionDescriptionSchema.safeParse({ type, sdp: 'v=0\r\n' }).success,
    ).toBe(true);
  });

  it('rejects a rollback: it is local and never sent', () => {
    expect(
      SessionDescriptionSchema.safeParse({ type: 'rollback' }).success,
    ).toBe(false);
    expect(
      SessionDescriptionSchema.safeParse({ type: 'rollback', sdp: 'v=0' })
        .success,
    ).toBe(false);
  });

  it('requires a non-empty sdp', () => {
    expect(SessionDescriptionSchema.safeParse({ type: 'offer' }).success).toBe(
      false,
    );
    expect(
      SessionDescriptionSchema.safeParse({ type: 'offer', sdp: '' }).success,
    ).toBe(false);
  });

  it('enforces the size limit', () => {
    expect(
      SessionDescriptionSchema.safeParse({
        type: 'offer',
        sdp: 'a'.repeat(SDP_MAX_LENGTH),
      }).success,
    ).toBe(true);
    expect(
      SessionDescriptionSchema.safeParse({
        type: 'offer',
        sdp: 'a'.repeat(SDP_MAX_LENGTH + 1),
      }).success,
    ).toBe(false);
  });
});

describe('IceCandidateSchema', () => {
  const candidate = {
    candidate:
      'candidate:842163049 1 udp 1677729535 192.0.2.10 3478 typ srflx raddr 0.0.0.0 rport 0 generation 0',
    sdpMid: '0',
    sdpMLineIndex: 0,
    usernameFragment: 'abcd',
  };

  it('accepts a full candidate', () => {
    expect(IceCandidateSchema.safeParse(candidate).success).toBe(true);
  });

  it('accepts the end-of-candidates marker and null fields', () => {
    expect(
      IceCandidateSchema.safeParse({
        candidate: '',
        sdpMid: null,
        sdpMLineIndex: null,
        usernameFragment: null,
      }).success,
    ).toBe(true);
  });

  it.each([
    ['a candidate above 1000 characters', { candidate: 'a'.repeat(1_001) }],
    ['a negative m-line index', { ...candidate, sdpMLineIndex: -1 }],
    ['a fractional m-line index', { ...candidate, sdpMLineIndex: 0.5 }],
    ['an unknown key', { ...candidate, extra: true }],
  ])('rejects %s', (_label, value) => {
    expect(IceCandidateSchema.safeParse(value).success).toBe(false);
  });
});

describe('end of call payloads', () => {
  it('validates peer:left reasons', () => {
    for (const reason of ['left', 'disconnected', 'denied']) {
      expect(PeerLeftSchema.safeParse({ reason }).success).toBe(true);
    }
    expect(PeerLeftSchema.safeParse({ reason: 'kicked' }).success).toBe(false);
  });

  it('requires a whole, non-negative duration', () => {
    expect(CallEndSchema.safeParse({ duration: 0 }).success).toBe(true);
    expect(CallEndSchema.safeParse({ duration: 125 }).success).toBe(true);
    expect(CallEndSchema.safeParse({ duration: -1 }).success).toBe(false);
    expect(CallEndSchema.safeParse({ duration: 1.5 }).success).toBe(false);
  });

  it('accepts an optional reason from the closed list', () => {
    for (const reason of ['hang-up', 'connection-lost', 'connect-failed']) {
      expect(CallEndSchema.safeParse({ duration: 3, reason }).success).toBe(
        true,
      );
    }
    expect(CallEndSchema.safeParse({ duration: 3 }).data).toEqual({
      duration: 3,
    });
    expect(
      CallEndSchema.safeParse({ duration: 3, reason: 'timeout' }).success,
    ).toBe(false);
    expect(
      CallEndSchema.safeParse({ duration: 3, reason: 'hang-up', extra: 1 })
        .success,
    ).toBe(false);
  });
});

describe('MediaStateSchema', () => {
  it('accepts every combination of audio and video', () => {
    for (const audio of [true, false]) {
      for (const video of [true, false]) {
        expect(MediaStateSchema.safeParse({ audio, video }).data).toEqual({
          audio,
          video,
        });
      }
    }
  });

  it.each([
    { audio: true },
    { video: false },
    { audio: true, video: false, name: 'Maria' },
    { audio: 'true', video: false },
    { audio: 1, video: 0 },
    null,
  ])('rejects %j', (value) => {
    expect(MediaStateSchema.safeParse(value).success).toBe(false);
  });
});

describe('event maps', () => {
  it('cover every event of the protocol table', () => {
    expect(Object.keys(clientEventSchemas).sort()).toEqual([
      'call:end',
      'consultation:join',
      'lobby:admit',
      'lobby:deny',
      'media:state',
      'signal:candidate',
      'signal:description',
    ]);
    expect(Object.keys(serverEventSchemas).sort()).toEqual([
      'call:ended',
      'lobby:admitted',
      'lobby:denied',
      'lobby:patient-returned',
      'lobby:patient-waiting',
      'media:state',
      'peer:left',
      'signal:candidate',
      'signal:description',
    ]);
  });
});
