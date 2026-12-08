/**
 * Polite live region, always mounted (a region must exist before its text
 * changes for screen readers to announce it; see ADR 0008). Visually
 * hidden: the same information is on the screen in other words.
 */
export function LiveRegion({ message }: { message: string }) {
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {message}
    </div>
  );
}

export default LiveRegion;
