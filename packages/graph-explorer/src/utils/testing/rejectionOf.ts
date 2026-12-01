/**
 * Awaits `promise` and returns the error it rejects with, failing when it
 * resolves or rejects with anything other than an `errorType`.
 */
export async function rejectionOf<E>(
  promise: Promise<unknown>,
  errorType: abstract new (...args: never[]) => E,
): Promise<E> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof errorType) {
      return error;
    }
    throw new Error(`Expected a rejection with ${errorType.name}`, {
      cause: error,
    });
  }
  throw new Error(`Expected a rejection with ${errorType.name}, not a result`);
}
