import {inject, Injectable, InjectionToken} from '@angular/core';
import {
  catchError,
  concat,
  defer,
  exhaustMap,
  filter,
  finalize,
  from,
  map,
  merge,
  Observable,
  of,
  ReplaySubject,
  share,
  startWith,
  take,
  takeUntil,
  tap,
  timeout,
  timer,
} from 'rxjs';
import {toSafeHttpsUrl} from '../models/presets';
import {isSchedukeTaskURL} from '../utils/scheduke_task_link';
import {SatlabRpcService} from './satlab-rpc.service';

const GRPC_INVALID_ARGUMENT_CODE = 3;

/** Maximum 32-bit signed integer delay accepted by browser `setTimeout`. */
export const MAX_TIMER_MS = 2_147_483_647;

/** Maximum 8-digit millisecond value accepted by gRPC `grpc-timeout`. */
export const MAX_RPC_TIMEOUT_MS = 99_999_999;

export interface ISchedukePollConfig {
  readonly initialDelayMs: number;
  readonly pollIntervalMs: number;
  readonly backoffAfterMs: number;
  readonly slowPollIntervalMs: number;
  readonly maxWaitMs: number;
  readonly maxConsecutiveErrors: number;
  readonly rpcTimeoutMs: number;
  readonly maxCacheEntries: number;
}

export const DEFAULT_SCHEDUKE_POLL_CONFIG: ISchedukePollConfig = {
  initialDelayMs: 2000,
  pollIntervalMs: 3000,
  backoffAfterMs: 60_000,
  slowPollIntervalMs: 15_000,
  maxWaitMs: 30 * 60 * 1000,
  maxConsecutiveErrors: 10,
  rpcTimeoutMs: 15_000,
  maxCacheEntries: 64,
};

export const SCHEDUKE_POLL_CONFIG = new InjectionToken<ISchedukePollConfig>(
  'SCHEDUKE_POLL_CONFIG',
  {providedIn: 'root', factory: () => DEFAULT_SCHEDUKE_POLL_CONFIG}
);

export type IBuildLinkResolution =
  | {readonly status: 'ready'; readonly href: string}
  | {readonly status: 'resolving'}
  | {readonly status: 'fallback'}
  | {readonly status: 'unsafe'; readonly rawUrl: string};

type Resolution$ = Observable<IBuildLinkResolution>;

type PollEvent =
  | {
      readonly kind: 'ok';
      readonly res?: {buildLink: string; isReady: boolean} | null;
    }
  | {readonly kind: 'err'; readonly err: unknown};

interface IPollEvaluation {
  readonly resolution: IBuildLinkResolution | null;
  readonly consecutiveErrors: number;
}

function clampMs(
  value: number,
  fallback: number,
  allowZero = false,
  max = MAX_TIMER_MS
): number {
  if (!Number.isFinite(value) || (allowZero ? value < 0 : value < 1)) {
    return fallback;
  }
  return Math.min(Math.floor(value), max) || 0;
}

/** Validates, floors, and clamps poll config overrides to safe ranges. */
export function sanitizePollConfig(
  raw: ISchedukePollConfig
): ISchedukePollConfig {
  const def = DEFAULT_SCHEDUKE_POLL_CONFIG;
  return {
    initialDelayMs: clampMs(raw.initialDelayMs, def.initialDelayMs, true),
    pollIntervalMs: clampMs(raw.pollIntervalMs, def.pollIntervalMs),
    backoffAfterMs: clampMs(raw.backoffAfterMs, def.backoffAfterMs, true),
    slowPollIntervalMs: clampMs(raw.slowPollIntervalMs, def.slowPollIntervalMs),
    maxWaitMs: clampMs(raw.maxWaitMs, def.maxWaitMs),
    maxConsecutiveErrors:
      Number.isFinite(raw.maxConsecutiveErrors) && raw.maxConsecutiveErrors >= 1
        ? Math.floor(raw.maxConsecutiveErrors)
        : def.maxConsecutiveErrors,
    rpcTimeoutMs: clampMs(
      raw.rpcTimeoutMs,
      def.rpcTimeoutMs,
      false,
      MAX_RPC_TIMEOUT_MS
    ),
    maxCacheEntries: Number.isFinite(raw.maxCacheEntries)
      ? Math.max(0, Math.floor(raw.maxCacheEntries))
      : def.maxCacheEntries,
  };
}

function isInvalidArgumentError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as {code?: unknown}).code === GRPC_INVALID_ARGUMENT_CODE
  );
}

function validateResolvedBuildLink(buildLink: string): string | null {
  const safeHref = toSafeHttpsUrl(buildLink);
  return safeHref && !isSchedukeTaskURL(safeHref) ? safeHref : null;
}

