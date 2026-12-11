export type PickedFile = { uri: string; size?: number };
export type PhotoPicker = { pick(): Promise<any> };
export function photoPicker(_d: any): PhotoPicker { return { pick: async () => undefined }; }
