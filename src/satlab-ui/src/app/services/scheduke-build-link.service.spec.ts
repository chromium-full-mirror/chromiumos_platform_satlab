import {fakeAsync, TestBed, tick} from '@angular/core/testing';
import {Observable} from 'rxjs';
import {SatlabRpcService} from './satlab-rpc.service';
import {
  DEFAULT_SCHEDUKE_POLL_CONFIG,
  IBuildLinkResolution,
  ISchedukePollConfig,
  MAX_RPC_TIMEOUT_MS,
  MAX_TIMER_MS,
  sanitizePollConfig,
  SCHEDUKE_POLL_CONFIG,
  SchedukeBuildLinkService,
} from './scheduke-build-link.service';

const SCHEDUKE_URL =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1&st=1700000000000';
const SCHEDUKE_URL_2 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-2&st=1700000000001';
const SCHEDUKE_URL_3 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-3&st=1700000000002';
const LUCI_URL =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419901';
const LUCI_URL_2 =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419902';
const LUCI_URL_3 =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419903';

const FAST_CONFIG: ISchedukePollConfig = {
  initialDelayMs: 100,
  pollIntervalMs: 200,
  backoffAfterMs: 10_000,
  slowPollIntervalMs: 1000,
  maxWaitMs: 1000,
  maxConsecutiveErrors: 3,
  rpcTimeoutMs: 500,
  maxCacheEntries: 2,
};

