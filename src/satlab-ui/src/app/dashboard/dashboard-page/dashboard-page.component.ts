import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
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
import {catchError, finalize, map, of, Subject, switchMap} from 'rxjs';
import {IDut} from '../../models/dut';
import {
  AssignmentStateTab,
  formatDeviceKey,
  IAssignmentView,
  IPresetView,
} from '../../models/presets';
import {PresetsDashboardService} from '../../services/presets-dashboard.service';
import {
  AssignmentCardComponent,
  IRunAssignmentEvent,
} from '../assignment-card/assignment-card.component';
import {IDutDialogContext} from '../dialog-helpers';
import {extractErrorMessage} from '../error-helpers';
import {
  ILaunchPresetDialogData,
  LaunchPresetDialogComponent,
} from '../launch-preset-dialog/launch-preset-dialog.component';
import {
  IRunAllDialogData,
  RunAllDialogComponent,
} from '../run-all-dialog/run-all-dialog.component';

interface StateTabDef {
  readonly state: AssignmentStateTab;
  readonly label: string;
}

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

const STATE_TABS: readonly StateTabDef[] = [
  {state: 'ACTIVE', label: 'Active'},
  {state: 'COMPLETED', label: 'Completed'},
  {state: 'UPCOMING', label: 'Upcoming'},
];

const LOAD_PRESETS_FALLBACK_ERROR =
  'Failed to load preset assignments from Satlab RPC server.';
const LOAD_PRESETS_TIMEOUT_ERROR =
  'Timed out loading checklists from the Satlab RPC server. Try again.';
const LOAD_DUTS_FALLBACK_ERROR = 'unknown error';
const LOAD_DUTS_TIMEOUT_ERROR = 'request timed out';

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

  @ViewChildren('stateTabBtn')
  private tabButtons?: QueryList<ElementRef<HTMLButtonElement>>;

  protected readonly stateTabs = STATE_TABS;
  protected readonly assignments = signal<readonly IAssignmentView[]>([]);
  protected readonly duts = signal<readonly IDut[]>([]);
  protected readonly dutsLoaded = signal<boolean>(false);
  protected readonly dutsLoading = signal<boolean>(false);
  protected readonly dutsError = signal<string | null>(null);
  protected readonly lastUpdatedTime = signal<Date | null>(null);
  protected readonly stale = signal<boolean>(false);
  protected readonly isLoading = signal<boolean>(false);
  protected readonly hasLoaded = signal<boolean>(false);
  protected readonly errorMessage = signal<string>('');
  protected readonly selectedDevice = signal<string>('');
  protected readonly selectedTab = signal<AssignmentStateTab>('ACTIVE');

  protected readonly deviceDutReadiness = computed<
    ReadonlyMap<string, DeviceDutReadiness>
  >(() => {
    const byDevice = new Map<string, DeviceDutReadiness>();
    for (const dut of this.duts()) {
      if (!dut.hostname) {
        continue;
      }
      const key = normalizeDeviceKey(dut.board, dut.model);
      const entry = byDevice.get(key) ?? {ready: 0, total: 0};
      entry.total++;
      if ((dut.status ?? '').trim().toLowerCase() === 'ready') {
        entry.ready++;
      }
      byDevice.set(key, entry);
    }
    return byDevice;
  });

  protected readonly deviceOptions = computed<readonly DeviceOption[]>(() => {
    const byKey = new Map<string, DeviceOption>();
    for (const assignment of this.assignments()) {
      const key = normalizeDeviceKey(assignment.board, assignment.model);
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

  protected readonly deviceFilteredAssignments = computed<
    readonly IAssignmentView[]
  >(() => {
    const device = this.selectedDevice();
    if (!device) {
      return this.assignments();
    }
    return this.assignments().filter(
      a => normalizeDeviceKey(a.board, a.model) === device
    );
  });

  protected readonly stateCounts = computed<
    Readonly<Record<AssignmentStateTab, number>>
  >(() => {
    const counts: Record<AssignmentStateTab, number> = {
      ACTIVE: 0,
      COMPLETED: 0,
      UPCOMING: 0,
    };
    for (const assignment of this.deviceFilteredAssignments()) {
      counts[toStateTab(assignment.state)]++;
    }
    return counts;
  });

  protected readonly visibleAssignments = computed<readonly IAssignmentView[]>(
    () => {
      const tab = this.selectedTab();
      return this.deviceFilteredAssignments().filter(
        a => toStateTab(a.state) === tab
      );
    }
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

  protected selectTab(tab: AssignmentStateTab): void {
    this.selectedTab.set(tab);
  }

  protected onTabKeydown(event: KeyboardEvent, currentIndex: number): void {
    const total = this.stateTabs.length;
    let nextIndex = -1;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % total;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    } else {
      return;
    }
    event.preventDefault();
    this.selectedTab.set(this.stateTabs[nextIndex].state);
    this.tabButtons?.get(nextIndex)?.nativeElement.focus();
  }

  protected onDeviceChange(device: string): void {
    this.selectedDevice.set(device);
  }

  protected getReadyDutCount(assignment: IAssignmentView): number | null {
    if (!this.dutsLoaded() || this.duts().length === 0) {
      return null;
    }
    const key = normalizeDeviceKey(assignment.board, assignment.model);
    return this.deviceDutReadiness().get(key)?.ready ?? 0;
  }

  protected getTotalDutCount(assignment: IAssignmentView): number | null {
    if (!this.dutsLoaded() || this.duts().length === 0) {
      return null;
    }
    const key = normalizeDeviceKey(assignment.board, assignment.model);
    return this.deviceDutReadiness().get(key)?.total ?? 0;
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
          this.errorMessage.set('');
          return {forceRefresh, requestId};
        }),
        switchMap(({forceRefresh, requestId}) =>
          this.dashboardService.getDevicePresets(forceRefresh).pipe(
            // switchMap unsubscribes superseded requests, so only the latest
            // request can reach catchError.
            catchError(err => {
              this.errorMessage.set(
                extractErrorMessage(
                  err,
                  LOAD_PRESETS_FALLBACK_ERROR,
                  LOAD_PRESETS_TIMEOUT_ERROR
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
        this.assignments.set(resp.assignments);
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
              const detail = extractErrorMessage(
                err,
                LOAD_DUTS_FALLBACK_ERROR,
                LOAD_DUTS_TIMEOUT_ERROR
              ).replace(/\.+$/, '');
              this.dutsError.set(`Couldn't load enrolled DUTs: ${detail}.`);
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

function normalizeDeviceKey(board: string, model: string): string {
  return formatDeviceKey(
    (board ?? '').trim().toLowerCase(),
    (model ?? '').trim().toLowerCase()
  );
}

/**
 * Maps an assignment state to its tab. Unknown (future) states are grouped
 * under Active so they never silently disappear; their cards render a
 * degraded, non-launchable state badge.
 */
function toStateTab(state: string): AssignmentStateTab {
  if (state === 'COMPLETED' || state === 'UPCOMING') {
    return state;
  }
  return 'ACTIVE';
}
