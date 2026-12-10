import {Clipboard} from '@angular/cdk/clipboard';
import {CommonModule} from '@angular/common';
import {Component, signal} from '@angular/core';
import {
  ComponentFixture,
  fakeAsync,
  TestBed,
  tick,
} from '@angular/core/testing';
import {ITechnicalDetailRow} from './technical-details-helpers';
import {
  COPY_FEEDBACK_MS,
  TechnicalDetailsComponent,
} from './technical-details.component';

const ROWS: readonly ITechnicalDetailRow[] = [
  {label: 'Checklist', value: 'DVT \u00b7 Cycle 2 \u00b7 ID assign-7'},
  {label: 'Command', value: 'satlab run -suite cts', mono: true},
];

@Component({
  standalone: true,
  imports: [CommonModule, TechnicalDetailsComponent],
  template: `
    <app-technical-details [rows]="rows()" />
    <app-technical-details *ngIf="showSecond()" [rows]="rows()" />
  `,
})
class HostComponent {
  readonly rows = signal<readonly ITechnicalDetailRow[]>(ROWS);
  readonly showSecond = signal(false);
}

interface ISetup {
  readonly fixture: ComponentFixture<HostComponent>;
  readonly clipboard: jasmine.SpyObj<Clipboard>;
}

function setup(copyResult = true): ISetup {
  const clipboard = jasmine.createSpyObj<Clipboard>('Clipboard', ['copy']);
  clipboard.copy.and.returnValue(copyResult);
  TestBed.configureTestingModule({
    imports: [HostComponent],
    providers: [{provide: Clipboard, useValue: clipboard}],
  });
  const fixture = TestBed.createComponent(HostComponent);
  fixture.detectChanges();
  return {fixture, clipboard};
}

function query(
  fixture: ComponentFixture<HostComponent>,
  testId: string
): HTMLElement | null {
  return (fixture.nativeElement as HTMLElement).querySelector(
    `[data-testid="${testId}"]`
  );
}

function queryAll(
  fixture: ComponentFixture<HostComponent>,
  testId: string
): HTMLElement[] {
  return Array.from(
    (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      `[data-testid="${testId}"]`
    )
  );
}

function expand(fixture: ComponentFixture<HostComponent>): void {
  query(fixture, 'technical-details-toggle')!.click();
  fixture.detectChanges();
}

