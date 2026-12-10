import { SDP_MAX_LENGTH } from '@teleconsulta/contracts';
import {
  FakeMediaStream,
  FakePeerConnection,
  FakeTrack,
  deferred,
  settle,
} from '../testing.js';
import {
  createPeerSession,
  type PeerSession,
  type PeerSessionError,
  type PeerSignal,
} from './peer-session.js';

/**
 * Unit tests with the fake RTCPeerConnection (Node has no WebRTC). The
 * fake follows the browser rules the session relies on; the real thing is
 * proven by the two-browser E2E of PR 5.
 */

const CANDIDATE = {
  candidate: 'candidate:1 1 udp 2122260223 192.0.2.10 54400 typ host',
  sdpMid: '0',
  sdpMLineIndex: 0,
};

type Role = 'doctor' | 'patient';

interface Message {
  to: Role;
  signal: PeerSignal;
}

/** The signaling server: holds messages until a test delivers them. */
class Wire {
  readonly messages: Message[] = [];
  sides!: Record<Role, Side>;

  /** Delivers, in order, every message, including the ones they cause. */
  async deliverAll(): Promise<void> {
    for (;;) {
      await settle();
      const next = this.messages.shift();
      if (!next) {
        return;
      }
      await this.sides[next.to].session.handleSignal(next.signal);
    }
  }

  /** Delivers only the first message that matches. */
  async deliverFirst(match: (message: Message) => boolean): Promise<void> {
    const index = this.messages.findIndex(match);
    const [message] = this.messages.splice(index, 1);
    if (index < 0 || !message) {
      throw new Error('no such message on the wire');
    }
    await this.sides[message.to].session.handleSignal(message.signal);
  }
}

interface Side {
  session: PeerSession;
  pc: FakePeerConnection;
  sent: PeerSignal[];
  errors: PeerSessionError[];
  streams: FakeMediaStream[];
  states: RTCPeerConnectionState[];
}

function side(
  role: Role,
  wire: Wire | null,
  sendSignal?: (signal: PeerSignal) => Promise<void>,
): Side {
  const sent: PeerSignal[] = [];
  const errors: PeerSessionError[] = [];
  const streams: FakeMediaStream[] = [];
  const states: RTCPeerConnectionState[] = [];
  let pc: FakePeerConnection | null = null;
  const session = createPeerSession({
    polite: role === 'patient',
    iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }],
    sendSignal:
      sendSignal ??
      (async (signal) => {
        sent.push(signal);
        wire?.messages.push({
          to: role === 'doctor' ? 'patient' : 'doctor',
          signal,
        });
      }),
    onError: (error) => errors.push(error),
    onRemoteStream: (stream) => streams.push(stream as never),
    onStateChange: (state) => states.push(state),
    createPeerConnection: (configuration) => {
      pc = new FakePeerConnection(configuration);
      return pc as unknown as RTCPeerConnection;
    },
    createMediaStream: () => new FakeMediaStream() as unknown as MediaStream,
  });
  if (!pc) {
    throw new Error('the session did not create its connection');
  }
  return { session, pc, sent, errors, streams, states };
}

function pair() {
  const wire = new Wire();
  const doctor = side('doctor', wire);
  const patient = side('patient', wire);
  wire.sides = { doctor, patient };
  return { wire, doctor, patient };
}

const descriptions = (signals: PeerSignal[]) =>
  signals.flatMap((s) => (s.kind === 'description' ? [s.description] : []));

const candidates = (signals: PeerSignal[]) =>
  signals.flatMap((s) => (s.kind === 'candidate' ? [s.candidate] : []));

const track = (kind: 'audio' | 'video') =>
  new FakeTrack(kind) as unknown as MediaStreamTrack;

function localOf(pc: FakePeerConnection): RTCSessionDescriptionInit {
  if (!pc.localDescription) {
    throw new Error('no local description');
  }
  return pc.localDescription;
}

