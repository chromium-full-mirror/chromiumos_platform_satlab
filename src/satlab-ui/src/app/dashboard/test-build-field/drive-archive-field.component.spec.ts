import {TestBed} from '@angular/core/testing';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {DriveArchiveFieldComponent} from './drive-archive-field.component';

describe('DriveArchiveFieldComponent', () => {
  function setup() {
    TestBed.configureTestingModule({
      imports: [DriveArchiveFieldComponent, NoopAnimationsModule],
    });
    const fixture = TestBed.createComponent(DriveArchiveFieldComponent);
    fixture.componentRef.setInput('config', {
      kind: 'drive_archive',
      driveType: 'sts',
      pinnedVariants: [],
    });
    fixture.detectChanges();
    const input: HTMLInputElement =
      fixture.nativeElement.querySelector('input');
    return {fixture, input};
  }

  it('preserves a typed query when a listing arrives, then restores external IDs as filenames', () => {
    const {fixture, input} = setup();
    const values: string[] = [];
    fixture.componentInstance.valueChange.subscribe(value => {
      values.push(value);
      fixture.componentRef.setInput('value', value);
    });
    input.value = 'manual-id';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    fixture.componentRef.setInput('files', [
      {id: 'manual-id', name: 'manual.zip'},
      {id: 'other-id', name: 'other.zip'},
    ]);
    fixture.detectChanges();
    expect(input.value).toBe('manual-id');

    fixture.componentRef.setInput('value', 'other-id');
    fixture.detectChanges();
    expect(input.value).toBe('other.zip');
    expect(values).toEqual(['manual-id']);
  });

  it('keeps the typed query when other inputs change before the value is echoed', () => {
    const {fixture, input} = setup();
    fixture.componentRef.setInput('loading', true);
    fixture.detectChanges();
    input.value = 'arch ';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    fixture.componentRef.setInput('files', [
      {id: 'file-id', name: 'archive.zip'},
      {id: 'other-id', name: 'other.zip'},
    ]);
    fixture.componentRef.setInput('loading', false);
    fixture.detectChanges();
    expect(input.value).toBe('arch ');

    fixture.componentRef.setInput('value', 'arch');
    fixture.detectChanges();
    expect(input.value).toBe('arch ');

    fixture.componentRef.setInput('resolving', true);
    fixture.componentRef.setInput('defaultBuild', {buildId: 'file-id'});
    fixture.detectChanges();
    expect(input.value).toBe('arch ');
  });

  it('keeps the selected filename when a listing without it arrives', () => {
    const {fixture, input} = setup();
    fixture.componentInstance.valueChange.subscribe(value =>
      fixture.componentRef.setInput('value', value)
    );
    fixture.componentRef.setInput('files', [
      {id: 'file-id', name: 'archive.zip'},
    ]);
    fixture.detectChanges();
    input.focus();
    fixture.detectChanges();
    document
      .querySelector<HTMLElement>('[data-testid="drive-file-option"]')!
      .click();
    fixture.detectChanges();
    expect(input.value).toBe('archive.zip');

    fixture.componentRef.setInput('files', []);
    fixture.detectChanges();
    expect(input.value).toBe('archive.zip');
  });

  it('marks the default file and closes the panel on Enter without submitting a form', () => {
    const {fixture, input} = setup();
    fixture.componentRef.setInput('files', [
      {id: 'file-id', name: 'archive.zip'},
    ]);
    fixture.componentRef.setInput('defaultBuild', {buildId: 'file-id'});
    fixture.detectChanges();
    input.focus();
    fixture.detectChanges();
    const panel = document.getElementById(
      input.getAttribute('aria-controls')!
    )!;
    expect(panel.textContent).toContain('(Default)');

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      cancelable: true,
    });
    input.dispatchEvent(event);
    fixture.detectChanges();
    expect(event.defaultPrevented).toBeTrue();
    expect(input.getAttribute('aria-expanded')).toBe('false');
  });
});
