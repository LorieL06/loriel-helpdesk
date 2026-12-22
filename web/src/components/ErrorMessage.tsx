import { ApiError } from '../api/client';

/** Shows an API error (and field errors, if any) in an accessible alert. */
export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : 'Something went wrong';
  const details = error instanceof ApiError ? error.details : undefined;
  return (
    <div className="alert alert-error" role="alert">
      <p>{message}</p>
      {details && details.length > 0 && (
        <ul>
          {details.map((d) => (
            <li key={`${d.path}-${d.message}`}>
              {d.path ? <strong>{d.path}: </strong> : null}
              {d.message}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
