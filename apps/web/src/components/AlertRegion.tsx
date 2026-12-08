/**
 * Visible error region, always mounted so a new error is announced
 * (role="alert" is assertive). Empty when there is no error.
 */
export function AlertRegion({ message }: { message: string | null }) {
  return (
    <div role="alert" className="text-destructive">
      {message && <p>{message}</p>}
    </div>
  );
}

export default AlertRegion;
