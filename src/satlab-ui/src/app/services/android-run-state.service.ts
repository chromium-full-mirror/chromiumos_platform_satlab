import {Injectable, OnDestroy, Signal, signal} from '@angular/core';
import {
  BehaviorSubject,
  concatWith,
  defer,
  finalize,
  ignoreElements,
  Observable,
  Subscription,
  tap,
} from 'rxjs';
import {LoadingState} from 'app/run_suite/common/loading/loading.component';
import {NotificationService} from './notification.service';
import {
  PrefetchArtifactsParams,
  RunAndroidOSRequest,
  RunService,
} from './run.service';
import {PrefetchArtifactsResponse} from './satlabrpc_pb';

export type AndroidRunTab = 'suite' | 'test' | 'testplan';

export interface StartAndroidRunParams {
  tab: AndroidRunTab;
  runRequest: RunAndroidOSRequest;
  prefetchRequest?: PrefetchArtifactsParams;
}

const IDLE_STATE: LoadingState = {show: false, message: ''};

/**
 * Root-scoped service that owns the active Android Run (and optional artifact
 * prefetch) subscription and progress state so caching survives in-app page
 * navigation and resumes displaying live progress when the user returns.
 */
@Injectable({
  providedIn: 'root',
})
export class AndroidRunStateService implements OnDestroy {
  private readonly stateSubject = new BehaviorSubject<LoadingState>(IDLE_STATE);
  private readonly stateSignal = signal<LoadingState>(IDLE_STATE);
  private activeSub?: Subscription;
  private activeRunId = 0;

  public readonly loadingState: Signal<LoadingState> =
    this.stateSignal.asReadonly();
  public readonly loading$: Observable<LoadingState> =
    this.stateSubject.asObservable();

  constructor(
    private runService: RunService,
    private notification: NotificationService
  ) {}

  ngOnDestroy(): void {
    this.activeRunId++;
    this.activeSub?.unsubscribe();
    this.activeSub = undefined;
  }

  public startRun(params: StartAndroidRunParams): void {
    const {tab, runRequest, prefetchRequest} = params;
    const prefetch = !!prefetchRequest;
    const initialMsg = prefetch
      ? 'Prefetching artifacts...'
      : `Running ${tab}...`;

    const runId = ++this.activeRunId;
    this.activeSub?.unsubscribe();
    this.activeSub = undefined;
    this.setState({
      show: true,
      message: initialMsg,
      cancellable: prefetch,
    });

    const runAction$ = prefetchRequest
      ? this.runService.prefetchArtifacts(prefetchRequest).pipe(
          tap(progress => {
            const prefix =
              progress.artifactCount > 1
                ? `[${progress.artifactIndex}/${progress.artifactCount}] `
                : '';
            const hasPercent =
              progress.stage === PrefetchArtifactsResponse.Stage.CACHING ||
              progress.stage === PrefetchArtifactsResponse.Stage.VERIFYING;
            this.setState({
              show: true,
              message: `${prefix}${
                progress.message || 'Prefetching artifacts...'
              }`,
              progress: hasPercent ? progress.percent : undefined,
              cancellable: true,
            });
          }),
          ignoreElements(),
          concatWith(
            defer(() => {
              this.setState({
                show: true,
                message: `Running ${tab}...`,
                cancellable: false,
              });
              return this.runService.run(runRequest);
            })
          )
        )
      : defer(() => this.runService.run(runRequest));

    const sub = runAction$
      .pipe(
        finalize(() => {
          if (this.activeRunId === runId) {
            this.activeSub = undefined;
            this.setState(IDLE_STATE);
          }
        })
      )
      .subscribe({
        next: buildLink => {
          this.notification.info(
            [`Triggering ${tab} succeed! Link:`, {type: 'url', url: buildLink}],
            {dismiss: false}
          );
        },
        error: e => {
          const msg =
            e &&
            typeof e === 'object' &&
            'message' in e &&
            typeof (e as {message: unknown}).message === 'string'
              ? (e as {message: string}).message
              : '';
          const errMsg = msg || String(e);
          this.notification.error(`Trigger job failed: ${errMsg}`, {
            dismiss: false,
          });
        },
      });

    if (this.activeRunId === runId && !sub.closed) {
      this.activeSub = sub;
    }
  }

  public cancel(): void {
    if (!this.activeSub || !this.stateSignal().cancellable) {
      return;
    }
    this.activeRunId++;
    const sub = this.activeSub;
    this.activeSub = undefined;
    sub.unsubscribe();
    this.setState(IDLE_STATE);
    this.notification.info('Prefetch cancelled.');
  }

  private setState(state: LoadingState): void {
    this.stateSignal.set(state);
    this.stateSubject.next(state);
  }
}
