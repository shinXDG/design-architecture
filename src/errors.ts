import { HttpException } from '@nestjs/common';

/**
 * Mọi lỗi nghiệp vụ trả về dạng { "code": "..." } kèm HTTP status.
 * Ví dụ: throw fail(422, 'INSUFFICIENT_FUNDS')
 */
export const fail = (status: number, code: string) => new HttpException({ code }, status);

export const isUuid = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
