import {TestBed} from '@angular/core/testing';
import {
  PrefetchArtifactsRequest,
  PrefetchArtifactsResponse,
  RunRequest,
  RunResponse,
} from './satlabrpc_pb';
import {PrefetchProgress, RunService} from './run.service';

type StreamListeners = {
  data?: (resp: PrefetchArtifactsResponse) => void;
  error?: (err: unknown) => void;
  end?: () => void;
};

function createFakeStream() {
  const listeners: StreamListeners = {};
  const cancelSpy = jasmine.createSpy('cancel');
  const stream = {
    on(event: keyof StreamListeners, cb: never) {
      listeners[event] = cb;
      return stream;
    },
    cancel: cancelSpy,
  };
  return {stream, listeners, cancelSpy};
}

describe('RunService', () => {
  let service: RunService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(RunService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('streams prefetch progress updates and builds request fields', () => {
    const {stream, listeners, cancelSpy} = createFakeStream();
    let capturedReq: PrefetchArtifactsRequest | undefined;
    const fakeClient = {
      prefetchArtifacts: jasmine
        .createSpy('prefetchArtifacts')
        .and.callFake((req: PrefetchArtifactsRequest) => {
          capturedReq = req;
          return stream;
        }),
    };
    (service as unknown as {client: unknown}).client = fakeClient;

    const received: PrefetchProgress[] = [];
    let completed = false;

    service
      .prefetchArtifacts({
        build: '15900000',
        target: 'brya-trunk_staging-user',
        useSignedImage: true,
        testBuild: '15901438',
        testTarget: 'desktop_test_suites_x86_64',
        tagIncludes: ['suite:cts'],
        testNameIncludes: ['tradefed.cts.CtsFoo'],
      })
      .subscribe({
        next: progress => received.push(progress),
        complete: () => {
          completed = true;
        },
      });

    expect(capturedReq).toBeDefined();
    expect(capturedReq!.getBuild()).toBe('15900000');
    expect(capturedReq!.getTarget()).toBe('brya-trunk_staging-user');
    expect(capturedReq!.getUseSignedImage()).toBeTrue();
    expect(capturedReq!.getTestBuild()).toBe('15901438');
    expect(capturedReq!.getTestTarget()).toBe('desktop_test_suites_x86_64');
    expect(capturedReq!.getTagIncludesList()).toEqual(['suite:cts']);
    expect(capturedReq!.getTestNameIncludesList()).toEqual([
      'tradefed.cts.CtsFoo',
    ]);

    const msg = new PrefetchArtifactsResponse()
      .setFileName('android-cts.zip')
      .setStage(PrefetchArtifactsResponse.Stage.CACHING)
      .setPercent(42)
      .setBytesDone(420)
      .setBytesTotal(1000)
      .setMessage('Caching android-cts.zip... 42%')
      .setArtifactIndex(2)
      .setArtifactCount(2);

    listeners.data!(msg);
    listeners.end!();

    expect(received.length).toBe(1);
    expect(received[0]).toEqual({
      fileName: 'android-cts.zip',
      stage: PrefetchArtifactsResponse.Stage.CACHING,
      percent: 42,
      bytesDone: 420,
      bytesTotal: 1000,
      message: 'Caching android-cts.zip... 42%',
      artifactIndex: 2,
      artifactCount: 2,
    });
    expect(completed).toBeTrue();
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it('cancels stream when unsubscribed before completion', () => {
    const {stream, cancelSpy} = createFakeStream();
    (service as unknown as {client: unknown}).client = {
      prefetchArtifacts: jasmine
        .createSpy('prefetchArtifacts')
        .and.returnValue(stream),
    };

    const sub = service
      .prefetchArtifacts({build: '15900000', target: 'brya-userdebug'})
      .subscribe();
    sub.unsubscribe();

    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('forwards maxRetries and retryFailureType in run request and clears failure type when maxRetries is 0', async () => {
    const captured: RunRequest[] = [];
    (service as unknown as {client: unknown}).client = {
      run: jasmine.createSpy('run').and.callFake((req: RunRequest) => {
        captured.push(req);
        return Promise.resolve(new RunResponse().setLink('https://link'));
      }),
    };

    await new Promise<void>(resolve => {
      service
        .run({
          os: 'android',
          board: 'brya',
          pool: 'pool1',
          target: 'brya-userdebug',
          build: '15900000',
          testOptions: {
            mode: 'ANDROID_BUILD',
            buildValues: {
              branch: 'git_cts',
              target: 'desktop_test_suites_x86_64',
              build: '15901438',
            },
          },
          tags: {},
          run: {kind: 'suite', name: 'suite:cts'},
          advanceSettings: {
            cft: true,
            maxRetries: 2,
            retryFailureType: 'provision,infra',
          },
        })
        .subscribe(() => resolve());
    });

    expect(captured[0].getSettings()!.getMaxRetries()).toBe(2);
    expect(captured[0].getSettings()!.getRetryFailureType()).toBe(
      'provision,infra'
    );

    await new Promise<void>(resolve => {
      service
        .run({
          os: 'android',
          board: 'brya',
          pool: 'pool1',
          target: 'brya-userdebug',
          build: '15900000',
          testOptions: {
            mode: 'ANDROID_BUILD',
            buildValues: {
              branch: 'git_cts',
              target: 'desktop_test_suites_x86_64',
              build: '15901438',
            },
          },
          tags: {},
          run: {kind: 'suite', name: 'suite:cts'},
          advanceSettings: {
            cft: true,
            maxRetries: 0,
            retryFailureType: 'infra',
          },
        })
        .subscribe(() => resolve());
    });

    expect(captured[1].getSettings()!.getMaxRetries()).toBe(0);
    expect(captured[1].getSettings()!.getRetryFailureType()).toBe('');
  });
});