function evaluatePollEvent(
  event: PollEvent,
  consecutiveErrors: number,
  maxConsecutiveErrors: number
): IPollEvaluation {
  if (event.kind === 'ok') {
    if (!event.res) {
      return {resolution: {status: 'fallback'}, consecutiveErrors: 0};
    }
    if (!event.res.isReady) {
      return {resolution: null, consecutiveErrors: 0};
    }
    const safeHref = validateResolvedBuildLink(event.res.buildLink);
    return {
      resolution: safeHref
        ? {status: 'ready', href: safeHref}
        : {status: 'fallback'},
      consecutiveErrors: 0,
    };
  }

  const nextErrors = consecutiveErrors + 1;
  if (isInvalidArgumentError(event.err) || nextErrors >= maxConsecutiveErrors) {
    return {resolution: {status: 'fallback'}, consecutiveErrors: nextErrors};
  }
  return {resolution: null, consecutiveErrors: nextErrors};
}

function createPollTicks$(config: ISchedukePollConfig): Observable<number> {
  const {initialDelayMs, pollIntervalMs, backoffAfterMs, slowPollIntervalMs} =
    config;
  if (backoffAfterMs > initialDelayMs) {
    return concat(
      timer(initialDelayMs, pollIntervalMs).pipe(
        takeUntil(timer(backoffAfterMs))
      ),
      timer(slowPollIntervalMs, slowPollIntervalMs)
    );
  }
  return timer(initialDelayMs, slowPollIntervalMs);
}

/** Polls `TaskBuildLink` for Scheduke URLs until a direct LUCI URL is ready. */
@Injectable({providedIn: 'root'})
export class SchedukeBuildLinkService {
  private readonly rpc = inject(SatlabRpcService);
  private readonly config = sanitizePollConfig(inject(SCHEDUKE_POLL_CONFIG));
  private readonly resolvedCache = new Map<string, string>();
  private readonly inFlight = new Map<string, Resolution$>();

  /** Clears cached Scheduke -> LUCI build link resolutions. */
  clearCache(): void {
    this.resolvedCache.clear();
  }

  /** Resolves `url` to `unsafe`, `ready`, or a shared backoff poll stream. */
  resolve$(url: string): Resolution$ {
    return defer(() => {
      const rawUrl = url ?? '';
      const safeUrl = toSafeHttpsUrl(rawUrl);
      if (!safeUrl) {
        return of<IBuildLinkResolution>({status: 'unsafe', rawUrl});
      }
      if (!isSchedukeTaskURL(safeUrl)) {
        return of<IBuildLinkResolution>({status: 'ready', href: safeUrl});
      }
      const cached = this.resolvedCache.get(safeUrl);
      if (cached) {
        return of<IBuildLinkResolution>({status: 'ready', href: cached});
      }
      return this.getOrStartPoll(safeUrl);
    });
  }

  private getOrStartPoll(safeUrl: string): Resolution$ {
    const existing = this.inFlight.get(safeUrl);
    if (existing) {
      return existing;
    }
    const deleteIfCurrent = (): void => {
      if (this.inFlight.get(safeUrl) === shared$) {
        this.inFlight.delete(safeUrl);
      }
    };
    const shared$ = this.pollSchedukeUrl(safeUrl).pipe(
      tap(res => {
        if (res.status === 'ready') {
          this.cacheResolvedUrl(safeUrl, res.href);
          deleteIfCurrent();
        } else if (res.status === 'fallback') {
          deleteIfCurrent();
        }
      }),
      finalize(deleteIfCurrent),
      share({
        connector: () => new ReplaySubject<IBuildLinkResolution>(1),
        resetOnRefCountZero: true,
        resetOnComplete: true,
        resetOnError: true,
      })
    );
    this.inFlight.set(safeUrl, shared$);
    return shared$;
  }

  private pollSchedukeUrl(safeUrl: string): Resolution$ {
    return defer(() => {
      const {maxWaitMs, maxConsecutiveErrors} = this.config;
      let consecutiveErrors = 0;
      const polls$ = createPollTicks$(this.config).pipe(
        exhaustMap(() => this.fetchBuildLink(safeUrl)),
        map(event => {
          const outcome = evaluatePollEvent(
            event,
            consecutiveErrors,
            maxConsecutiveErrors
          );
          consecutiveErrors = outcome.consecutiveErrors;
          return outcome.resolution;
        }),
        filter((res): res is IBuildLinkResolution => res !== null)
      );
      const deadline$ = timer(maxWaitMs).pipe(
        map((): IBuildLinkResolution => ({status: 'fallback'}))
      );
      return merge(polls$, deadline$).pipe(
        take(1),
        startWith<IBuildLinkResolution>({status: 'resolving'})
      );
    });
  }

  private fetchBuildLink(safeUrl: string): Observable<PollEvent> {
    const timeoutMs = this.config.rpcTimeoutMs;
    return defer(() => from(this.rpc.taskBuildLink(safeUrl, timeoutMs))).pipe(
      timeout(timeoutMs),
      map((res): PollEvent => ({kind: 'ok', res})),
      catchError((err: unknown) => of<PollEvent>({kind: 'err', err}))
    );
  }

  private cacheResolvedUrl(taskUrl: string, buildHref: string): void {
    const maxEntries = this.config.maxCacheEntries;
    if (maxEntries <= 0) {
      return;
    }
    while (this.resolvedCache.size >= maxEntries) {
      const oldestKey = this.resolvedCache.keys().next().value as string;
      this.resolvedCache.delete(oldestKey);
    }
    this.resolvedCache.set(taskUrl, buildHref);
  }
}
