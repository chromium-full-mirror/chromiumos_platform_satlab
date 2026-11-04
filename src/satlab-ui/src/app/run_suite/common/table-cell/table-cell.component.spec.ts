import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Status } from 'app/run_suite/android/auto-qual/auto-qual.component';
import { TableCellComponent } from './table-cell.component';

describe('TableCellComponent', () => {
  let component: TableCellComponent;
  let fixture: ComponentFixture<TableCellComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TableCellComponent]
    });
    fixture = TestBed.createComponent(TableCellComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  const STATUS_CLASSES: Array<[Status, string]> = [
    [Status.WAITING_TO_START, 'bg-blue-100 text-blue-800'],
    [Status.TESTING, 'bg-yellow-100 text-yellow-800'],
    [Status.NEEDS_YOUR_ACTION, 'bg-red-50 text-red-700'],
    [Status.GOOGLE_INVESTIGATING, 'bg-purple-100 text-purple-800'],
    [Status.PASSED, 'bg-green-100 text-green-800'],
    [Status.FAILED, 'bg-red-100 text-red-800'],
    [Status.STOPPED, 'bg-orange-100 text-orange-800'],
    [Status.STOPPING, 'bg-orange-100 text-orange-800'],
    [Status.STOP_FAILED, 'bg-orange-100 text-orange-800'],
    [Status.UNKNOWN, 'bg-gray-100 text-gray-700'],
  ];

  STATUS_CLASSES.forEach(([status, expectedClass]) => {
    it(`should style ${status}`, () => {
      expect(component.getStatusClass(status)).toEqual(expectedClass);
    });
  });

  it('should show the status message below the chip and as the tooltip', () => {
    fixture.componentRef.setInput('cell', {
      status: Status.GOOGLE_INVESTIGATING,
      message: 'Paused: Google is investigating a lab problem',
    });
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement.querySelector('div');
    const chip: HTMLElement | null = element.querySelector('span');
    const message: HTMLElement | null = element.querySelector('div');
    expect(element.getAttribute('title')).toEqual(
      'Paused: Google is investigating a lab problem'
    );
    expect(chip?.textContent?.trim()).toEqual('Google is investigating');
    expect(message?.textContent?.trim()).toEqual(
      'Paused: Google is investigating a lab problem'
    );
  });

  it('should fall back to the status as the tooltip when message is empty', () => {
    fixture.componentRef.setInput('cell', {status: Status.PASSED});
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement.querySelector('div');
    expect(element.getAttribute('title')).toEqual('Passed');
    expect(element.querySelector('div')).toBeNull();
  });
});
