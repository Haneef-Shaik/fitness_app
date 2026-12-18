import { sessionSummary, trainingRecords } from '@fitlog/domain';
import { setInput, world } from '@/data/__tests__/outbox-world';
import { saveDraft } from '../history/session-edit-apply';
import { setRow, startDraft } from '../history/session-edit-model';

/** Saving F-04's draft as the commands the app already sends (AP-2, AC17), on the real member store. */
async function pastWorkout() {
  const w = world();
  const store = w.open();
  const { sessionId, instanceId } = await w.started(store);
  for (const [reps, loadKg] of [
    [5, 100],
    [10, 90],
    [8, 80],
  ]) {
    await store.logSet(sessionId, setInput(instanceId, { reps, loadKg }), 90, w.uuid());
    w.clock.now += 5_000;
  }
  w.clock.now += 40 * 60_000;
  await store.finishWorkout(sessionId);
  w.clock.now += 3 * 86_400_000;
  const session = () => {
    const found = store.getSnapshot().data.sessions.find((s) => s.id === sessionId);
    if (!found) throw new Error('no session');
    return found;
  };
  return { w, store, sessionId, session };
}
const kinds = (s: Awaited<ReturnType<typeof pastWorkout>>['store']) =>
  s.getSnapshot().operations.map((o) => o.kind);

describe('saveDraft', () => {
  it('keeps the pauses and the duration of a workout that had a pause, whatever it saves', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId, { reps: 5, loadKg: 100 }), 90, w.uuid());
    await store.logSet(sessionId, setInput(instanceId, { reps: 10, loadKg: 90 }), 90, w.uuid());
    const from = new Date(w.clock.now + 60_000).toISOString();
    const to = new Date(w.clock.now + 360_000).toISOString();
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      pauses: [{ startedAt: from, endedAt: to }],
    }));
    w.clock.now += 40 * 60_000;
    await store.finishWorkout(sessionId);
    const read = () => store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!;
    const before = read();
    expect(before.pauses).toHaveLength(1);
    const draft = setRow(startDraft(before, 'kg'), before.sets[0]!.id, { removed: true });
    await saveDraft(store, sessionId, setRow(draft, before.sets[1]!.id, { reps: '12' }), 'kg');
    expect(read().pauses).toEqual(before.pauses);
    expect(sessionSummary(read()).durationSeconds).toBe(sessionSummary(before).durationSeconds);
    expect(sessionSummary(before).durationSeconds).toBeGreaterThan(0);
  });

  it('a set removed meanwhile (another device, a sync) is skipped, not edited back', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const draft = setRow(startDraft(session(), 'kg'), session().sets[0]!.id, { reps: '9' });
    await store.deleteSet(sessionId, session().sets[0]!.id);
    const sent = kinds(store).length;
    expect(await saveDraft(store, sessionId, draft, 'kg')).toEqual({ edited: 0, removed: 0 });
    expect(kinds(store)).toHaveLength(sent);
  });

  it('sends one set.delete per removed set and one set.edit per changed set, in that order, and nothing for the rest', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const [a, b] = session().sets;
    const sent = kinds(store).length;
    let draft = setRow(startDraft(session(), 'kg'), a!.id, { load: '105' });
    draft = setRow(draft, b!.id, { removed: true });
    expect(await saveDraft(store, sessionId, draft, 'kg')).toEqual({ edited: 1, removed: 1 });
    expect(kinds(store).slice(sent)).toEqual(['set.delete', 'set.edit']);
  });

  it('keeps start, end, local date, pauses and duration, and the workout finished, whatever it saves', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const before = session();
    const draft = setRow(startDraft(before, 'kg'), before.sets[1]!.id, { removed: true });
    await saveDraft(store, sessionId, draft, 'kg');
    const after = session();
    expect([after.startedAt, after.endedAt, after.localDate, after.pauses, after.status]).toEqual([
      before.startedAt,
      before.endedAt,
      before.localDate,
      before.pauses,
      'completed',
    ]);
    expect(sessionSummary(after).durationSeconds).toBe(sessionSummary(before).durationSeconds);
    expect(kinds(store)).not.toContain('session.correct');
  });

  it('recomputes the records from what is left (AC17): the next best set, never a stale one', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const strongest = session().sets[1]!;
    expect(trainingRecords([session()])[0]?.e1rm?.setId).toBe(strongest.id);
    await saveDraft(
      store,
      sessionId,
      setRow(startDraft(session(), 'kg'), strongest.id, { removed: true }),
      'kg',
    );
    expect(trainingRecords([session()])[0]?.e1rm?.setId).toBe(session().sets[0]!.id);
  });

  it('refuses a draft with a set that cannot be saved, and sends nothing, not even the valid parts', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const sent = kinds(store).length;
    let draft = setRow(startDraft(session(), 'kg'), session().sets[0]!.id, { removed: true });
    draft = setRow(draft, session().sets[1]!.id, { reps: '0' });
    await expect(saveDraft(store, sessionId, draft, 'kg')).rejects.toThrow('cannot be saved');
    expect(kinds(store)).toHaveLength(sent);
  });

  it('refuses a workout that is still running', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const live = store.getSnapshot().data.sessions.find((s) => s.id === sessionId)!;
    const draft = setRow(startDraft(live, 'kg'), live.sets[0]!.id, { removed: true });
    await expect(saveDraft(store, sessionId, draft, 'kg')).rejects.toThrow(
      'Completed workout required',
    );
    expect(live.sets[0]!.deletedAt).toBeNull();
  });

  it('refuses a workout that was deleted or does not exist', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const draft = startDraft(session(), 'kg');
    await store.deleteWorkout(sessionId);
    await expect(saveDraft(store, sessionId, draft, 'kg')).rejects.toThrow('Completed workout');
    await expect(saveDraft(store, 'nope', draft, 'kg')).rejects.toThrow('Completed workout');
  });

  it('after a partial save a second run sends only what is left', async () => {
    const { store, sessionId, session } = await pastWorkout();
    let draft = setRow(startDraft(session(), 'kg'), session().sets[0]!.id, { reps: '6' });
    draft = setRow(draft, session().sets[1]!.id, { removed: true });
    const edit = jest.spyOn(store, 'editSet').mockRejectedValueOnce(new Error('disk full'));
    await expect(saveDraft(store, sessionId, draft, 'kg')).rejects.toThrow('disk full');
    edit.mockRestore();
    const sent = kinds(store).length;
    expect(await saveDraft(store, sessionId, draft, 'kg')).toEqual({ edited: 1, removed: 0 });
    expect(kinds(store).slice(sent)).toEqual(['set.edit']);
  });

  it('an untouched draft sends nothing', async () => {
    const { store, sessionId, session } = await pastWorkout();
    const sent = kinds(store).length;
    expect(await saveDraft(store, sessionId, startDraft(session(), 'kg'), 'kg')).toEqual({
      edited: 0,
      removed: 0,
    });
    expect(kinds(store)).toHaveLength(sent);
  });
});
