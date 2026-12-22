import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {Observable, of, Subject} from 'rxjs';
import {IDutLaunchProgress} from '../../models/presets';
import {
  IBuildLinkResolution,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {createHermeticBuildLinkResolver} from '../testing/hermetic-build-link-resolver';
import {LabqualDutResultsComponent} from './labqual-dut-results.component';

const SCHEDUKE_DUT1 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-1&st=1';
const SCHEDUKE_DUT2 =
  'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-2&st=2';
const LUCI_DUT1 =
  'https://ci.chromium.org/p/chromeos/builders/labqual/b8723419901';

const UNCONFIRMED_ROW: IDutLaunchProgress = {
  dutHostname: 'dut-2',
  state: 'failed',
  error: 'Extra run needs confirmation.',
  supplementalRequired: true,
};

describe('LabqualDutResultsComponent', () => {
  function create(
    rows: readonly IDutLaunchProgress[],
    retryDisabled = false,
    resolver: Pick<
      SchedukeBuildLinkService,
      'resolve$'
    > = createHermeticBuildLinkResolver(),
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

  function byTestId(
    fixture: ComponentFixture<LabqualDutResultsComponent>,
    testId: string
  ): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      `[data-testid="${testId}"]`
    );
  }

  /** Visible text of an element without icon ligatures, whitespace-normalized. */
  function trimmedText(el: Element | null | undefined): string | undefined {
    if (!el) {
      return undefined;
    }
    const clone = el.cloneNode(true) as Element;
    clone.querySelectorAll('mat-icon').forEach(icon => icon.remove());
    return (clone.textContent ?? '').replace(/\s+/g, ' ').trim();
  }

  function rowEls(
    fixture: ComponentFixture<LabqualDutResultsComponent>
  ): HTMLElement[] {
    return Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
        '[data-testid="labqual-dut-row"]'
      )
    );
  }

  function inRow<T extends HTMLElement = HTMLElement>(
    row: HTMLElement,
    testId: string
  ): T | null {
    return row.querySelector<T>(`[data-testid="${testId}"]`);
  }

  /** Ligature of the row's state icon; undefined while the spinner shows. */
  function stateIcon(row: HTMLElement): string | undefined {
    return row.querySelector('mat-icon.state-icon')?.textContent?.trim();
  }

  it('keeps the polite live region and shows no summary once settled without failures', () => {
    const single = create([{dutHostname: 'dut-1', state: 'launched'}]);
    const container = byTestId(single, 'labqual-dut-results');
    expect(container?.getAttribute('aria-live')).toBe('polite');
    expect(byTestId(single, 'labqual-summary')).toBeNull();
    expect(byTestId(single, 'labqual-progress')).toBeNull();
    expect(byTestId(single, 'labqual-failed-count')).toBeNull();
    expect(byTestId(single, 'labqual-dut-row')).not.toBeNull();

    TestBed.resetTestingModule();
    const pendingOnly = create([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'pending'},
    ]);
    expect(
      byTestId(pendingOnly, 'labqual-dut-results')?.getAttribute('aria-live')
    ).toBe('polite');
    expect(byTestId(pendingOnly, 'labqual-summary')).toBeNull();
  });

  it('shows the progress count only while a row is launching, with singular and plural DUTs', () => {
    const single = create([{dutHostname: 'dut-1', state: 'launching'}]);
    expect(trimmedText(byTestId(single, 'labqual-progress'))).toBe(
      'Launched on 0 of 1 DUT'
    );
    expect(trimmedText(byTestId(single, 'labqual-summary'))).toBe(
      'Launched on 0 of 1 DUT'
    );
    expect(byTestId(single, 'labqual-failed-count')).toBeNull();

    TestBed.resetTestingModule();
    const multi = create([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'launching'},
      {dutHostname: 'dut-3', state: 'pending'},
    ]);
    expect(trimmedText(byTestId(multi, 'labqual-progress'))).toBe(
      'Launched on 1 of 3 DUTs'
    );
    expect(byTestId(multi, 'labqual-failed-count')).toBeNull();
    expect(
      byTestId(multi, 'labqual-dut-results')?.contains(
        byTestId(multi, 'labqual-summary')
      )
    ).toBeTrue();

    // Once the row settles, the title carries the count and the line goes.
    multi.componentRef.setInput('rows', [
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'launched'},
      {dutHostname: 'dut-3', state: 'pending'},
    ]);
    multi.detectChanges();
    expect(byTestId(multi, 'labqual-progress')).toBeNull();
    expect(byTestId(multi, 'labqual-summary')).toBeNull();
  });

  it('shows the compact failed count when failures exist, alone once settled', () => {
    const settled = create([
      {dutHostname: 'dut-1', state: 'launched'},
      {dutHostname: 'dut-2', state: 'failed', error: 'boom'},
    ]);
    expect(trimmedText(byTestId(settled, 'labqual-failed-count'))).toBe(
      '1 failed'
    );
    expect(byTestId(settled, 'labqual-progress')).toBeNull();
    expect(trimmedText(byTestId(settled, 'labqual-summary'))).toBe('1 failed');
    expect(
      byTestId(settled, 'labqual-dut-results')?.getAttribute('aria-live')
    ).toBe('polite');

    TestBed.resetTestingModule();
    const running = create([
      {dutHostname: 'dut-1', state: 'failed', error: 'boom'},
      {dutHostname: 'dut-2', state: 'failed', error: 'bang'},
      {dutHostname: 'dut-3', state: 'launched'},
      {dutHostname: 'dut-4', state: 'launching'},
    ]);
    expect(trimmedText(byTestId(running, 'labqual-progress'))).toBe(
      'Launched on 1 of 4 DUTs'
    );
    expect(trimmedText(byTestId(running, 'labqual-failed-count'))).toBe(
      '2 failed'
    );
    const summary = byTestId(running, 'labqual-summary');
    expect(summary?.contains(byTestId(running, 'labqual-progress'))).toBeTrue();
    expect(
      summary?.contains(byTestId(running, 'labqual-failed-count'))
    ).toBeTrue();
    expect(summary?.children.length).toBe(2);
  });

  it('shows the friendly row error and never the raw errorDetail', () => {
    const raw =
      'rpc error: code = Internal desc = stage firmware: gs://bucket/path';
    const fixture = create([
      {
        dutHostname: 'dut-1',
        state: 'failed',
        error: "Couldn't launch on this DUT. See Technical details.",
        errorDetail: raw,
      },
      {dutHostname: 'dut-2', state: 'failed'},
    ]);
    const rows = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '[data-testid="labqual-dut-row"]'
    );
    expect(
      trimmedText(rows[0].querySelector('[data-testid="labqual-row-error"]'))
    ).toBe("Couldn't launch on this DUT. See Technical details.");
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'gs://'
    );
    expect((fixture.nativeElement as HTMLElement).innerHTML).not.toContain(
      'rpc error'
    );
    // A failed row without any error text renders no empty error line.
    expect(
      rows[1].querySelector('[data-testid="labqual-row-error"]')
    ).toBeNull();
    expect(
      rows[1].querySelector('[data-testid="labqual-retry-btn"]')
    ).not.toBeNull();
  });

  it('reports no Retry button to focus before the view is rendered', () => {
    TestBed.configureTestingModule({
      imports: [LabqualDutResultsComponent, NoopAnimationsModule],
      providers: [
        {
          provide: SchedukeBuildLinkService,
          useValue: createHermeticBuildLinkResolver(),
        },
      ],
    });
    const fixture = TestBed.createComponent(LabqualDutResultsComponent);
    fixture.componentInstance.rows = [
      {dutHostname: 'dut-1', state: 'failed', error: 'boom'},
    ];
    expect(fixture.componentInstance.focusRetry('dut-1')).toBeFalse();
    fixture.detectChanges();
    expect(fixture.componentInstance.focusRetry('dut-1')).toBeTrue();
    expect(document.activeElement).toBe(byTestId(fixture, 'labqual-retry-btn'));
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
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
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
      rows[0]
        .querySelector('[data-testid="labqual-row-state"]')
        ?.textContent?.trim()
    ).toBe('Pending');
    expect(
      rows[1].querySelector('[data-testid="labqual-row-spinner"]')
    ).not.toBeNull();
    expect(
      rows[1]
        .querySelector('[data-testid="labqual-row-state"]')
        ?.textContent?.trim()
    ).toBe('Launching...');
    expect(
      Array.from(rows).map(
        row =>
          row
            .querySelector('[data-testid="labqual-row-state"]')
            ?.textContent?.trim()
      )
    ).toEqual(['Pending', 'Launching...', 'Launched', 'Failed']);
    expect(Array.from(rows).map(row => stateIcon(row as HTMLElement))).toEqual([
      'schedule',
      undefined,
      'check_circle_outline',
      'error_outline',
    ]);
    expect(
      Array.from(rows).map(row => row.classList.contains('dut-row-failed'))
    ).toEqual([false, false, false, true]);
    expect(
      Array.from(rows).map(
        row => row.querySelectorAll('[data-testid="labqual-retry-btn"]').length
      )
    ).toEqual([0, 0, 0, 1]);
    expect(
      trimmedText(rows[2].querySelector('[data-testid="labqual-build-link"]'))
    ).toBe('Job b8723419901');
    expect(
      trimmedText(rows[2].querySelector('[data-testid="labqual-unsafe-link"]'))
    ).toBe('Job link unavailable \u2014 check View Jobs');
    // The blocked raw URL is never rendered in the results list.
    expect(el.innerHTML).not.toContain('javascript:');
    expect(el.textContent).not.toContain('shivas labqual dut-3');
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
    expect(trimmedText(retryBtn)).toBe('Retry');
    expect(retryBtn.querySelector('mat-icon')?.textContent?.trim()).toBe(
      'refresh'
    );
    const failedError = rows[3].querySelector(
      '[data-testid="labqual-row-error"]'
    );
    expect(trimmedText(failedError)).toBe('DUT is not ready');
    expect(failedError?.classList).toContain('row-error');
    expect(failedError?.classList).not.toContain('row-note');
    expect(
      rows[3].querySelector('[data-testid="labqual-row-state"]')?.classList
    ).toContain('state-badge-failed');
    expect(rows[3].querySelector('mat-icon.state-icon')?.classList).toContain(
      'state-icon-failed'
    );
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

  describe('row waiting for the extra-run confirmation', () => {
    it('reads as a neutral prompt, not as a failure', () => {
      const fixture = create([
        {dutHostname: 'dut-1', state: 'launched'},
        UNCONFIRMED_ROW,
      ]);
      const row = rowEls(fixture)[1];
      const badge = inRow(row, 'labqual-row-state');
      expect(trimmedText(badge)).toBe('Needs confirmation');
      expect(badge?.classList).toContain('state-badge-unconfirmed');
      expect(badge?.classList).not.toContain('state-badge-failed');
      expect(stateIcon(row)).toBe('schedule');
      const icon = row.querySelector('mat-icon.state-icon');
      expect(icon?.classList).toContain('state-icon-unconfirmed');
      expect(icon?.classList).not.toContain('state-icon-failed');
      expect(icon?.getAttribute('aria-hidden')).toBe('true');
      expect(row.classList).not.toContain('dut-row-failed');
      expect(inRow(row, 'labqual-row-spinner')).toBeNull();

      const note = inRow(row, 'labqual-row-error');
      expect(trimmedText(note)).toBe('Extra run needs confirmation.');
      expect(note?.classList).toContain('row-note');
      expect(note?.classList).not.toContain('row-error');

      const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).not.toContain('Failed');
      expect(text).not.toContain('failed');
      expect(text).not.toContain('Retry');
      expect(text.toLowerCase()).not.toContain('supplemental');
    });

    it('is not counted as failed and shows no summary when nothing is launching', () => {
      const fixture = create([
        {dutHostname: 'dut-1', state: 'launched'},
        UNCONFIRMED_ROW,
        {dutHostname: 'dut-3', state: 'pending'},
      ]);
      expect(byTestId(fixture, 'labqual-failed-count')).toBeNull();
      expect(byTestId(fixture, 'labqual-progress')).toBeNull();
      expect(byTestId(fixture, 'labqual-summary')).toBeNull();

      // While another row launches, only the progress count is shown.
      fixture.componentRef.setInput('rows', [
        {dutHostname: 'dut-1', state: 'launching'},
        UNCONFIRMED_ROW,
      ]);
      fixture.detectChanges();
      expect(trimmedText(byTestId(fixture, 'labqual-summary'))).toBe(
        'Launched on 0 of 2 DUTs'
      );
      expect(byTestId(fixture, 'labqual-failed-count')).toBeNull();
    });

    it('counts only the ordinary failed rows next to it', () => {
      const fixture = create([
        {dutHostname: 'dut-1', state: 'failed', error: 'boom'},
        UNCONFIRMED_ROW,
        {...UNCONFIRMED_ROW, dutHostname: 'dut-3'},
      ]);
      expect(trimmedText(byTestId(fixture, 'labqual-failed-count'))).toBe(
        '1 failed'
      );
      expect(trimmedText(byTestId(fixture, 'labqual-summary'))).toBe(
        '1 failed'
      );
      const rows = rowEls(fixture);
      expect(rows.map(row => row.classList.contains('dut-row-failed'))).toEqual(
        [true, false, false]
      );
      expect(
        rows.map(row => trimmedText(inRow(row, 'labqual-row-state')))
      ).toEqual(['Failed', 'Needs confirmation', 'Needs confirmation']);
      expect(rows.map(stateIcon)).toEqual([
        'error_outline',
        'schedule',
        'schedule',
      ]);
      expect(
        rows.map(row => inRow(row, 'labqual-row-error')?.className ?? '')
      ).toEqual([
        jasmine.stringContaining('row-error'),
        jasmine.stringContaining('row-note'),
        jasmine.stringContaining('row-note'),
      ]);
      expect(
        rows.map(row => {
          const btn = inRow(row, 'labqual-retry-btn');
          return [trimmedText(btn), btn?.getAttribute('aria-label')];
        })
      ).toEqual([
        ['Retry', 'Retry dut-1'],
        ['Launch', 'Launch on dut-2'],
        ['Launch', 'Launch on dut-3'],
      ]);
    });

    it('offers Launch on the same button, with the Retry handler and focus target', () => {
      const fixture = create([
        {dutHostname: 'dut-1', state: 'launched'},
        UNCONFIRMED_ROW,
      ]);
      const buttons = (
        fixture.nativeElement as HTMLElement
      ).querySelectorAll<HTMLButtonElement>(
        '[data-testid="labqual-retry-btn"]'
      );
      expect(buttons.length).toBe(1);
      const launchBtn = buttons[0];
      expect(trimmedText(launchBtn)).toBe('Launch');
      expect(launchBtn.querySelector('mat-icon')?.textContent?.trim()).toBe(
        'play_arrow'
      );
      expect(launchBtn.getAttribute('aria-label')).toBe('Launch on dut-2');
      expect(launchBtn.getAttribute('data-dut-hostname')).toBe('dut-2');
      expect(launchBtn.getAttribute('type')).toBe('button');
      expect(launchBtn.disabled).toBeFalse();

      const launched: string[] = [];
      fixture.componentInstance.retryDut.subscribe(host => launched.push(host));
      launchBtn.click();
      expect(launched).toEqual(['dut-2']);
      expect(fixture.componentInstance.focusRetry('dut-2')).toBeTrue();
      expect(document.activeElement).toBe(launchBtn);
    });

    it('disables Launch by the same rule as Retry', () => {
      const fixture = create(
        [
          {dutHostname: 'dut-1', state: 'failed', error: 'boom'},
          UNCONFIRMED_ROW,
        ],
        true
      );
      const buttons = Array.from(
        (
          fixture.nativeElement as HTMLElement
        ).querySelectorAll<HTMLButtonElement>(
          '[data-testid="labqual-retry-btn"]'
        )
      );
      expect(buttons.map(btn => trimmedText(btn))).toEqual(['Retry', 'Launch']);
      expect(buttons.map(btn => btn.disabled)).toEqual([true, true]);
      expect(fixture.componentInstance.focusRetry('dut-2')).toBeFalse();

      const launched: string[] = [];
      fixture.componentInstance.retryDut.subscribe(host => launched.push(host));
      buttons[1].click();
      expect(launched).toEqual([]);

      fixture.componentRef.setInput('retryDisabled', false);
      fixture.detectChanges();
      expect(buttons.map(btn => btn.disabled)).toEqual([false, false]);
      buttons[1].click();
      expect(launched).toEqual(['dut-2']);
    });

    it('renders no note line when the row carries no text', () => {
      const fixture = create([
        {dutHostname: 'dut-2', state: 'failed', supplementalRequired: true},
      ]);
      const row = rowEls(fixture)[0];
      expect(inRow(row, 'labqual-row-error')).toBeNull();
      expect(trimmedText(inRow(row, 'labqual-row-state'))).toBe(
        'Needs confirmation'
      );
      expect(trimmedText(inRow(row, 'labqual-retry-btn'))).toBe('Launch');
      expect(byTestId(fixture, 'labqual-summary')).toBeNull();
    });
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
            resolvedTestBuild: '',
            resolvedTestBuildName: '',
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
    expect(trimmedText(resolvingChip)).toBe('Waiting for job link...');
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
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
        },
      },
      {
        dutHostname: 'dut-2',
        state: 'launched',
        result: {
          presetId: 'p-lq',
          buildLinks: [SCHEDUKE_DUT2],
          cliPreview: 'shivas labqual dut-2',
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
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
      trimmedText(
        updatedRows[0].querySelector('[data-testid="labqual-build-link"]')
      )
    ).toBe('Job b8723419901');
    const fallbackChip = updatedRows[1].querySelector(
      '[data-testid="labqual-link-fallback"]'
    );
    expect(trimmedText(fallbackChip)).toBe('Queued \u2014 check View Jobs');
    expect(fallbackChip?.getAttribute('title')).toBe(
      "Job link isn't ready yet. Open View Jobs to check status."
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
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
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
          resolvedTestBuild: '',
          resolvedTestBuildName: '',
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
