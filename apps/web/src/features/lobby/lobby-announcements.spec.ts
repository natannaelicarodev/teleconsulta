import {
  describeDoctorChange,
  describeHomeChange,
  describePatientChange,
  type DoctorView,
  type PatientView,
} from './lobby-announcements';

const doctor = (change: Partial<DoctorView> = {}): DoctorView => ({
  wake: 'ready',
  state: 'preCall',
  connection: 'connected',
  patientStatus: 'none',
  patientName: '',
  pendingDecision: null,
  ...change,
});

const patient = (change: Partial<PatientView> = {}): PatientView => ({
  wake: 'ready',
  state: 'lobby',
  connection: 'connected',
  joined: false,
  ...change,
});

describe('describeDoctorChange', () => {
  it.each<[string, DoctorView, DoctorView, string | null]>([
    [
      'patient arrives',
      doctor(),
      doctor({ patientStatus: 'waiting', patientName: 'Maria Exemplo' }),
      'Paciente Maria Exemplo entrou na sala de espera',
    ],
    [
      'patient leaves',
      doctor({ patientStatus: 'waiting', patientName: 'Maria Exemplo' }),
      doctor(),
      'Paciente saiu da sala de espera',
    ],
    [
      'patient denied',
      doctor({
        patientStatus: 'waiting',
        patientName: 'Maria Exemplo',
        pendingDecision: 'deny',
      }),
      doctor(),
      'Entrada do paciente recusada',
    ],
    [
      'patient admitted',
      doctor({ patientStatus: 'waiting', pendingDecision: 'admit' }),
      doctor({ state: 'connecting', patientStatus: 'admitted' }),
      'Paciente admitido',
    ],
    [
      'server waking up',
      doctor({ wake: 'checking' }),
      doctor({ wake: 'waking' }),
      'Acordando o servidor',
    ],
    [
      'connection lost',
      doctor(),
      doctor({ connection: 'reconnecting' }),
      'Conexão perdida, tentando reconectar',
    ],
    [
      'connection back: clears',
      doctor({ connection: 'reconnecting' }),
      doctor(),
      '',
    ],
    [
      'decision sent: nothing new',
      doctor({ patientStatus: 'waiting' }),
      doctor({ patientStatus: 'waiting', pendingDecision: 'admit' }),
      null,
    ],
  ])('%s', (_, previous, next, expected) => {
    expect(describeDoctorChange(previous, next)).toBe(expected);
  });
});

describe('describePatientChange', () => {
  it.each<[string, PatientView, PatientView, string | null]>([
    [
      'joined',
      patient(),
      patient({ joined: true }),
      'Você está na sala de espera',
    ],
    [
      'admitted',
      patient({ joined: true }),
      patient({ state: 'connecting', joined: true }),
      'O médico admitiu você',
    ],
    [
      'denied',
      patient({ joined: true }),
      patient({ state: 'denied', joined: true }),
      'O médico recusou a entrada',
    ],
    [
      'connection lost',
      patient({ joined: true }),
      patient({ connection: 'reconnecting' }),
      'Conexão perdida, tentando reconectar',
    ],
    [
      'joined again after reconnecting',
      patient({ connection: 'connected' }),
      patient({ joined: true }),
      'Você está na sala de espera',
    ],
    [
      'server waking up',
      patient({ wake: 'checking', state: 'none' }),
      patient({ wake: 'waking', state: 'none' }),
      'Acordando o servidor',
    ],
    [
      'typing in preCall: nothing',
      patient({ state: 'preCall' }),
      patient({ state: 'preCall', wake: 'ready' }),
      null,
    ],
  ])('%s', (_, previous, next, expected) => {
    expect(describePatientChange(previous, next)).toBe(expected);
  });
});

describe('describeHomeChange', () => {
  it('announces only the wake-up', () => {
    expect(describeHomeChange({ wake: 'checking' }, { wake: 'waking' })).toBe(
      'Acordando o servidor',
    );
    expect(
      describeHomeChange({ wake: 'waking' }, { wake: 'ready' }),
    ).toBeNull();
  });
});

describe('call states (their announcements arrive with the call screen)', () => {
  const steps = [
    'connecting',
    'connected',
    'reconnecting',
    'connected',
    'ended',
  ];

  it('the doctor hears only "Paciente admitido", once', () => {
    const said = steps.map((state, index) =>
      describeDoctorChange(
        doctor({
          state: index === 0 ? 'preCall' : (steps[index - 1] ?? ''),
          patientStatus: 'admitted',
          patientName: 'Maria Exemplo',
        }),
        doctor({
          state,
          patientStatus: 'admitted',
          patientName: 'Maria Exemplo',
        }),
      ),
    );
    expect(said).toEqual(['Paciente admitido', null, null, null, null]);
  });

  it('the patient hears only "O médico admitiu você", once', () => {
    const said = steps.map((state, index) =>
      describePatientChange(
        patient({
          state: index === 0 ? 'lobby' : (steps[index - 1] ?? ''),
          joined: true,
        }),
        patient({ state, joined: true }),
      ),
    );
    expect(said).toEqual(['O médico admitiu você', null, null, null, null]);
  });
});
