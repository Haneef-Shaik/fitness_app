export class PhotoError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
export type PhotoPort = Record<string, never> & { [k: string]: any };
export function photoClient(_port: PhotoPort): any {
  return {};
}
