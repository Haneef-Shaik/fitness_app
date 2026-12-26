/** Whether a field still holds what the form was filled with. */
const isUntouched = <T extends object>(held: T, filled: T, key: keyof T) =>
  held[key] === filled[key];

/** A draft without the fields a server record filled in and nobody has changed since (PRD 20.1.1). */
export function withoutUntouched<T extends object>(
  held: T,
  filled: T,
  fields: readonly string[],
): Partial<T> {
  return Object.fromEntries(
    Object.entries(held).filter(
      ([key]) => !(fields.includes(key) && isUntouched(held, filled, key as keyof T)),
    ),
  ) as Partial<T>;
}

/** A form after its record was read again: a field nobody touched takes the new value, and what was typed stays. */
export function refilled<T extends object>(held: T, filled: T, fresh: Partial<T>): T {
  const changed = Object.entries(fresh).filter(([key]) =>
    isUntouched(held, filled, key as keyof T),
  );
  return { ...held, ...Object.fromEntries(changed) };
}