function byKind(pc: FakePeerConnection, kind: 'audio' | 'video') {
  const transceiver = pc.getTransceivers().find((t) => t.kind === kind);
  if (!transceiver) {
    throw new Error(`no ${kind} transceiver`);
  }
  return transceiver;
}

describe('createPeerSession', () => {
  describe('negotiation', () => {
    it('connects with the doctor offering and the patient answering sendrecv', async () => {
      const { wire, doctor, patient } = pair();
      const doctorTracks = { audio: track('audio'), video: track('video') };
      const patientTracks = { audio: track('audio'), video: track('video') };
      // The patient's tracks arrive before the offer.
      patient.session.setLocalTracks(patientTracks);
      doctor.session.setLocalTracks(doctorTracks);

      doctor.session.start();
      await wire.deliverAll();

      expect(descriptions(doctor.sent).map((d) => d.type)).toEqual(['offer']);
      expect(descriptions(patient.sent).map((d) => d.type)).toEqual(['answer']);
      const answer = descriptions(patient.sent)[0]?.sdp ?? '';
      expect(answer).toContain('m=audio 0 sendrecv');
      expect(answer).toContain('m=video 1 sendrecv');
      // The answer reached the doctor: both directions are open.
      for (const kind of ['audio', 'video'] as const) {
        expect(byKind(doctor.pc, kind).currentDirection).toBe('sendrecv');
        expect(byKind(patient.pc, kind).currentDirection).toBe('sendrecv');
      }
      // The tracks went in before the answer, so the patient never offers.
      expect(byKind(patient.pc, 'audio').sender.track).toBe(
        patientTracks.audio,
      );
      expect(byKind(patient.pc, 'video').sender.track).toBe(
        patientTracks.video,
      );
      expect(patient.pc.negotiationNeededCount).toBe(0);
      expect(byKind(doctor.pc, 'video').sender.track).toBe(doctorTracks.video);
      expect(doctor.errors).toEqual([]);
      expect(patient.errors).toEqual([]);
    });

    it('answers sendrecv even without a local track (camera denied)', async () => {
      const { wire, doctor, patient } = pair();
      patient.session.setLocalTracks({ audio: track('audio'), video: null });

      doctor.session.start();
      await wire.deliverAll();

      expect(descriptions(patient.sent)[0]?.sdp).toContain(
        'm=video 1 sendrecv',
      );
      expect(byKind(doctor.pc, 'video').currentDirection).toBe('sendrecv');

      // The camera comes later: replaceTrack, no renegotiation.
      const video = track('video');
      patient.session.setLocalTracks({ video });
      await settle();
      expect(byKind(patient.pc, 'video').sender.track).toBe(video);
      expect(patient.pc.negotiationNeededCount).toBe(0);
      expect(patient.sent).toHaveLength(1);
    });

    it('control: the fake answers recvonly if the direction is not set', async () => {
      // The same exchange, driven by hand without the session's direction
      // step: proves the test above would fail if that step went away.
      const doctorPc = new FakePeerConnection({});
      const patientPc = new FakePeerConnection({});
      doctorPc.addTransceiver('audio', { direction: 'sendrecv' });
      doctorPc.addTransceiver('video', { direction: 'sendrecv' });
      await doctorPc.setLocalDescription();
      await patientPc.setRemoteDescription(localOf(doctorPc));
      for (const transceiver of patientPc.getTransceivers()) {
        expect(transceiver.direction).toBe('recvonly');
      }
      await patientPc.setLocalDescription();
      await doctorPc.setRemoteDescription(localOf(patientPc));

      expect(patientPc.localDescription?.sdp).toContain('m=video 1 recvonly');
      for (const transceiver of doctorPc.getTransceivers()) {
        expect(transceiver.currentDirection).toBe('sendonly');
      }
    });

    it('control: setting the direction after the answer makes the patient offer', async () => {
      const doctorPc = new FakePeerConnection({});
      const patientPc = new FakePeerConnection({});
      doctorPc.addTransceiver('video', { direction: 'sendrecv' });
      await doctorPc.setLocalDescription();
      await patientPc.setRemoteDescription(localOf(doctorPc));
      await patientPc.setLocalDescription();
      await settle();
      expect(patientPc.negotiationNeededCount).toBe(0);

      const [transceiver] = patientPc.getTransceivers();
      if (transceiver) {
        transceiver.direction = 'sendrecv';
      }
      await settle();

      expect(patientPc.negotiationNeededCount).toBe(1);
    });

    it('turns tracks on and off with replaceTrack, without renegotiating', async () => {
      const { wire, doctor } = pair();
      doctor.session.start();
      await wire.deliverAll();
      const sender = byKind(doctor.pc, 'video').sender;
      const camera = track('video');

      doctor.session.setLocalTracks({ video: camera });
      doctor.session.setLocalTracks({ video: camera });
      await settle();
      expect(sender.track).toBe(camera);
      expect(sender.replaceTrackCalls).toBe(1);

      doctor.session.setLocalTracks({ video: null });
      await settle();
      expect(sender.track).toBeNull();
      expect(sender.replaceTrackCalls).toBe(2);
      // Only the first offer: no renegotiation for the camera.
      expect(doctor.pc.negotiationNeededCount).toBe(1);
      expect(descriptions(doctor.sent)).toHaveLength(1);
    });

    it('retries a track whose replaceTrack failed', async () => {
      const { wire, doctor } = pair();
      doctor.session.start();
      await wire.deliverAll();
      const sender = byKind(doctor.pc, 'video').sender;
      const refused = new DOMException('no', 'InvalidModificationError');
      sender.rejectNextReplaceTrack = refused;
      const camera = track('video');

      doctor.session.setLocalTracks({ video: camera });
      await settle();
      expect(doctor.errors).toEqual([
        { kind: 'negotiation-failed', cause: refused },
      ]);
      expect(sender.track).toBeNull();

      // Asking again for the same track reaches the sender.
      doctor.session.setLocalTracks({ video: camera });
      await settle();
      expect(sender.track).toBe(camera);
      expect(sender.replaceTrackCalls).toBe(2);
    });

    it('does nothing on start() for the polite side', async () => {
      const patient = side('patient', null);

      patient.session.start();
      await settle();

      expect(patient.pc.getTransceivers()).toEqual([]);
      expect(patient.pc.negotiationNeededCount).toBe(0);
      expect(patient.sent).toEqual([]);
    });
  });

  describe('glare', () => {
    it('the polite side gives way and the impolite side ignores the crossing offer', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      // The patient never offers in the normal flow, so the collision is
      // provoked: a negotiationneeded on the polite side makes it offer
      // while the doctor's offer is on the way.
      patient.pc.dispatchEvent(new Event('negotiationneeded'));
      await settle();
      expect(doctor.pc.signalingState).toBe('have-local-offer');
      expect(patient.pc.signalingState).toBe('have-local-offer');
      // A candidate of the patient's offer follows it.
      patient.pc.emitCandidate(CANDIDATE);
      await settle();

      // The impolite doctor ignores the offer and its candidate, quietly.
      await wire.deliverFirst(
        (m) => m.to === 'doctor' && m.signal.kind === 'description',
      );
      await wire.deliverFirst(
        (m) => m.to === 'doctor' && m.signal.kind === 'candidate',
      );
      expect(doctor.pc.signalingState).toBe('have-local-offer');
      expect(doctor.pc.addedCandidates).toEqual([]);
      expect(doctor.errors).toEqual([]);

      // The polite patient rolls its offer back and answers the doctor's.
      const statesAtAnswer: RTCSignalingState[] = [];
      const setLocal = patient.pc.setLocalDescription.bind(patient.pc);
      patient.pc.setLocalDescription = async () => {
        statesAtAnswer.push(patient.pc.signalingState);
        await setLocal();
      };
      await wire.deliverAll();

      expect(statesAtAnswer).toEqual(['have-remote-offer']);
      expect(patient.pc.signalingState).toBe('stable');
      expect(doctor.pc.signalingState).toBe('stable');
      expect(descriptions(patient.sent).map((d) => d.type)).toEqual([
        'offer',
        'answer',
      ]);
      expect(byKind(doctor.pc, 'video').currentDirection).toBe('sendrecv');
      // The ignored offer's candidate was dropped, not queued for later.
      expect(doctor.pc.addedCandidates).toEqual([]);
      expect(doctor.errors).toEqual([]);
      expect(patient.errors).toEqual([]);
    });
  });

  describe('ICE candidates', () => {
    it('sends local candidates in the contract shape, but not the end of gathering', async () => {
      const { doctor } = pair();
      doctor.session.start();
      await settle();

      doctor.pc.emitCandidate(CANDIDATE);
      doctor.pc.emitCandidate(null);
      await settle();

      expect(candidates(doctor.sent)).toEqual([CANDIDATE]);
    });

    it('does not send a local candidate the contract refuses', async () => {
      const { doctor } = pair();

      doctor.pc.emitCandidate({ candidate: 'x'.repeat(2_000) });
      await settle();

      expect(candidates(doctor.sent)).toEqual([]);
      expect(doctor.errors.map((e) => e.kind)).toEqual(['candidate-failed']);
    });

    it('queues a candidate that arrives before the remote description', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      await settle();
      doctor.pc.emitCandidate(CANDIDATE);
      await settle();

      // The candidate overtakes the offer: no InvalidStateError.
      await wire.deliverFirst((m) => m.signal.kind === 'candidate');
      expect(patient.pc.addedCandidates).toEqual([]);
      expect(patient.errors).toEqual([]);

      await wire.deliverAll();
      expect(patient.pc.addedCandidates).toEqual([CANDIDATE]);
      expect(patient.errors).toEqual([]);
    });

    it('reports a real addIceCandidate failure', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      await wire.deliverAll();
      const refused = new DOMException('bad candidate', 'OperationError');
      patient.pc.rejectCandidates = refused;

      await patient.session.handleSignal({
        kind: 'candidate',
        candidate: CANDIDATE,
      });

      expect(patient.errors).toEqual([
        { kind: 'candidate-failed', cause: refused },
      ]);
    });
  });

  describe('failures', () => {
    it('does not send a local description bigger than the contract allows', async () => {
      const { doctor } = pair();
      doctor.pc.sdpSuffix = 'x'.repeat(SDP_MAX_LENGTH);

      doctor.session.start();
      await settle();

      expect(doctor.sent).toEqual([]);
      expect(doctor.errors.map((e) => e.kind)).toEqual(['negotiation-failed']);
    });

    it('never rejects in handleSignal: an answer in stable becomes an error', async () => {
      const doctor = side('doctor', null);

      await expect(
        doctor.session.handleSignal({
          kind: 'description',
          description: { type: 'answer', sdp: 'v=0 fake' },
        }),
      ).resolves.toBeUndefined();

      expect(doctor.errors.map((e) => e.kind)).toEqual(['negotiation-failed']);
    });

    it('never rejects in handleSignal: a refused offer becomes an error', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      await settle();
      const refused = new DOMException('bad offer', 'OperationError');
      patient.pc.rejectNextRemoteDescription = refused;

      await wire.deliverFirst((m) => m.to === 'patient');

      expect(patient.errors).toEqual([
        { kind: 'negotiation-failed', cause: refused },
      ]);
      expect(patient.sent).toEqual([]);
    });

    it('reports a failed send of a description and of a candidate', async () => {
      const refused = new Error('not-admitted');
      const doctor = side('doctor', null, () => Promise.reject(refused));

      doctor.session.start();
      await settle();
      doctor.pc.emitCandidate(CANDIDATE);
      await settle();

      expect(doctor.errors).toEqual([
        { kind: 'signal-send-failed', cause: refused },
        { kind: 'signal-send-failed', cause: refused },
      ]);
    });
  });

  describe('remote stream and state', () => {
    it('keeps one remote stream for the whole session, without repeated tracks', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      await wire.deliverAll();
      const [stream] = patient.streams;
      expect(patient.streams).toHaveLength(1);
      expect(stream?.getTracks().map((t) => t.kind)).toEqual([
        'audio',
        'video',
      ]);

      // A renegotiation fires track again for the same transceivers.
      doctor.pc.dispatchEvent(new Event('negotiationneeded'));
      await wire.deliverAll();

      expect(patient.streams).toEqual([stream]);
      expect(stream?.getTracks()).toHaveLength(2);
      expect(doctor.streams).toHaveLength(1);
      expect(doctor.streams[0]?.getTracks()).toHaveLength(2);
    });

    it('passes the ICE servers and the transport policy to the connection', () => {
      const iceServers = [{ urls: 'stun:stun.cloudflare.com:3478' }];
      let relay: FakePeerConnection | null = null;
      let plain: FakePeerConnection | null = null;
      const options = {
        polite: false,
        iceServers,
        sendSignal: async () => undefined,
        createMediaStream: () =>
          new FakeMediaStream() as unknown as MediaStream,
      };

      createPeerSession({
        ...options,
        iceTransportPolicy: 'relay',
        createPeerConnection: (configuration) => {
          relay = new FakePeerConnection(configuration);
          return relay as unknown as RTCPeerConnection;
        },
      });
      createPeerSession({
        ...options,
        createPeerConnection: (configuration) => {
          plain = new FakePeerConnection(configuration);
          return plain as unknown as RTCPeerConnection;
        },
      });

      expect((relay as FakePeerConnection | null)?.configuration).toEqual({
        iceServers,
        iceTransportPolicy: 'relay',
      });
      expect((plain as FakePeerConnection | null)?.configuration).toEqual({
        iceServers,
      });
    });

    it('reports the connection state', () => {
      const doctor = side('doctor', null);

      doctor.pc.setConnectionState('connecting');
      doctor.pc.setConnectionState('connected');

      expect(doctor.states).toEqual(['connecting', 'connected']);
    });
  });

  describe('close', () => {
    it('removes every listener and closes once', () => {
      const doctor = side('doctor', null);
      expect(doctor.pc.listenerCount).toBe(4);

      doctor.session.close();
      doctor.session.close();

      expect(doctor.pc.listenerCount).toBe(0);
      expect(doctor.pc.closeCalls).toBe(1);
    });

    it('sends nothing from a negotiation that was in progress', async () => {
      const doctor = side('doctor', null);
      const offerReady = deferred<void>();
      const setLocal = doctor.pc.setLocalDescription.bind(doctor.pc);
      doctor.pc.setLocalDescription = async () => {
        await offerReady.promise;
        await setLocal();
      };
      doctor.session.start();
      await settle();

      doctor.session.close();
      offerReady.resolve();
      await settle();

      expect(doctor.sent).toEqual([]);
      expect(doctor.errors).toEqual([]);
    });

    it('ignores signals, tracks and states after close', async () => {
      const { wire, doctor, patient } = pair();
      doctor.session.start();
      await settle();
      patient.session.close();

      await wire.deliverAll();
      patient.pc.setConnectionState('failed');

      expect(patient.sent).toEqual([]);
      expect(patient.errors).toEqual([]);
      expect(patient.streams).toEqual([]);
      expect(patient.states).toEqual([]);
      expect(patient.pc.addedCandidates).toEqual([]);
    });
  });
});
