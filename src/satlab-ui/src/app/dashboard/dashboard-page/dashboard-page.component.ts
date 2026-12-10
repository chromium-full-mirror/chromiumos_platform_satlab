import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  QueryList,
  signal,
  ViewChildren,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {MatButtonModule} from '@angular/material/button';
import {MatDialog, MatDialogModule} from '@angular/material/dialog';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {MatSelectModule} from '@angular/material/select';
import {catchError, finalize, map, of, Subject, switchMap, take} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  extractFriendlyError,
  formatDeviceKey,
  IAssignmentView,
  IFriendlyError,
  IPresetView,
} from '../../models/presets';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {
  AssignmentCardComponent,
  IRunAssignmentEvent,
} from '../assignment-card/assignment-card.component';
import {IDutDialogContext, isDutReady} from '../dialog-helpers';
import {
  ILaunchPresetDialogData,
  LaunchPresetDialogComponent,
} from '../launch-preset-dialog/launch-preset-dialog.component';
import {
  IRunAllDialogData,
  RunAllDialogComponent,
} from '../run-all-dialog/run-all-dialog.component';
import {TechnicalDetailsComponent} from '../technical-details/technical-details.component';
import * as pageHelpers from './dashboard-page-helpers';

interface DeviceDutReadiness {
  ready: number;
  total: number;
}

interface DeviceOption {
  /** Normalized (trimmed, lowercased) board/model key used for matching. */
  readonly key: string;
  /** Display label from the first assignment seen for this device. */
  readonly label: string;
}

const NO_LOAD_ERROR: IFriendlyError = {summary: '', detail: ''};

