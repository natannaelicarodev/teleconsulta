/**
 * The bookkeeping of the W3C "perfect negotiation" pattern, without
 * RTCPeerConnection, so the collision rule can be tested on its own.
 *
 * Both sides run the same code and either may renegotiate. When two offers
 * cross ("glare"), the polite side gives way: setRemoteDescription rolls
 * its own offer back. The impolite side ignores the offer that arrived,
 * and the ICE candidates that belong to it.
 *
 * https://www.w3.org/TR/webrtc/#perfect-negotiation-example
 */
export interface NegotiationFlags {
  /** setLocalDescription() for an offer is in progress. */
  makingOffer: boolean;
  /** The last remote offer was ignored (impolite side, in a collision). */
  ignoreOffer: boolean;
  /** setRemoteDescription() for an answer is in progress. */
  isSettingRemoteAnswerPending: boolean;
}

export function createNegotiationFlags(): NegotiationFlags {
  return {
    makingOffer: false,
    ignoreOffer: false,
    isSettingRemoteAnswerPending: false,
  };
}

export interface IncomingDescription {
  type: 'offer' | 'answer';
  signalingState: RTCSignalingState;
  polite: boolean;
}

export interface DescriptionDecision {
  /** An offer arrived while this side was not ready for one. */
  offerCollision: boolean;
  /** The impolite side drops the offer instead of applying it. */
  ignoreOffer: boolean;
}

export function decideOnDescription(
  flags: NegotiationFlags,
  incoming: IncomingDescription,
): DescriptionDecision {
  // Ready for an offer: not making one, and either stable or about to be
  // (an answer being applied will bring the connection back to stable).
  const readyForOffer =
    !flags.makingOffer &&
    (incoming.signalingState === 'stable' ||
      flags.isSettingRemoteAnswerPending);
  const offerCollision = incoming.type === 'offer' && !readyForOffer;
  return {
    offerCollision,
    ignoreOffer: !incoming.polite && offerCollision,
  };
}
