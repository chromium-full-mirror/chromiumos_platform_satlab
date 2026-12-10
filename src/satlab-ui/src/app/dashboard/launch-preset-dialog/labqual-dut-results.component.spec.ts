import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Observable, of, Subject} from 'rxjs';
import {IDutLaunchProgress, toSafeHttpsUrl} from '../../models/presets';
import {
  IBuildLinkResolution,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {isSchedukeTaskURL} from '../../utils/scheduke_task_link';
import {LabqualDutResultsComponent} from './labqual-dut-results.component';

const SCHEDUKE_DUT1 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1&st=1';
const SCHEDUKE_DUT2 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-2&st=2';
const LUCI_DUT1 =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419901';

function createHermeticResolver(): Pick<SchedukeBuildLinkService, 'resolve$'> {
  return {
    resolve$(url: string): Observable<IBuildLinkResolution> {
      const rawUrl = url ?? '';
      const safeUrl = toSafeHttpsUrl(rawUrl);
      if (!safeUrl) {
        return of({status: 'unsafe', rawUrl});
      }
      if (isSchedukeTaskURL(safeUrl)) {
        return of({status: 'resolving'});
      }
      return of({status: 'ready', href: safeUrl});
    },
  };
}

describe('LabqualDutResultsComponent', () => {
  function create(
    rows: readonly IDutLaunchProgress[],
    retryDisabled = false,
    resolver: Pick<
      SchedukeBuildLinkService,
      'resolve$'
    > = createHermeticResolver(),
    beforeDetect?: (comp: LabqualDutResultsComponent) => void
  ): ComponentFixture<LabqualDutResultsComponent> {
    TestBed.configureTestingModule({
      imports: [LabqualDutResultsComponent, NoopAnimationsModule],
      providers: [{provide: SchedukeBuildLinkService, useValue: resolver}],
    });
    const fixture = TestBed.createComponent(LabqualDutResultsComponent);
    beforeDetect?.(fixture.componentInstance);
    fixture.componentInstance.rows = rows;
    fixture.componentInstance.retryDisabled = retryDisabled;
    fixture.detectChanges();
    return fixture;
  }

  it('sets aria-live="polite" and renders singular/plural summary text', () => {
    const single = create([{dutHostname: 'dut-1', state: 'launched'}]);
    const container = (single.nativeElement as HTMLElement).querySelector(
      '[data-testid="labqual-dut-results"]'
    );
    expect(container?.getAttribute('aria-live')).toBe('polite');
    expect(
      (single.nativeElement as HTMLElement).querySelector(
        '[data-testid="labqual-summary"]'
      )?.textContent
    ).toContain('Launched on 1 of 1 DUT');

    TestBed.resetTestingModule();
    const multi = create([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'launching'},
      {dutHostname: 'dut-3', state: 'pending'},
    ]);
    expect(
      (multi.nativeElement as HTMLElement).querySelector(
        '[data-testid="labqual-summary"]'
      )?.textContent
    ).toContain('Launched on 1 of 3 DUTs');
  });

  it('renders pending, launching, launched (with build links), and failed (with error & retry) rows', () => {
    const fixture = create([
      {dutHostname: 'dut-1', state: 'pending'},
      {dutHostname: 'dut-2', state: 'launching'},
      {
        dutHostname: 'dut-3',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [
            'https://ci.chromium.org/ui/b/8723419901',
            'javascript:alert(1)',
          ],
          cliPreview: 'shivas labqual dut-3',
        },
      },
      {
        dutHostname: 'dut-4',
        state: 'failed',
        error: 'DUT is not ready',
      },
    ]);

    const el = fixture.nativeElement as HTMLElement;
    const rows = el.querySelectorAll('[data-testid="labqual-dut-row"]');
    expect(rows.length).toBe(4);
    expect(
      rows[0].querySelector('[data-testid="labqual-row-state"]')?.textContent
    ).toContain('Pending');
    expect(
      rows[1].querySelector('[data-testid="labqual-row-spinner"]')
    ).not.toBeNull();
    expect(
      rows[1].querySelector('[data-testid="labqual-row-state"]')?.textContent
    ).toContain('Launching...');
    expect(
      rows[2].querySelector('[data-testid="labqual-build-link"]')?.textContent
    ).toContain('LUCI build b8723419901');
    expect(
      rows[2].querySelector('[data-testid="labqual-unsafe-link"]')?.textContent
    ).toContain('Blocked non-HTTPS link');
    expect(
      rows[3].querySelector('[data-testid="labqual-row-error"]')?.textContent
    ).toContain('DUT is not ready');
    expect(
      rows[3]
        .querySelector('[data-testid="labqual-row-error"]')
        ?.getAttribute('role')
    ).toBeNull();

    const retried: string[] = [];
    fixture.componentInstance.retryDut.subscribe(host => retried.push(host));
    const retryBtn = rows[3].querySelector<HTMLButtonElement>(
      '[data-testid="labqual-retry-btn"]'
    )!;
    expect(retryBtn.disabled).toBeFalse();
    expect(retryBtn.getAttribute('aria-label')).toBe('Retry dut-4');
    expect(
      rows[2]
        .querySelector('[data-testid="labqual-row-hostname"]')
        ?.getAttribute('title')
    ).toBe('dut-3');
    expect(
      rows[2].querySelector('[data-testid="labqual-row-state"]')?.classList
    ).toContain('whitespace-nowrap');
    expect(fixture.componentInstance.focusRetry('dut-4')).toBeTrue();
    expect(fixture.componentInstance.focusRetry('missing-dut')).toBeFalse();
    retryBtn.click();
    expect(retried).toEqual(['dut-4']);
  });

  it('disables retry buttons when retryDisabled is true', () => {
    const fixture = create(
      [{dutHostname: 'dut-1', state: 'failed', error: 'boom'}],
      true
    );
    const retryBtn = (
      fixture.nativeElement as HTMLElement
    ).querySelector<HTMLButtonElement>('[data-testid="labqual-retry-btn"]')!;
    expect(retryBtn.disabled).toBeTrue();
    expect(fixture.componentInstance.focusRetry('dut-1')).toBeFalse();
  });

  it('tracks rows by dutHostname and links by index and url', () => {
    const fixture = create([{dutHostname: 'dut-1', state: 'pending'}]);
    const api = fixture.componentInstance as unknown as {
      trackRow(index: number, row: IDutLaunchProgress): string;
      trackLink(index: number, link: string): string;
    };
    expect(api.trackRow(0, {dutHostname: 'dut-1', state: 'pending'})).toBe(
      'dut-1'
    );
    expect(api.trackLink(0, LUCI_DUT1)).toBe(`0:${LUCI_DUT1}`);
    expect(api.trackLink(1, LUCI_DUT1)).toBe(`1:${LUCI_DUT1}`);
  });

  it('tracks build links with trackLink, suppresses nested aria-live, and keeps DUT 1 poller alive across DUT 2 updates', () => {
    const dut1Stream$ = new Subject<IBuildLinkResolution>();
    const dut2Stream$ = new Subject<IBuildLinkResolution>();
    const resolver = jasmine.createSpyObj<
      Pick<SchedukeBuildLinkService, 'resolve$'>
    >('SchedukeBuildLinkService', ['resolve$']);
    resolver.resolve$.and.callFake(
      (url: string): Observable<IBuildLinkResolution> =>
        url === SCHEDUKE_DUT1
          ? dut1Stream$.asObservable()
          : url === SCHEDUKE_DUT2
          ? dut2Stream$.asObservable()
          : of({status: 'fallback'})
    );

    let trackLinkSpy!: jasmine.Spy<(index: number, link: string) => string>;
    const fixture = create(
      [
        {
          dutHostname: 'dut-1',
          state: 'launched',
          result: {
            presetId: 'p-lq',
            buildLinks: [SCHEDUKE_DUT1],
            cliPreview: 'shivas labqual dut-1',
          },
        },
        {dutHostname: 'dut-2', state: 'launching'},
      ],
      false,
      resolver,
      comp => {
        trackLinkSpy = spyOn(
          comp as unknown as {
            trackLink(index: number, link: string): string;
          },
          'trackLink'
        ).and.callThrough();
      }
    );

    dut1Stream$.next({status: 'resolving'});
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const dut1ChipBefore = el
      .querySelectorAll('[data-testid="labqual-dut-row"]')[0]
      .querySelector('app-build-link-chip');
    expect(dut1ChipBefore).not.toBeNull();
    expect(trackLinkSpy).toHaveBeenCalledWith(0, SCHEDUKE_DUT1);
    expect(resolver.resolve$).toHaveBeenCalledTimes(1);
    expect(resolver.resolve$).toHaveBeenCalledWith(SCHEDUKE_DUT1);
    expect(dut1Stream$.observed).toBeTrue();
    const resolvingChip = el.querySelector(
      '[data-testid="labqual-link-resolving"]'
    );
    expect(resolvingChip?.textContent).toContain('Waiting for LUCI build...');
    expect(resolvingChip?.getAttribute('aria-live')).toBeNull();

    trackLinkSpy.calls.reset();

    // Simulate sequential multi-DUT snapshot where rows and result objects are cloned.
    fixture.componentRef.setInput('rows', [
      {
        dutHostname: 'dut-1',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [SCHEDUKE_DUT1],
          cliPreview: 'shivas labqual dut-1',
        },
      },
      {
        dutHostname: 'dut-2',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [SCHEDUKE_DUT2],
          cliPreview: 'shivas labqual dut-2',
        },
      },
    ]);
    fixture.detectChanges();

    expect(trackLinkSpy).toHaveBeenCalledWith(0, SCHEDUKE_DUT1);
    expect(trackLinkSpy).toHaveBeenCalledWith(0, SCHEDUKE_DUT2);
    const updatedRows = el.querySelectorAll('[data-testid="labqual-dut-row"]');
    expect(updatedRows[0].querySelector('app-build-link-chip')).toBe(
      dut1ChipBefore
    );
    expect(dut1Stream$.observed).toBeTrue();
    expect(dut2Stream$.observed).toBeTrue();
    expect(resolver.resolve$).toHaveBeenCalledTimes(2);
    expect(resolver.resolve$).toHaveBeenCalledWith(SCHEDUKE_DUT2);

    dut1Stream$.next({status: 'ready', href: LUCI_DUT1});
    dut2Stream$.next({status: 'fallback'});
    fixture.detectChanges();

    expect(
      updatedRows[0].querySelector('[data-testid="labqual-build-link"]')
        ?.textContent
    ).toContain('LUCI build b8723419901');
    const fallbackChip = updatedRows[1].querySelector(
      '[data-testid="labqual-link-fallback"]'
    );
    expect(fallbackChip?.textContent).toContain(
      'Queued \u2014 check View jobs'
    );
    expect(fallbackChip?.getAttribute('aria-live')).toBeNull();
    expect(el.innerHTML).not.toContain('scheduke-admin-task');

    fixture.destroy();
    expect(dut1Stream$.observed).toBeFalse();
    expect(dut2Stream$.observed).toBeFalse();
  });

  it('renders duplicate identical Scheduke links safely via index-scoped trackLink', () => {
    const fixture = create([
      {
        dutHostname: 'dut-1',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [SCHEDUKE_DUT1, SCHEDUKE_DUT1],
          cliPreview: 'shivas labqual dut-1',
        },
      },
    ]);
    const el = fixture.nativeElement as HTMLElement;
    const before = Array.from(el.querySelectorAll('app-build-link-chip'));
    expect(before.length).toBe(2);

    fixture.componentRef.setInput('rows', [
      {
        dutHostname: 'dut-1',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [SCHEDUKE_DUT1, SCHEDUKE_DUT1],
          cliPreview: 'shivas labqual dut-1',
        },
      },
    ]);
    fixture.detectChanges();

    const after = Array.from(el.querySelectorAll('app-build-link-chip'));
    expect(after.length).toBe(2);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
  });
});
