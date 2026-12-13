export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function requireValue<T>(value: T | null | undefined, message = 'Resource not found'): T {
  if (value == null) throw new AppError('NOT_FOUND', message, 404);
  return value;
}
export function conflict(message = 'This operation is stale or already processed'): never {
  throw new AppError('INVALID_STATE', message, 409);
}
