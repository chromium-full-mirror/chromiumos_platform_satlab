import {ComponentFixture, TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {IDutLaunchProgress} from '../../models/presets';
import {LabqualDutResultsComponent} from './labqual-dut-results.component';

describe('LabqualDutResultsComponent', () => {
  function create(
    rows: readonly IDutLaunchProgress[],
    retryDisabled = false
  ): ComponentFixture<LabqualDutResultsComponent> {
    TestBed.configureTestingModule({
      imports: [LabqualDutResultsComponent, NoopAnimationsModule],
    });
    const fixture = TestBed.createComponent(LabqualDutResultsComponent);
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

  it('tracks rows by dutHostname', () => {
    const fixture = create([{dutHostname: 'dut-1', state: 'pending'}]);
    const api = fixture.componentInstance as unknown as {
      trackRow(index: number, row: IDutLaunchProgress): string;
    };
    expect(api.trackRow(0, {dutHostname: 'dut-1', state: 'pending'})).toBe(
      'dut-1'
    );
  });
});
