import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Observable, of, Subject, throwError} from 'rxjs';
import {SatlabRpcService} from '../../services/satlab-rpc.service';
import {
  IBuildLinkResolution,
  ISchedukePollConfig,
  SCHEDUKE_POLL_CONFIG,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {BuildLinkChipComponent} from './build-link-chip.component';

const LUCI_URL =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419901';
const LUCI_URL_2 =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419902';
const SCHEDUKE_URL =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1&st=1';
const SCHEDUKE_URL_2 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-2&st=2';

describe('BuildLinkChipComponent', () => {
  let resolverSpy: jasmine.SpyObj<Pick<SchedukeBuildLinkService, 'resolve$'>>;

  function setup(
    url: string,
    resolveImpl: (u: string) => Observable<IBuildLinkResolution>,
    opts?: {
      linkTestId?: string;
      unsafeLinkTestId?: string;
      announceUpdates?: boolean;
    }
  ): ComponentFixture<BuildLinkChipComponent> {
    TestBed.resetTestingModule();
    resolverSpy = jasmine.createSpyObj('SchedukeBuildLinkService', [
      'resolve$',
    ]);
    resolverSpy.resolve$.and.callFake(resolveImpl);
    TestBed.configureTestingModule({
      imports: [BuildLinkChipComponent, NoopAnimationsModule],
      providers: [{provide: SchedukeBuildLinkService, useValue: resolverSpy}],
    });
    const fixture = TestBed.createComponent(BuildLinkChipComponent);
    if (opts?.linkTestId) {
      fixture.componentInstance.linkTestId = opts.linkTestId;
    }
    if (opts?.unsafeLinkTestId) {
      fixture.componentInstance.unsafeLinkTestId = opts.unsafeLinkTestId;
    }
    if (opts?.announceUpdates !== undefined) {
      fixture.componentInstance.announceUpdates = opts.announceUpdates;
    }
    fixture.componentInstance.url = url;
    fixture.detectChanges();
    return fixture;
  }

  function el(fixture: ComponentFixture<BuildLinkChipComponent>): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  it('renders nothing before the first resolution emits (no unsafe flash)', () => {
    const pending$ = new Subject<IBuildLinkResolution>();
    const fixture = setup(SCHEDUKE_URL, () => pending$.asObservable());

    expect(el(fixture).textContent?.trim()).toBe('');
    expect(
      el(fixture).querySelector('[data-testid="labqual-unsafe-link"]')
    ).toBeNull();
  });

  it('renders ready LUCI link with formatted label, target=_blank, and custom testid support', () => {
    const fixture = setup(
      `  ${LUCI_URL}  `,
      () => of({status: 'ready', href: LUCI_URL}),
      {linkTestId: 'custom-build-link'}
    );

    expect(fixture.componentInstance.url).toBe(LUCI_URL);
    const link = el(fixture).querySelector<HTMLAnchorElement>(
      '[data-testid="custom-build-link"]'
    );
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(LUCI_URL);
    expect(link?.getAttribute('title')).toBe(LUCI_URL);
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(link?.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link?.textContent).toContain('Job b8723419901');
  });

  it('transitions live from resolving spinner to ready LUCI link without leaking Swarming URL', () => {
    const stream$ = new Subject<IBuildLinkResolution>();
    const fixture = setup(SCHEDUKE_URL, () => stream$.asObservable());

    stream$.next({status: 'resolving'});
    fixture.detectChanges();

    const resolving = el(fixture).querySelector(
      '[data-testid="labqual-link-resolving"]'
    );
    expect(resolving).not.toBeNull();
    expect(resolving?.getAttribute('aria-live')).toBe('polite');
    expect(resolving?.textContent).toContain('Waiting for job link...');
    expect(resolving?.querySelector('mat-spinner')).not.toBeNull();
    expect(el(fixture).querySelector('a')).toBeNull();
    expect(el(fixture).textContent).not.toContain('scheduke-admin-task');

    stream$.next({status: 'ready', href: LUCI_URL});
    fixture.detectChanges();

    expect(
      el(fixture).querySelector('[data-testid="labqual-link-resolving"]')
    ).toBeNull();
    const link = el(fixture).querySelector<HTMLAnchorElement>(
      '[data-testid="labqual-build-link"]'
    );
    expect(link).not.toBeNull();
    expect(link?.getAttribute('href')).toBe(LUCI_URL);
    expect(link?.textContent).toContain('Job b8723419901');
  });

  it('renders fallback text with aria-live, updated copy/title, and suppresses aria-live when announceUpdates is false', () => {
    const fixture = setup(SCHEDUKE_URL, () => of({status: 'fallback'}));

    const fallback = el(fixture).querySelector(
      '[data-testid="labqual-link-fallback"]'
    );
    expect(fallback).not.toBeNull();
    expect(fallback?.getAttribute('aria-live')).toBe('polite');
    expect(fallback?.getAttribute('title')).toBe(
      "Job link isn't ready yet. Open View Jobs to check status."
    );
    expect(fallback?.textContent?.trim()).toBe('Queued \u2014 check View Jobs');
    expect(el(fixture).querySelector('a')).toBeNull();
    expect(el(fixture).innerHTML).not.toContain('scheduke-admin-task');
    expect(el(fixture).innerHTML).not.toContain('chromeos-swarming');

    const quiet = setup(SCHEDUKE_URL, () => of({status: 'resolving'}), {
      announceUpdates: false,
    });
    expect(
      el(quiet)
        .querySelector('[data-testid="labqual-link-resolving"]')
        ?.getAttribute('aria-live')
    ).toBeNull();

    const quietFallback = setup(SCHEDUKE_URL, () => of({status: 'fallback'}), {
      announceUpdates: false,
    });
    expect(
      el(quietFallback)
        .querySelector('[data-testid="labqual-link-fallback"]')
        ?.getAttribute('aria-live')
    ).toBeNull();
  });

  it('falls back safely when resolver throws and remains subscribed for subsequent URL updates', () => {
    const fixture = setup(SCHEDUKE_URL, url =>
      url === SCHEDUKE_URL
        ? throwError(() => new Error('unexpected error'))
        : of({status: 'ready', href: LUCI_URL})
    );

    expect(
      el(fixture).querySelector('[data-testid="labqual-link-fallback"]')
        ?.textContent
    ).toContain('Queued \u2014 check View Jobs');

    fixture.componentInstance.url = LUCI_URL;
    fixture.detectChanges();
    expect(
      el(fixture).querySelector('[data-testid="labqual-build-link"]')
        ?.textContent
    ).toContain('Job b8723419901');
  });

  it('renders a neutral "unavailable" chip for an unsafe link without its raw URL, with custom testid, and normalizes null url', () => {
    const fixture = setup(
      'javascript:alert(1)',
      rawUrl => of({status: 'unsafe', rawUrl}),
      {unsafeLinkTestId: 'custom-unsafe'}
    );

    const unsafe = el(fixture).querySelector('[data-testid="custom-unsafe"]');
    expect(unsafe?.textContent?.trim()).toBe(
      'Job link unavailable \u2014 check View Jobs'
    );
    expect(unsafe?.classList.contains('link-status')).toBeTrue();
    expect(el(fixture).innerHTML).not.toContain('javascript:');
    expect(el(fixture).textContent).not.toContain('Blocked');
    expect(el(fixture).querySelector('a')).toBeNull();

    fixture.componentInstance.url = null as unknown as string;
    fixture.detectChanges();
    expect(fixture.componentInstance.url).toBe('');
    expect(resolverSpy.resolve$).toHaveBeenCalledWith('');
  });

  it('trims and deduplicates identical url updates, cancels previous poller on url change, and cleans up on destroy', () => {
    const stream1$ = new Subject<IBuildLinkResolution>();
    const stream2$ = new Subject<IBuildLinkResolution>();
    const fixture = setup(SCHEDUKE_URL, url =>
      url === SCHEDUKE_URL ? stream1$.asObservable() : stream2$.asObservable()
    );

    expect(resolverSpy.resolve$).toHaveBeenCalledTimes(1);
    expect(stream1$.observed).toBeTrue();

    // Whitespace-padded identical URL keeps the existing poller alive.
    fixture.componentInstance.url = `  ${SCHEDUKE_URL}  `;
    fixture.detectChanges();
    expect(resolverSpy.resolve$).toHaveBeenCalledTimes(1);
    expect(stream1$.observed).toBeTrue();

    fixture.componentInstance.url = SCHEDUKE_URL_2;
    fixture.detectChanges();
    expect(resolverSpy.resolve$).toHaveBeenCalledTimes(2);
    expect(stream1$.observed).toBeFalse();
    expect(stream2$.observed).toBeTrue();

    fixture.destroy();
    expect(stream2$.observed).toBeFalse();
  });

  it('handles A -> B -> A mid-flight swaps under fakeAsync with real SchedukeBuildLinkService', fakeAsync(() => {
    TestBed.resetTestingModule();
    const rpcSpy = jasmine.createSpyObj<
      Pick<SatlabRpcService, 'taskBuildLink'>
    >('SatlabRpcService', ['taskBuildLink']);
    rpcSpy.taskBuildLink.and.callFake(url =>
      Promise.resolve({
        buildLink: url === SCHEDUKE_URL ? LUCI_URL : LUCI_URL_2,
        isReady: true,
      })
    );
    const fastCfg: ISchedukePollConfig = {
      initialDelayMs: 100,
      pollIntervalMs: 200,
      backoffAfterMs: 10_000,
      slowPollIntervalMs: 1000,
      maxWaitMs: 5000,
      maxConsecutiveErrors: 3,
      rpcTimeoutMs: 500,
      maxCacheEntries: 8,
    };
    TestBed.configureTestingModule({
      imports: [BuildLinkChipComponent, NoopAnimationsModule],
      providers: [
        {provide: SatlabRpcService, useValue: rpcSpy},
        {provide: SCHEDUKE_POLL_CONFIG, useValue: fastCfg},
      ],
    });
    const fixture = TestBed.createComponent(BuildLinkChipComponent);
    fixture.componentInstance.url = SCHEDUKE_URL;
    fixture.detectChanges();
    tick(50);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    // Swap A -> B mid-flight cancels A's timer before 100ms.
    fixture.componentInstance.url = SCHEDUKE_URL_2;
    fixture.detectChanges();
    tick(50);
    expect(rpcSpy.taskBuildLink).not.toHaveBeenCalled();

    // Swap B -> A mid-flight cancels B's timer and starts A fresh.
    fixture.componentInstance.url = SCHEDUKE_URL;
    fixture.detectChanges();
    tick(100);
    fixture.detectChanges();

    expect(rpcSpy.taskBuildLink).toHaveBeenCalledTimes(1);
    expect(rpcSpy.taskBuildLink).toHaveBeenCalledWith(SCHEDUKE_URL, 500);
    expect(
      el(fixture).querySelector('[data-testid="labqual-build-link"]')
        ?.textContent
    ).toContain('Job b8723419901');
  }));
});
