// Intentional violations. Do not fix: eslint-fixtures/verify-rules.mjs
// fails the build if ESLint stops reporting any of them.
import { useEffect, useState } from 'react';

export function Violations({
  enabled,
  items,
}: {
  enabled: boolean;
  items: string[];
}) {
  if (enabled) {
    // react-hooks/rules-of-hooks
    useState(0);
  }

  // no-restricted-globals (components must not touch WebRTC directly)
  const peer = new RTCPeerConnection();
  peer.close();

  const [count] = useState(0);
  useEffect(() => {
    // react-hooks/exhaustive-deps
    console.log(count);
  }, []);

  return (
    <div>
      {/* jsx-a11y/alt-text */}
      <img src="photo.png" />
      {/* jsx-a11y/click-events-have-key-events + no-static-element-interactions */}
      <div onClick={() => undefined} />
      {/* jsx-a11y/label-has-associated-control */}
      <label>Nome</label>
      {/* react/jsx-key */}
      {items.map((item) => (
        <span>{item}</span>
      ))}
    </div>
  );
}