describe('TechnicalDetailsComponent', () => {
  it('renders nothing when there are no rows', () => {
    const {fixture} = setup();
    fixture.componentInstance.rows.set([]);
    fixture.detectChanges();
    expect(query(fixture, 'technical-details')).toBeNull();
    expect(query(fixture, 'technical-details-toggle')).toBeNull();
  });

  it('is collapsed by default and keeps the values out of the DOM', () => {
    const {fixture} = setup();
    const toggle = query(fixture, 'technical-details-toggle')!;
    expect(toggle.textContent).toContain('Technical details');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.hasAttribute('aria-controls')).toBeFalse();
    expect(toggle.textContent).toContain('chevron_right');
    expect(query(fixture, 'technical-details-panel')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain(
      'satlab run'
    );
  });

  it('expands to a definition list and points aria-controls at the panel', () => {
    const {fixture} = setup();
    expand(fixture);
    const toggle = query(fixture, 'technical-details-toggle')!;
    const panel = query(fixture, 'technical-details-panel')!;
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.id).toMatch(/^technical-details-panel-\d+$/);
    expect(toggle.textContent).toContain('expand_more');

    const rows = queryAll(fixture, 'technical-details-row');
    expect(rows.length).toBe(2);
    expect(rows[0].querySelector('dt')!.textContent!.trim()).toBe('Checklist');
    expect(rows[0].querySelector('dd')!.textContent).toBe(ROWS[0].value);
    expect(rows[1].querySelector('dt')!.textContent!.trim()).toBe('Command');
    expect(rows[1].querySelector('dd')!.textContent).toBe(ROWS[1].value);
    expect(panel.querySelector('dl')).not.toBeNull();
  });

  it('uses the monospace style only for mono rows', () => {
    const {fixture} = setup();
    expand(fixture);
    const values = queryAll(fixture, 'technical-details-row').map(
      row => row.querySelector('dd')!
    );
    expect(values[0].classList.contains('details-mono')).toBeFalse();
    expect(values[1].classList.contains('details-mono')).toBeTrue();
  });

  it('renders Job link URLs as plain monospace text without anchor elements', () => {
    const {fixture} = setup();
    const luciUrl = 'https://ci.chromium.org/ui/b/8723419901234567890';
    const schedukeUrl =
      'https://chromeos-swarming.appspot.com/tasklist?f=id:abc';
    fixture.componentInstance.rows.set([
      ...ROWS,
      {label: 'Job link', value: luciUrl, mono: true},
      {label: 'Job link (dut-1)', value: schedukeUrl, mono: true},
    ]);
    fixture.detectChanges();
    expand(fixture);

    const panel = query(fixture, 'technical-details-panel')!;
    const rows = queryAll(fixture, 'technical-details-row');
    expect(rows.length).toBe(4);
    expect(rows[2].querySelector('dt')!.textContent!.trim()).toBe('Job link');
    expect(rows[2].querySelector('dd')!.textContent).toBe(luciUrl);
    expect(
      rows[2].querySelector('dd')!.classList.contains('details-mono')
    ).toBeTrue();
    expect(rows[3].querySelector('dt')!.textContent!.trim()).toBe(
      'Job link (dut-1)'
    );
    expect(rows[3].querySelector('dd')!.textContent).toBe(schedukeUrl);
    expect(panel.querySelector('a')).toBeNull();
  });

  it('collapses again on a second click', () => {
    const {fixture} = setup();
    expand(fixture);
    expand(fixture);
    expect(query(fixture, 'technical-details-panel')).toBeNull();
    expect(
      query(fixture, 'technical-details-toggle')!.getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('stays collapsed, or expanded, when the rows change', () => {
    const {fixture} = setup();
    fixture.componentInstance.rows.set([
      ...ROWS,
      {label: 'Error', value: 'rpc error: boom', mono: true},
    ]);
    fixture.detectChanges();
    expect(query(fixture, 'technical-details-panel')).toBeNull();

    expand(fixture);
    expect(queryAll(fixture, 'technical-details-row').length).toBe(3);
    fixture.componentInstance.rows.set(ROWS);
    fixture.detectChanges();
    expect(queryAll(fixture, 'technical-details-row').length).toBe(2);
  });

  it('keeps the rendered rows in place when rows are replaced by position', () => {
    const {fixture} = setup();
    expand(fixture);
    const before = queryAll(fixture, 'technical-details-row');
    fixture.componentInstance.rows.set([
      {...ROWS[0]},
      {...ROWS[1], value: 'satlab run -suite gts'},
      {label: 'Error (dut-2)', value: 'boom', mono: true},
    ]);
    fixture.detectChanges();
    const after = queryAll(fixture, 'technical-details-row');
    expect(after.length).toBe(3);
    expect(after[0]).toBe(before[0]);
    expect(after[1]).toBe(before[1]);
    expect(after[1].querySelector('dd')!.textContent).toBe(
      'satlab run -suite gts'
    );
  });

  it('gives every instance its own panel id', () => {
    const {fixture} = setup();
    fixture.componentInstance.showSecond.set(true);
    fixture.detectChanges();
    queryAll(fixture, 'technical-details-toggle').forEach(btn => btn.click());
    fixture.detectChanges();
    const ids = queryAll(fixture, 'technical-details-panel').map(p => p.id);
    expect(ids.length).toBe(2);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('copies all rows as plain text and confirms for about two seconds', fakeAsync(() => {
    const {fixture, clipboard} = setup();
    expand(fixture);
    const copyBtn = query(fixture, 'technical-details-copy-btn')!;
    expect(copyBtn.textContent).toContain('Copy');
    expect(copyBtn.textContent).not.toContain('Copied');
    expect(queryAll(fixture, 'technical-details-copy-btn').length).toBe(1);

    copyBtn.click();
    fixture.detectChanges();
    expect(clipboard.copy).toHaveBeenCalledOnceWith(
      'Checklist: DVT \u00b7 Cycle 2 \u00b7 ID assign-7\n' +
        'Command: satlab run -suite cts'
    );
    expect(copyBtn.textContent).toContain('Copied');
    expect(copyBtn.textContent).toContain('check');
    expect(copyBtn.classList.contains('copy-btn-copied')).toBeTrue();

    expect(COPY_FEEDBACK_MS).toBe(2000);
    tick(COPY_FEEDBACK_MS - 1);
    fixture.detectChanges();
    expect(copyBtn.textContent).toContain('Copied');
    tick(1);
    fixture.detectChanges();
    expect(copyBtn.textContent).not.toContain('Copied');
    expect(copyBtn.textContent).toContain('content_copy');
    expect(copyBtn.classList.contains('copy-btn-copied')).toBeFalse();
  }));

  it('reports a failed copy and then resets', fakeAsync(() => {
    const {fixture} = setup(false);
    expand(fixture);
    const copyBtn = query(fixture, 'technical-details-copy-btn')!;
    copyBtn.click();
    fixture.detectChanges();
    expect(copyBtn.textContent).toContain('Copy failed');
    expect(copyBtn.textContent).toContain('error_outline');
    expect(copyBtn.classList.contains('copy-btn-failed')).toBeTrue();
    expect(copyBtn.classList.contains('copy-btn-copied')).toBeFalse();

    tick(COPY_FEEDBACK_MS);
    fixture.detectChanges();
    expect(copyBtn.textContent).not.toContain('Copy failed');
    expect(copyBtn.classList.contains('copy-btn-failed')).toBeFalse();
  }));

  it('restarts the feedback timer on a second copy', fakeAsync(() => {
    const {fixture, clipboard} = setup();
    expand(fixture);
    const copyBtn = query(fixture, 'technical-details-copy-btn')!;
    copyBtn.click();
    tick(COPY_FEEDBACK_MS - 500);
    copyBtn.click();
    tick(COPY_FEEDBACK_MS - 500);
    fixture.detectChanges();
    expect(clipboard.copy).toHaveBeenCalledTimes(2);
    expect(copyBtn.textContent).toContain('Copied');
    tick(500);
    fixture.detectChanges();
    expect(copyBtn.textContent).not.toContain('Copied');
  }));

  it('clears a pending feedback timer when destroyed', fakeAsync(() => {
    const {fixture} = setup();
    expand(fixture);
    query(fixture, 'technical-details-copy-btn')!.click();
    const clearSpy = spyOn(window, 'clearTimeout').and.callThrough();
    fixture.destroy();
    expect(clearSpy).toHaveBeenCalledTimes(1);
    tick(COPY_FEEDBACK_MS);
  }));

  it('has no timer to clear when destroyed without copying', () => {
    const {fixture} = setup();
    const clearSpy = spyOn(window, 'clearTimeout').and.callThrough();
    fixture.destroy();
    expect(clearSpy).not.toHaveBeenCalled();
  });
});
