import {
  createNegotiationFlags,
  decideOnDescription,
  type NegotiationFlags,
} from './perfect-negotiation.js';

function flags(overrides: Partial<NegotiationFlags> = {}): NegotiationFlags {
  return { ...createNegotiationFlags(), ...overrides };
}

describe('decideOnDescription', () => {
  it.each([
    // [what, flags, signalingState, collision]
    ['an offer in stable', flags(), 'stable', false],
    ['an offer while making one', flags({ makingOffer: true }), 'stable', true],
    ['an offer after sending one', flags(), 'have-local-offer', true],
    [
      'an offer while an answer is being applied',
      flags({ isSettingRemoteAnswerPending: true }),
      'have-local-offer',
      false,
    ],
    [
      'an offer while making one, even with an answer pending',
      flags({ makingOffer: true, isSettingRemoteAnswerPending: true }),
      'stable',
      true,
    ],
  ] as const)('%s', (_what, state, signalingState, collision) => {
    const polite = decideOnDescription(state, {
      type: 'offer',
      signalingState,
      polite: true,
    });
    const impolite = decideOnDescription(state, {
      type: 'offer',
      signalingState,
      polite: false,
    });

    expect(polite).toEqual({ offerCollision: collision, ignoreOffer: false });
    expect(impolite).toEqual({
      offerCollision: collision,
      ignoreOffer: collision,
    });
  });

  it('never treats an answer as a collision', () => {
    for (const polite of [true, false]) {
      expect(
        decideOnDescription(flags({ makingOffer: true }), {
          type: 'answer',
          signalingState: 'have-local-offer',
          polite,
        }),
      ).toEqual({ offerCollision: false, ignoreOffer: false });
    }
  });

  it('starts with every flag off', () => {
    expect(createNegotiationFlags()).toEqual({
      makingOffer: false,
      ignoreOffer: false,
      isSettingRemoteAnswerPending: false,
    });
  });
});