@Component({
  selector: 'app-dashboard-page',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    AssignmentCardComponent,
    TechnicalDetailsComponent,
  ],
  templateUrl: './dashboard-page.component.html',
  styleUrls: ['./dashboard-page.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPageComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly dashboardService = inject(PresetsDashboardService);
  private readonly dialog = inject(MatDialog);
  private readonly refreshRequests$ = new Subject<boolean>();
  private readonly dutsRefreshRequests$ = new Subject<void>();
  private activeRequestId = 0;

  @ViewChildren('completedCard')
  private completedCards!: QueryList<AssignmentCardComponent>;

  /** Checklists shown to partners; UPCOMING ones are dropped on load. */
  protected readonly assignments = signal<readonly IAssignmentView[]>([]);
  protected readonly duts = signal<readonly IDut[]>([]);
  protected readonly dutsLoaded = signal<boolean>(false);
  protected readonly dutsLoading = signal<boolean>(false);
  protected readonly dutsError = signal<string | null>(null);
  protected readonly lastUpdatedTime = signal<Date | null>(null);
  protected readonly stale = signal<boolean>(false);
  protected readonly isLoading = signal<boolean>(false);
  protected readonly hasLoaded = signal<boolean>(false);
  private readonly loadError = signal<IFriendlyError>(NO_LOAD_ERROR);
  protected readonly errorMessage = computed(() => this.loadError().summary);
  /** Shown instead of `errorMessage` while earlier checklists stay visible. */
  protected readonly refreshFailure = computed(() =>
    pageHelpers.formatRefreshFailure(this.loadError().detail)
  );
  protected readonly errorDetailRows = computed(() =>
    pageHelpers.buildLoadErrorRows(this.loadError().detail)
  );
  protected readonly selectedDevice = signal<string>('');
  /** The user's explicit open/closed choice for Completed; null until made. */
  private readonly completedChoice = signal<boolean | null>(null);
  protected readonly showAllCompleted = signal<boolean>(false);

  protected readonly deviceDutReadiness = computed<
    ReadonlyMap<string, DeviceDutReadiness>
  >(() => {
    const byDevice = new Map<string, DeviceDutReadiness>();
    for (const dut of this.duts()) {
      if (!dut.hostname) {
        continue;
      }
      const key = pageHelpers.normalizeDeviceKey(dut.board, dut.model);
      const entry = byDevice.get(key) ?? {ready: 0, total: 0};
      entry.total++;
      if (isDutReady(dut)) {
        entry.ready++;
      }
      byDevice.set(key, entry);
    }
    return byDevice;
  });

  protected readonly deviceOptions = computed<readonly DeviceOption[]>(() => {
    const byKey = new Map<string, DeviceOption>();
    for (const assignment of this.assignments()) {
      const key = deviceKeyOf(assignment);
      if (!byKey.has(key)) {
        byKey.set(key, {
          key,
          label: formatDeviceKey(assignment.board, assignment.model),
        });
      }
    }
    return Array.from(byKey.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
  });

  /** Active and Completed lists for the selected device, in server order. */
  protected readonly checklists = computed<pageHelpers.IChecklistLists>(() => {
    const device = this.selectedDevice();
    const assignments = this.assignments();
    return pageHelpers.splitChecklists(
      device ? assignments.filter(a => deviceKeyOf(a) === device) : assignments
    );
  });

  /** Active cards that need "Cycle N" to be told apart from a lookalike. */
  protected readonly lookalikeIds = computed<ReadonlySet<string>>(() =>
    pageHelpers.findLookalikeChecklistIds(this.checklists().active)
  );

  protected readonly completedExpanded = computed<boolean>(() =>
    pageHelpers.isCompletedExpanded(
      this.completedChoice(),
      this.checklists().active.length
    )
  );

  /** The subtitle introduces the page only while no card is on screen. */
  protected readonly showSubtitle = computed<boolean>(
    () =>
      !pageHelpers.hasVisibleCard(this.checklists(), this.completedExpanded())
  );

  protected readonly shownCompleted = computed<readonly IAssignmentView[]>(() =>
    pageHelpers.previewCompleted(
      this.checklists().completed,
      this.showAllCompleted()
    )
  );

  ngOnInit(): void {
    this.setupRefreshStream();
    this.setupDutsStream();
    this.dutsRefreshRequests$.next();
    this.refresh(false);
  }

  protected refresh(forceRefresh: boolean): void {
    if (forceRefresh) {
      this.dutsRefreshRequests$.next();
    }
    this.refreshRequests$.next(forceRefresh);
  }

  protected retryDuts(): void {
    this.dutsRefreshRequests$.next();
  }

  protected toggleCompleted(): void {
    this.completedChoice.set(!this.completedExpanded());
  }

  /**
   * Reveals every completed checklist. Focus moves to the title of the first
   * newly shown card, without scrolling, so the view stays where it was.
   */
  protected showEveryCompleted(): void {
    const firstNewIndex = this.shownCompleted().length;
    this.completedCards.changes
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.completedCards.get(firstNewIndex)?.focusTitle());
    this.showAllCompleted.set(true);
  }

  protected onDeviceChange(device: string): void {
    this.selectedDevice.set(device);
  }

  protected getReadyDutCount(assignment: IAssignmentView): number | null {
    if (!this.dutsLoaded() || this.duts().length === 0) {
      return null;
    }
    return this.deviceDutReadiness().get(deviceKeyOf(assignment))?.ready ?? 0;
  }

  protected getTotalDutCount(assignment: IAssignmentView): number | null {
    if (!this.dutsLoaded() || this.duts().length === 0) {
      return null;
    }
    return this.deviceDutReadiness().get(deviceKeyOf(assignment))?.total ?? 0;
  }

  protected trackAssignment(
    _index: number,
    assignment: IAssignmentView
  ): string {
    return assignment.assignmentId;
  }

  protected onRunPreset(event: {
    assignment: IAssignmentView;
    preset: IPresetView;
  }): void {
    const data: ILaunchPresetDialogData = {
      assignment: event.assignment,
      preset: event.preset,
      ...this.dutContextFor(event.assignment),
    };
    this.dialog.open(LaunchPresetDialogComponent, {
      width: '600px',
      maxWidth: '95vw',
      autoFocus: 'first-heading',
      panelClass: 'dashboard-dialog',
      data,
    });
  }

  protected onRunAll(event: IRunAssignmentEvent): void {
    const data: IRunAllDialogData = {
      assignment: event.assignment,
      ...(event.presetIds ? {selectedPresetIds: event.presetIds} : {}),
      ...this.dutContextFor(event.assignment),
    };
    this.dialog.open(RunAllDialogComponent, {
      width: '600px',
      maxWidth: '95vw',
      autoFocus: 'first-heading',
      panelClass: 'dashboard-dialog',
      data,
    });
  }

  /**
   * DUT/pool context handed to launch dialogs, including whether the DUT list
   * is still loading or failed so dialogs never claim "no DUTs enrolled" when
   * the list is simply unavailable.
   */
  private dutContextFor(assignment: IAssignmentView): IDutDialogContext {
    return {
      availablePools: this.dashboardService.getPoolsForDevice(
        this.duts(),
        assignment.board,
        assignment.model
      ),
      availableDuts: this.dashboardService.getDutsForDevice(
        this.duts(),
        assignment.board,
        assignment.model
      ),
      dutsLoading: this.dutsLoading(),
      dutsError: this.dutsError(),
    };
  }

  private setupRefreshStream(): void {
    this.refreshRequests$
      .pipe(
        map(forceRefresh => {
          const requestId = ++this.activeRequestId;
          this.isLoading.set(true);
          this.loadError.set(NO_LOAD_ERROR);
          return {forceRefresh, requestId};
        }),
        switchMap(({forceRefresh, requestId}) =>
          this.dashboardService.getDevicePresets(forceRefresh).pipe(
            // switchMap unsubscribes superseded requests, so only the latest
            // request can reach catchError.
            catchError(err => {
              this.loadError.set(
                extractFriendlyError(
                  err,
                  pageHelpers.LOAD_CHECKLISTS_FALLBACK_ERROR,
                  pageHelpers.LOAD_CHECKLISTS_TIMEOUT_ERROR
                )
              );
              return of(null);
            }),
            finalize(() => {
              if (requestId === this.activeRequestId) {
                this.isLoading.set(false);
              }
            })
          )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(resp => {
        if (!resp) {
          return;
        }
        // Only a successful response counts as loaded: after a failed initial
        // load, Retry must show the loading state rather than an empty list.
        this.hasLoaded.set(true);
        this.assignments.set(
          pageHelpers.dropUpcomingChecklists(resp.assignments)
        );
        this.lastUpdatedTime.set(resp.lastUpdatedTime);
        this.stale.set(resp.stale);
        this.reconcileSelectedDevice();
      });
  }

  private setupDutsStream(): void {
    this.dutsRefreshRequests$
      .pipe(
        switchMap(() => {
          // Keep any previous error visible (with a disabled Retry) until
          // this request settles.
          this.dutsLoading.set(true);
          return this.dashboardService.listEnrolledDuts().pipe(
            catchError(err => {
              this.dutsError.set(pageHelpers.formatDutsLoadError(err));
              return of(null);
            }),
            finalize(() => this.dutsLoading.set(false))
          );
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(duts => {
        if (duts === null) {
          return;
        }
        this.duts.set(duts);
        this.dutsLoaded.set(true);
        this.dutsError.set(null);
      });
  }

  private reconcileSelectedDevice(): void {
    const current = this.selectedDevice();
    if (current && !this.deviceOptions().some(opt => opt.key === current)) {
      this.selectedDevice.set('');
    }
  }
}

function deviceKeyOf(assignment: IAssignmentView): string {
  return pageHelpers.normalizeDeviceKey(assignment.board, assignment.model);
}
