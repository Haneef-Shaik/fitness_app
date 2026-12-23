import { createWidgetPublisher, type WidgetPorts } from '../publisher';
import type { WidgetSnapshot } from '../snapshot';
import { OTHER_USER, TODAY, USER, ZONE } from './fixtures';

const snapshot = (over: Partial<WidgetSnapshot> = {}): WidgetSnapshot => ({
  version: 1,
  userId: USER,
  date: TODAY,
  timezone: ZONE,
  locale: 'en',
  asOf: '2026-12-24T16:10:00.000Z',
  workout: { state: 'none' },
  protein: { grams: 10, target: null, incomplete: false },
  lockDetails: false,
  ...over,
});

function fakePorts(over: Partial<WidgetPorts> = {}) {
  const log: string[] = [];
  const ports: WidgetPorts = {
    save: jest.fn(async (s) => {
      log.push(s ? `save:${s.protein?.grams}` : 'save:null');
    }),
    redraw: jest.fn(async (s) => {
      log.push(s ? `draw:${s.protein?.grams}` : 'draw:null');
    }),
    ...over,
  };
  return { ports, log };
}

const grams = (value: number) => ({ protein: { grams: value, target: null, incomplete: false } });

describe('createWidgetPublisher', () => {
  it('saves before it draws', async () => {
    const { ports, log } = fakePorts();
    const publisher = createWidgetPublisher(ports);
    publisher.open(USER);
    await publisher.publish(snapshot());
    expect(log).toEqual(['save:10', 'draw:10']);
  });

  it('publishes nothing for an account that is not open', async () => {
    const { ports, log } = fakePorts();
    const publisher = createWidgetPublisher(ports);
    await publisher.publish(snapshot());
    publisher.open(OTHER_USER);
    await publisher.publish(snapshot());
    expect(log).toEqual([]);
  });

  it('keeps writes in order, so the last commit is the one left on the widget', async () => {
    let release = () => {};
    const slow = new Promise<void>((resolve) => (release = resolve));
    const seen: number[] = [];
    const publisher = createWidgetPublisher({
      save: async (s) => {
        if (s?.protein?.grams === 10) await slow;
        seen.push(s?.protein?.grams ?? -1);
      },
      redraw: async () => {},
    });
    publisher.open(USER);
    const first = publisher.publish(snapshot(grams(10)));
    const second = publisher.publish(snapshot(grams(20)));
    release();
    await Promise.all([first, second]);
    expect(seen).toEqual([10, 20]);
  });

  it('clears the store and draws the neutral state', async () => {
    const { ports, log } = fakePorts();
    const publisher = createWidgetPublisher(ports);
    publisher.open(USER);
    await publisher.clear();
    expect(log).toEqual(['save:null', 'draw:null']);
  });

  it('refuses a late publish from the account that was cleared', async () => {
    const { ports, log } = fakePorts();
    const publisher = createWidgetPublisher(ports);
    publisher.open(USER);
    await publisher.clear();
    log.length = 0;
    await publisher.publish(snapshot());
    expect(log).toEqual([]);
  });

  it('drops a queued publish when the account is cleared before it runs', async () => {
    const { ports, log } = fakePorts();
    const publisher = createWidgetPublisher(ports);
    publisher.open(USER);
    const queued = publisher.publish(snapshot());
    const cleared = publisher.clear();
    await Promise.all([queued, cleared]);
    expect(log).toEqual(['save:null', 'draw:null']);
  });

  it('clears last when a publish is already writing', async () => {
    let release = () => {};
    let started = () => {};
    const writing = new Promise<void>((resolve) => (started = resolve));
    const slow = new Promise<void>((resolve) => (release = resolve));
    const { ports, log } = fakePorts();
    const save = ports.save;
    const publisher = createWidgetPublisher({
      ...ports,
      save: async (s) => {
        if (s) {
          started();
          await slow;
        }
        await save(s);
      },
    });
    publisher.open(USER);
    const publishing = publisher.publish(snapshot());
    await writing;
    const clearing = publisher.clear();
    release();
    await Promise.all([publishing, clearing]);
    expect(log.slice(-2)).toEqual(['save:null', 'draw:null']);
  });

  it('still draws the neutral state when the store cannot be written', async () => {
    const redraw = jest.fn(async () => {});
    const publisher = createWidgetPublisher({
      save: async () => {
        throw new Error('keystore');
      },
      redraw,
    });
    await expect(publisher.clear()).rejects.toThrow();
    expect(redraw).toHaveBeenCalledWith(null);
  });

  it('drops the saved copy when the new one cannot be saved', async () => {
    const save = jest.fn(async (s: WidgetSnapshot | null) => {
      if (s) throw new Error('keystore full');
    });
    const redraw = jest.fn(async () => {});
    const publisher = createWidgetPublisher({ save, redraw });
    publisher.open(USER);
    const next = snapshot();
    await publisher.publish(next);
    // The older copy may show details the member has since hidden, and a redraw with the app closed would use it.
    expect(save.mock.calls).toEqual([[next], [null]]);
    expect(redraw).toHaveBeenCalledWith(next);
  });

  it('reports a clear it could not make, so an account deletion does not claim a clean phone', async () => {
    const redraw = jest.fn(async () => {});
    const refusing = createWidgetPublisher({
      save: async () => {
        throw new Error('keystore');
      },
      redraw,
    });
    await expect(refusing.clear()).rejects.toThrow('could not be removed');
    expect(redraw).toHaveBeenCalledWith(null);
    const undrawable = createWidgetPublisher({
      save: async () => {},
      redraw: async () => {
        throw new Error('no widget host');
      },
    });
    await expect(undrawable.clear()).rejects.toThrow('no widget host');
  });

  it('counts a clear as made when the second try removes the copy', async () => {
    let calls = 0;
    const publisher = createWidgetPublisher({
      save: async () => {
        if (calls++ === 0) throw new Error('busy');
      },
      redraw: async () => {},
    });
    await expect(publisher.clear()).resolves.toBeUndefined();
  });

  it('says whether a publish was written', async () => {
    let fail = false;
    const publisher = createWidgetPublisher({
      save: async (s) => {
        if (s && fail) throw new Error('full');
      },
      redraw: async () => {},
    });
    await expect(publisher.publish(snapshot())).resolves.toBe(false);
    publisher.open(USER);
    await expect(publisher.publish(snapshot())).resolves.toBe(true);
    fail = true;
    await expect(publisher.publish(snapshot())).resolves.toBe(false);
  });

  it('keeps working after a failed publish', async () => {
    let fail = true;
    const redraw = jest.fn(async () => {
      if (fail) throw new Error('no widget host');
    });
    const publisher = createWidgetPublisher({ save: async () => {}, redraw });
    publisher.open(USER);
    await publisher.publish(snapshot(grams(10)));
    fail = false;
    await publisher.publish(snapshot(grams(20)));
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  describe('sessionChanged', () => {
    it('clears on sign-out when no account was opened yet', async () => {
      const { ports, log } = fakePorts();
      await createWidgetPublisher(ports).sessionChanged(null);
      expect(log).toEqual(['save:null', 'draw:null']);
    });

    it('clears on sign-out', async () => {
      const { ports, log } = fakePorts();
      const publisher = createWidgetPublisher(ports);
      publisher.open(USER);
      await publisher.sessionChanged(null);
      expect(log).toEqual(['save:null', 'draw:null']);
    });

    it('clears when another account signs in', async () => {
      const { ports, log } = fakePorts();
      const publisher = createWidgetPublisher(ports);
      publisher.open(USER);
      await publisher.sessionChanged(OTHER_USER);
      expect(log).toEqual(['save:null', 'draw:null']);
    });

    it('leaves the widget alone when the same account renews', async () => {
      const { ports, log } = fakePorts();
      const publisher = createWidgetPublisher(ports);
      publisher.open(USER);
      await publisher.sessionChanged(USER);
      expect(log).toEqual([]);
    });
  });
});