describe('SchedukeBuildLinkService', () => {
  let rpcSpy: jasmine.SpyObj<Pick<SatlabRpcService, 'taskBuildLink'>>;

  function setup(
    configOverrides?: Partial<ISchedukePollConfig>
  ): SchedukeBuildLinkService {
    TestBed.resetTestingModule();
    rpcSpy = jasmine.createSpyObj('SatlabRpcService', ['taskBuildLink']);
    const providers = [
      {provide: SatlabRpcService, useValue: rpcSpy},
      ...(configOverrides === undefined
        ? []
        : [
            {
              provide: SCHEDUKE_POLL_CONFIG,
              useValue: {...FAST_CONFIG, ...configOverrides},
            },
          ]),
    ];
    TestBed.configureTestingModule({providers});
    return TestBed.inject(SchedukeBuildLinkService);
  }

  it('provides expected default poll config via SCHEDUKE_POLL_CONFIG token', () => {
    const service = setup();
    const cfg = TestBed.inject(SCHEDUKE_POLL_CONFIG);
    expect(service).toBeTruthy();
    expect(cfg).toEqual(DEFAULT_SCHEDUKE_POLL_CONFIG);
    expect(cfg).toEqual({
      initialDelayMs: 2000,
      pollIntervalMs: 3000,
      backoffAfterMs: 60_000,
      slowPollIntervalMs: 15_000,
      maxWaitMs: 30 * 60 * 1000,
      maxConsecutiveErrors: 10,
      rpcTimeoutMs: 15_000,
      maxCacheEntries: 64,
    });
  });

  it('sanitizes invalid, non-finite, negative, fractional, and overflowing poll configs', () => {
    const def = DEFAULT_SCHEDUKE_POLL_CONFIG;
    expect(
      sanitizePollConfig({
        initialDelayMs: Number.NaN,
        pollIntervalMs: Infinity,
        backoffAfterMs: -Infinity,
        slowPollIntervalMs: 0,
        maxWaitMs: -1,
        maxConsecutiveErrors: 0,
        rpcTimeoutMs: Number.NaN,
        maxCacheEntries: Number.NaN,
      })
    ).toEqual(def);

    expect(
      sanitizePollConfig({
        initialDelayMs: -1,
        pollIntervalMs: -5,
        backoffAfterMs: -10,
        slowPollIntervalMs: -2,
        maxWaitMs: 0,
        maxConsecutiveErrors: -3,
        rpcTimeoutMs: 0,
        maxCacheEntries: Infinity,
      })
    ).toEqual(def);

    expect(MAX_TIMER_MS).toBe(2_147_483_647);
    expect(MAX_RPC_TIMEOUT_MS).toBe(99_999_999);

    expect(
      sanitizePollConfig({
        initialDelayMs: 0,
        pollIntervalMs: 2 ** 31,
        backoffAfterMs: 0,
        slowPollIntervalMs: 2 ** 31 + 100,
        maxWaitMs: 2 ** 31,
        maxConsecutiveErrors: 2.9,
        rpcTimeoutMs: 2 ** 31,
        maxCacheEntries: -5,
      })
    ).toEqual({
      initialDelayMs: 0,
      pollIntervalMs: 2_147_483_647,
      backoffAfterMs: 0,
      slowPollIntervalMs: 2_147_483_647,
      maxWaitMs: 2_147_483_647,
      maxConsecutiveErrors: 2,
      rpcTimeoutMs: 99_999_999,
      maxCacheEntries: 0,
    });

    // Reject sub-ms for strictly-positive fields, floor fractional ms,
    // cap rpcTimeoutMs at 8-digit gRPC limit, and normalize -0 to +0.
    const subMsAndFractional = sanitizePollConfig({
      initialDelayMs: -0,
      pollIntervalMs: 0.4,
      backoffAfterMs: 0.4,
      slowPollIntervalMs: 5e-324,
      maxWaitMs: 1.9,
      maxConsecutiveErrors: 1.9,
      rpcTimeoutMs: 100_000_000,
      maxCacheEntries: 3.8,
    });
    expect(subMsAndFractional).toEqual({
      initialDelayMs: 0,
      pollIntervalMs: def.pollIntervalMs,
      backoffAfterMs: 0,
      slowPollIntervalMs: def.slowPollIntervalMs,
      maxWaitMs: 1,
      maxConsecutiveErrors: 1,
      rpcTimeoutMs: 99_999_999,
      maxCacheEntries: 3,
    });
    expect(Object.is(subMsAndFractional.initialDelayMs, 0)).toBeTrue();
    expect(sanitizePollConfig({...def, rpcTimeoutMs: 0.4}).rpcTimeoutMs).toBe(
      def.rpcTimeoutMs
    );
    expect(
      sanitizePollConfig({...def, rpcTimeoutMs: 99_999_999}).rpcTimeoutMs
    ).toBe(99_999_999);
  });

  it('applies sanitized defaults inside the service when injected config has Infinity or NaN', fakeAsync(() => {
    const service = setup({
      maxWaitMs: Infinity,
      rpcTimeoutMs: Number.NaN,
      maxCacheEntries: Number.NaN,
    });
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: LUCI_URL, isReady: true});

    const states: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => states.push(s));
    expect(states).toEqual([{status: 'resolving'}]);

    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledOnceWith(
      SCHEDUKE_URL,
      DEFAULT_SCHEDUKE_POLL_CONFIG.rpcTimeoutMs
    );
    expect(states).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('emits unsafe synchronously without polling for non-HTTPS or malformed URLs including scheduke marker', fakeAsync(() => {
    const service = setup({});
    const badUrls = [
      'javascript:scheduke-admin-task:123',
      'http://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1',
      'data:text/html,scheduke-admin-task',
      'not-a-url',
      '',
      '   ',
    ];

    for (const rawUrl of badUrls) {
      const states: IBuildLinkResolution[] = [];
      let completed = false;
      service.resolve$(rawUrl).subscribe({
        next: s => states.push(s),
        complete: () => {
          completed = true;
        },
      });
      expect(states)
        .withContext(rawUrl)
        .toEqual([{status: 'unsafe', rawUrl}]);
      expect(completed).withContext(rawUrl).toBeTrue();
    }

    const nullStates: IBuildLinkResolution[] = [];
    service
      .resolve$(null as unknown as string)
      .subscribe(s => nullStates.push(s));
    expect(nullStates).toEqual([{status: 'unsafe', rawUrl: ''}]);

    tick(5000);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();
  }));

  it('emits ready synchronously without polling for direct non-Scheduke HTTPS URLs', fakeAsync(() => {
    const service = setup({});
    const states: IBuildLinkResolution[] = [];
    let completed = false;

    service.resolve$(`  ${LUCI_URL}  `).subscribe({
      next: s => states.push(s),
      complete: () => {
        completed = true;
      },
    });

    expect(states).toEqual([{status: 'ready', href: LUCI_URL}]);
    expect(completed).toBeTrue();
    tick(5000);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();
  }));

  it('polls Scheduke URL, ignores non-empty buildLink while isReady is false, and evaluates cache lazily via defer()', fakeAsync(() => {
    const service = setup({});
    rpcSpy.taskBuildLink.and.returnValues(
      Promise.resolve({buildLink: LUCI_URL, isReady: false}),
      Promise.resolve({buildLink: `  ${LUCI_URL}  `, isReady: true})
    );

    const obs$ = service.resolve$(` ${SCHEDUKE_URL} `);
    const states: IBuildLinkResolution[] = [];
    let completed = false;
    obs$.subscribe({
      next: s => states.push(s),
      complete: () => {
        completed = true;
      },
    });

    expect(states).toEqual([{status: 'resolving'}]);
    expect(completed).toBeFalse();
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    tick(99);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    tick(1);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledWith(
      SCHEDUKE_URL,
      FAST_CONFIG.rpcTimeoutMs
    );
    expect(states).toEqual([{status: 'resolving'}]);

    tick(199);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    tick(1);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(states).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
    expect(completed).toBeTrue();

    tick(5000);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);

    // Re-subscribing to the SAME Observable hits cache synchronously (pins defer()).
    const cachedStates: IBuildLinkResolution[] = [];
    let cachedDone = false;
    obs$.subscribe({
      next: s => cachedStates.push(s),
      complete: () => {
        cachedDone = true;
      },
    });
    expect(cachedStates).toEqual([{status: 'ready', href: LUCI_URL}]);
    expect(cachedDone).toBeTrue();
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);

    // After clearCache(), re-subscribing to the SAME Observable polls again.
    service.clearCache();
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: LUCI_URL, isReady: true});
    const refreshed: IBuildLinkResolution[] = [];
    obs$.subscribe(s => refreshed.push(s));
    expect(refreshed).toEqual([{status: 'resolving'}]);
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(3);
    expect(refreshed).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('coalesces concurrent in-flight polls for the same URL and tears down only when all subscribers leave', fakeAsync(() => {
    const service = setup({});
    rpcSpy.taskBuildLink.and.returnValues(
      Promise.resolve({buildLink: '', isReady: false}),
      Promise.resolve({buildLink: LUCI_URL, isReady: true})
    );

    const s1: IBuildLinkResolution[] = [];
    const s2: IBuildLinkResolution[] = [];
    const sub1 = service.resolve$(SCHEDUKE_URL).subscribe(v => s1.push(v));
    const sub2 = service.resolve$(SCHEDUKE_URL).subscribe(v => s2.push(v));

    expect(s1).toEqual([{status: 'resolving'}]);
    expect(s2).toEqual([{status: 'resolving'}]);

    // First poll fires ONCE for both subscribers.
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    // Unsubscribing subscriber 1 keeps subscriber 2 polling cleanly.
    sub1.unsubscribe();
    tick(200);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(s1).toEqual([{status: 'resolving'}]);
    expect(s2).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
    expect(sub2.closed).toBeTrue();

    // Unsubscribing ALL subscribers stops polling and clears inFlight.
    service.clearCache();
    rpcSpy.taskBuildLink.calls.reset();
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: '', isReady: false});
    const a = service.resolve$(SCHEDUKE_URL).subscribe();
    const b = service.resolve$(SCHEDUKE_URL).subscribe();
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    a.unsubscribe();
    b.unsubscribe();
    expect(
      (service as unknown as {inFlight: Map<string, unknown>}).inFlight.size
    ).toBe(0);
    tick(1000);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    // New subscriber after full teardown starts a fresh poll cleanly.
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: LUCI_URL, isReady: true});
    const after: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(v => after.push(v));
    expect(after).toEqual([{status: 'resolving'}]);
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(after).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('transitions from fast polling to slowPollIntervalMs after backoffAfterMs and supports slow-only mode', fakeAsync(() => {
    const service = setup({
      initialDelayMs: 100,
      pollIntervalMs: 200,
      backoffAfterMs: 550,
      slowPollIntervalMs: 1000,
      maxWaitMs: 5000,
    });
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: '', isReady: false});

    const sub = service.resolve$(SCHEDUKE_URL).subscribe();
    tick(100); // t=100 -> poll 1
    tick(200); // t=300 -> poll 2
    tick(200); // t=500 -> poll 3
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(3);

    // At t=550 fast phase ends; slow timer starts -> no poll until t=1550.
    tick(1049); // t=1549
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(3);
    tick(1); // t=1550 -> poll 4
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(4);
    tick(1000); // t=2550 -> poll 5
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(5);
    sub.unsubscribe();

    // When backoffAfterMs <= initialDelayMs, uses slowPollIntervalMs directly.
    const slowService = setup({
      initialDelayMs: 100,
      pollIntervalMs: 200,
      backoffAfterMs: 100,
      slowPollIntervalMs: 600,
      maxWaitMs: 5000,
    });
    rpcSpy.taskBuildLink.and.resolveTo({buildLink: '', isReady: false});
    const slowSub = slowService.resolve$(SCHEDUKE_URL_2).subscribe();
    tick(100); // t=100 -> poll 1
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    tick(599);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    tick(1); // t=700 -> poll 2
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    slowSub.unsubscribe();
  }));

  it('falls back without caching on invalid ready links and allows immediate re-entrant retry on fallback', fakeAsync(() => {
    const service = setup({});
    const invalidReadyLinks = [
      '',
      'javascript:alert(1)',
      'http://ci.chromium.org/b/123',
      SCHEDUKE_URL,
    ];

    for (const badLink of invalidReadyLinks) {
      rpcSpy.taskBuildLink.calls.reset();
      rpcSpy.taskBuildLink.and.resolveTo({buildLink: badLink, isReady: true});

      const states: IBuildLinkResolution[] = [];
      let completed = false;
      service.resolve$(SCHEDUKE_URL).subscribe({
        next: s => states.push(s),
        complete: () => {
          completed = true;
        },
      });
      tick(100);
      expect(states)
        .withContext(badLink)
        .toEqual([{status: 'resolving'}, {status: 'fallback'}]);
      expect(completed).withContext(badLink).toBeTrue();
    }

    // Re-entrant retry inside fallback next() must keep the new entry in inFlight
    // so a concurrent joiner shares the retry instead of starting a duplicate poll.
    rpcSpy.taskBuildLink.calls.reset();
    rpcSpy.taskBuildLink.and.returnValues(
      Promise.resolve({buildLink: '', isReady: true}),
      Promise.resolve({buildLink: LUCI_URL, isReady: true})
    );
    const retryStates: IBuildLinkResolution[] = [];
    const joinerStates: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => {
      if (s.status === 'fallback') {
        service.resolve$(SCHEDUKE_URL).subscribe(v => retryStates.push(v));
      }
    });
    tick(100);
    service.resolve$(SCHEDUKE_URL).subscribe(v => joinerStates.push(v));
    expect(retryStates).toEqual([{status: 'resolving'}]);
    expect(joinerStates).toEqual([{status: 'resolving'}]);
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(retryStates).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
    expect(joinerStates).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);

    // Null or undefined RPC payloads fall back cleanly without erroring.
    service.clearCache();
    for (const emptyRes of [null, undefined]) {
      rpcSpy.taskBuildLink.calls.reset();
      rpcSpy.taskBuildLink.and.resolveTo(
        emptyRes as unknown as {buildLink: string; isReady: boolean}
      );
      const nullStates: IBuildLinkResolution[] = [];
      let errored = false;
      let completed = false;
      service.resolve$(SCHEDUKE_URL).subscribe({
        next: s => nullStates.push(s),
        error: () => {
          errored = true;
        },
        complete: () => {
          completed = true;
        },
      });
      tick(100);
      expect(errored).withContext(String(emptyRes)).toBeFalse();
      expect(completed).withContext(String(emptyRes)).toBeTrue();
      expect(nullStates)
        .withContext(String(emptyRes))
        .toEqual([{status: 'resolving'}, {status: 'fallback'}]);
    }

    // Re-subscribing to pollSchedukeUrl resets consecutiveErrors per subscription.
    const freshService = setup({maxConsecutiveErrors: 2});
    const poll$ = (
      freshService as unknown as {
        pollSchedukeUrl(u: string): Observable<IBuildLinkResolution>;
      }
    ).pollSchedukeUrl(SCHEDUKE_URL);
    let callIdx = 0;
    rpcSpy.taskBuildLink.and.callFake(() => {
      callIdx++;
      if (callIdx === 1 || callIdx === 2) {
        return Promise.reject(new Error('transient'));
      }
      return Promise.resolve({buildLink: LUCI_URL, isReady: true});
    });
    const firstSub = poll$.subscribe();
    tick(100); // call 1 rejects -> consecutiveErrors = 1
    firstSub.unsubscribe();
    const secondStates: IBuildLinkResolution[] = [];
    poll$.subscribe(s => secondStates.push(s));
    tick(100); // call 2 rejects -> must be consecutiveErrors = 1 (not 2!)
    expect(secondStates).toEqual([{status: 'resolving'}]);
    tick(200); // call 3 succeeds -> ready
    expect(secondStates).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('falls back immediately on numeric gRPC INVALID_ARGUMENT (code 3) but treats string "3" as transient', fakeAsync(() => {
    const service = setup({maxConsecutiveErrors: 2});
    let firstCall = true;
    rpcSpy.taskBuildLink.and.callFake(() => {
      if (firstCall) {
        firstCall = false;
        return Promise.reject({code: '3', message: 'string code'});
      }
      return Promise.resolve({buildLink: LUCI_URL, isReady: true});
    });

    const stringCodeStates: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => stringCodeStates.push(s));
    tick(100);
    expect(stringCodeStates).toEqual([{status: 'resolving'}]);
    tick(200);
    expect(stringCodeStates).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);

    rpcSpy.taskBuildLink.calls.reset();
    rpcSpy.taskBuildLink.and.callFake(() =>
      Promise.reject({code: 3, message: 'invalid task_url'})
    );

    const states: IBuildLinkResolution[] = [];
    let completed = false;
    service.resolve$(SCHEDUKE_URL_2).subscribe({
      next: s => states.push(s),
      complete: () => {
        completed = true;
      },
    });

    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(states).toEqual([{status: 'resolving'}, {status: 'fallback'}]);
    expect(completed).toBeTrue();

    tick(2000);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
  }));

  it('recovers from transient errors, resets error streak on isReady:false, and falls back at maxConsecutiveErrors', fakeAsync(() => {
    const service = setup({maxConsecutiveErrors: 2, maxWaitMs: 5000});
    const responses: Array<
      () => Promise<{buildLink: string; isReady: boolean}>
    > = [
      () => Promise.reject(null),
      () => Promise.resolve({buildLink: '', isReady: false}),
      () => Promise.reject('string-err'),
      () => Promise.resolve({buildLink: '', isReady: false}),
      () => Promise.reject({}),
      () => Promise.resolve({buildLink: '', isReady: false}),
      () => Promise.reject({code: 14, message: 'unavailable'}),
      () => Promise.reject(new Error('still unavailable')),
    ];
    let idx = 0;
    rpcSpy.taskBuildLink.and.callFake(() => responses[idx++]());

    const states: IBuildLinkResolution[] = [];
    let completed = false;
    service.resolve$(SCHEDUKE_URL).subscribe({
      next: s => states.push(s),
      complete: () => {
        completed = true;
      },
    });

    tick(100);
    tick(200);
    tick(200);
    tick(200);
    tick(200);
    tick(200);
    tick(200);
    expect(states).toEqual([{status: 'resolving'}]);
    expect(completed).toBeFalse();

    tick(200);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(8);
    expect(states).toEqual([{status: 'resolving'}, {status: 'fallback'}]);
    expect(completed).toBeTrue();

    tick(5000);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(8);
  }));

  it('suppresses overlapping RPCs with exhaustMap and times out hung calls via rpcTimeoutMs', fakeAsync(() => {
    const service = setup({
      initialDelayMs: 100,
      pollIntervalMs: 200,
      rpcTimeoutMs: 450,
      maxConsecutiveErrors: 2,
      maxWaitMs: 5000,
    });

    let callCount = 0;
    rpcSpy.taskBuildLink.and.callFake(() => {
      callCount++;
      if (callCount === 1) {
        return new Promise(() => {});
      }
      return Promise.resolve({buildLink: LUCI_URL, isReady: true});
    });

    const states: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => states.push(s));

    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    tick(400);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(states).toEqual([{status: 'resolving'}]);

    tick(50);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(states).toEqual([{status: 'resolving'}]);

    tick(150);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(states).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('falls back when maxWaitMs deadline expires even while an RPC is hung in flight', fakeAsync(() => {
    const service = setup({
      initialDelayMs: 100,
      pollIntervalMs: 200,
      rpcTimeoutMs: 5000,
      maxWaitMs: 350,
    });
    rpcSpy.taskBuildLink.and.callFake(() => new Promise(() => {}));

    const states: IBuildLinkResolution[] = [];
    let completed = false;
    service.resolve$(SCHEDUKE_URL).subscribe({
      next: s => states.push(s),
      complete: () => {
        completed = true;
      },
    });

    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(states).toEqual([{status: 'resolving'}]);

    tick(250);
    expect(states).toEqual([{status: 'resolving'}, {status: 'fallback'}]);
    expect(completed).toBeTrue();

    tick(5000);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
  }));

  it('stops polling and ignores late responses when unsubscribed', fakeAsync(() => {
    const service = setup({});
    let resolveRpc!: (v: {buildLink: string; isReady: boolean}) => void;
    rpcSpy.taskBuildLink.and.returnValue(
      new Promise(resolve => {
        resolveRpc = resolve;
      })
    );

    const states: IBuildLinkResolution[] = [];
    const sub = service.resolve$(SCHEDUKE_URL).subscribe(s => states.push(s));

    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    sub.unsubscribe();
    resolveRpc({buildLink: LUCI_URL, isReady: true});
    tick(5000);

    expect(states).toEqual([{status: 'resolving'}]);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

    rpcSpy.taskBuildLink.and.resolveTo({buildLink: LUCI_URL, isReady: true});
    const later: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => later.push(s));
    expect(later).toEqual([{status: 'resolving'}]);
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
    expect(later).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('evicts strictly FIFO (even after an intermediate cache hit) when maxCacheEntries is exceeded', fakeAsync(() => {
    const service = setup({maxCacheEntries: 2});
    const results = new Map<string, string>([
      [SCHEDUKE_URL, LUCI_URL],
      [SCHEDUKE_URL_2, LUCI_URL_2],
      [SCHEDUKE_URL_3, LUCI_URL_3],
    ]);
    rpcSpy.taskBuildLink.and.callFake(url =>
      Promise.resolve({buildLink: results.get(url) ?? '', isReady: true})
    );

    service.resolve$(SCHEDUKE_URL).subscribe();
    tick(100);
    service.resolve$(SCHEDUKE_URL_2).subscribe();
    tick(100);

    // Hit URL 1 from cache before inserting URL 3 — pure FIFO still evicts URL 1.
    rpcSpy.taskBuildLink.calls.reset();
    const midHit1: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => midHit1.push(s));
    expect(midHit1).toEqual([{status: 'ready', href: LUCI_URL}]);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    service.resolve$(SCHEDUKE_URL_3).subscribe();
    tick(100);
    rpcSpy.taskBuildLink.calls.reset();

    // URL 2 and URL 3 remain cached (0 RPCs).
    const hit2: IBuildLinkResolution[] = [];
    const hit3: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL_2).subscribe(s => hit2.push(s));
    service.resolve$(SCHEDUKE_URL_3).subscribe(s => hit3.push(s));
    expect(hit2).toEqual([{status: 'ready', href: LUCI_URL_2}]);
    expect(hit3).toEqual([{status: 'ready', href: LUCI_URL_3}]);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    // URL 1 was evicted FIFO, so resolving it polls again.
    const miss1: IBuildLinkResolution[] = [];
    service.resolve$(SCHEDUKE_URL).subscribe(s => miss1.push(s));
    expect(miss1).toEqual([{status: 'resolving'}]);
    tick(100);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(miss1).toEqual([
      {status: 'resolving'},
      {status: 'ready', href: LUCI_URL},
    ]);
  }));

  it('disables caching safely when maxCacheEntries is zero or negative', fakeAsync(() => {
    for (const cap of [0, -3]) {
      const service = setup({maxCacheEntries: cap});
      rpcSpy.taskBuildLink.and.resolveTo({buildLink: LUCI_URL, isReady: true});

      service.resolve$(SCHEDUKE_URL).subscribe();
      tick(100);
      expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);

      const second: IBuildLinkResolution[] = [];
      service.resolve$(SCHEDUKE_URL).subscribe(s => second.push(s));
      expect(second)
        .withContext(`cap=${cap}`)
        .toEqual([{status: 'resolving'}]);
      tick(100);
      expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(2);
      expect(second).toEqual([
        {status: 'resolving'},
        {status: 'ready', href: LUCI_URL},
      ]);
    }
  }));
});
