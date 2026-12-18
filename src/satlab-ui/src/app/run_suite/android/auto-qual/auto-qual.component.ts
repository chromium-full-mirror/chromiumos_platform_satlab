import {TableCellComponent} from '../../common/table-cell/table-cell.component';
import {toSelectedItem} from 'app/utils/operators';
import {CommonModule} from '@angular/common';
import {
  Component,
  EffectRef,
  OnDestroy,
  OnInit,
  computed,
  effect,
  signal,
  untracked,
  ChangeDetectionStrategy,
} from '@angular/core';
import {toObservable} from '@angular/core/rxjs-interop';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {IDut} from 'app/models/dut';
import {SelectableItem} from 'app/models/selectable_item';
import {AutocompleteComponent} from 'app/run_suite/common/autocomplete/autocomplete.component';
import {BasicSelectorComponent} from 'app/run_suite/common/basic-selector/basic-selector.component';
import {LoadingComponent} from 'app/run_suite/common/loading/loading.component';
import {
  AndroidService,
  FirmwareConfigParam,
  FirmwareReadabilityType,
  FirmwareTargetType,
} from 'app/services/android.service';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {TestEffort} from 'app/services/satlabrpc_pb';
import {toIterator} from 'app/utils/iterator';
import {resetSignals, wrapperLoading} from 'app/utils/operators';
import {from} from 'rxjs';
import {ActivatedRoute, Router, RouterModule} from '@angular/router';
import {MatSelectModule} from '@angular/material/select';
import {MatSlideToggleModule} from '@angular/material/slide-toggle';
import {ALBuildBasic, ICustomSettings} from 'app/models/run_suite_fields';
import {AdvancedSettingsComponent} from 'app/run_suite/common/advanced-settings/advanced-settings.component';
import {AndroidBuildPickerComponent} from '../../android/common/android-build-picker/android-build-picker.component';
import {BranchCompatibilityWarningComponent} from '../common/branch-compatibility-warning/branch-compatibility-warning.component';

export interface FirmwareRow {
  target: FirmwareTargetType;
  type: FirmwareReadabilityType;
  version: string;
}

/** Partner-facing AutoQual test effort statuses. */
export enum Status {
  WAITING_TO_START = 'Waiting to start',
  TESTING = 'Testing',
  NEEDS_YOUR_ACTION = 'Needs your action',
  GOOGLE_INVESTIGATING = 'Google is investigating',
  PASSED = 'Passed',
  FAILED = 'Failed',
  STOPPED = 'Stopped',
  STOPPING = 'Stopping',
  STOP_FAILED = 'Stop failed',
  UNKNOWN = 'Unknown',
}

@Component({
  selector: 'app-auto-qual',
  imports: [
    CommonModule,
    TableCellComponent,
    MatProgressSpinnerModule,
    LoadingComponent,
    BasicSelectorComponent,
    AutocompleteComponent,
    RouterModule,
    MatSelectModule,
    MatSlideToggleModule,
    AndroidBuildPickerComponent,
    AdvancedSettingsComponent,
    BranchCompatibilityWarningComponent,
  ],
  templateUrl: './auto-qual.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./auto-qual.component.scss'],
})
export class AutoQualComponent implements OnInit, OnDestroy {
  protected readonly ALL_COLUMNS = [
    'id',
    'target',
    'buildID',
    'apRo',
    'apRw',
    'ecRo',
    'ecRw',
    'gscRo',
    'gscRw',
    'fpmcuRo',
    'fpmcuRw',
    'pool',
    'testplan',
    'createdAt',
    'status',
    'resultsLink',
    'actions',
  ];
  private readonly DEFAULT_COLUMNS = this.ALL_COLUMNS.filter(
    col =>
      ![
        'apRo',
        'apRw',
        'ecRo',
        'ecRw',
        'gscRo',
        'gscRw',
        'fpmcuRo',
        'fpmcuRw',
      ].includes(col)
  );
  protected COLUMN_NAME_MAP: Record<string, string> = {
    id: 'Request ID',
    target: 'Target',
    buildID: 'Build ID',
    apRo: 'AP RO',
    apRw: 'AP RW',
    ecRo: 'EC RO',
    ecRw: 'EC RW',
    gscRo: 'GSC RO',
    gscRw: 'GSC RW',
    fpmcuRo: 'FPMCU RO',
    fpmcuRw: 'FPMCU RW',
    pool: 'Pool',
    testplan: 'TestPlan/Suite',
    createdAt: 'Created At',
    status: 'Status',
    progress: 'Progress',
    jobLink: 'Job Link',
    resultsLink: 'Results Link',
    actions: 'Actions',
  };

  protected isViewTestEffotLoading = signal<{show: boolean; message: string}>({
    show: false,
    message: '',
  });

  protected isScheduleRunLoading = signal<{show: boolean; message: string}>({
    show: false,
    message: '',
  });
  protected scheduleRunloading$ = toObservable(this.isScheduleRunLoading);

  protected selectedColumns = signal<string[]>([...this.DEFAULT_COLUMNS]);
  protected displayedColumns = computed(() => {
    const selected = this.selectedColumns();
    return this.ALL_COLUMNS.filter(col => selected.includes(col));
  });

  protected testRecords = signal<AutoQualTestRecord[]>([]);
  protected isMenuOpen = signal<boolean>(false);

  protected isScheduleRun = signal<boolean>(false);

  protected dutsSignal = signal<IDut[]>([]);
  protected boardSignal = signal<string>('');
  protected boardOptions = computed(() => {
    return toIterator(this.dutsSignal())
      .unique_by_where((a, b) => a.board === b.board)
      .map(dut => toSelectedItem(dut.board))
      .collect();
  });
  protected allModels = computed(() => {
    const board = this.boardSignal();
    return toIterator(this.dutsSignal())
      .filter(dut => dut.board === board)
      .map(dut => dut.model)
      .unique_by_where((a, b) => a === b)
      .collect();
  });
  protected modelSignal = signal<string>('');
  protected modelOptions = computed(() => {
    const duts = this.dutsSignal();
    const board = this.boardSignal();
    return toIterator(duts)
      .filter(dut => dut.board === board)
      .unique_by_where((a, b) => a.model === b.model)
      .map(dut => toSelectedItem(dut.model))
      .collect();
  });
  protected branchSignal = signal<string>('');
  protected branchOptions = signal<SelectableItem[]>([]);
  protected filteredBranchOptions = computed(() => {
    const model = this.modelSignal();
    const branches = this.branchOptions();
    const allModels = this.allModels();
    return model === ''
      ? branches
      : toIterator(branches)
          .filter(b => {
            return allModels.every(m => m === model || !b.text.includes(m));
          })
          .collect();
  });
  protected targetOptions = signal<SelectableItem[]>([]);
  protected boardTargetSignal = signal<string>('');
  protected boardTargetOptions = computed(() => {
    const board = this.boardSignal();
    const model = this.modelSignal();
    const targets = this.targetOptions();
    return toIterator(targets)
      .filter(t => {
        const target = t.text as string;
        return (
          (target.includes(board) || target.includes(model)) &&
          !target.includes('test_suites')
        );
      })
      .collect();
  });
  protected testTargetOptions = computed(() => {
    return toIterator(this.targetOptions())
      .filter(e => e.text.includes('test_suites'))
      .collect();
  });
  protected poolSignal = signal<string>('');
  protected poolOptions = computed(() => {
    const duts = this.dutsSignal();
    const board = this.boardSignal();
    const model = this.modelSignal();
    return toIterator(duts)
      .filter(
        dut => dut.board === board && (model === '' || dut.model === model)
      )
      .map(dut => dut.pools)
      .flatten()
      .unique_by()
      .map(p => toSelectedItem(p))
      .collect();
  });
  protected buildSignal = signal<string>('');
  protected buildOptions = signal<SelectableItem[]>([]);
  protected validBuildSignal = signal<string>('');
  protected testplanSignal = signal<string>('');

  protected isCrossBranchSignal = signal<boolean>(false);
  protected skipBootPrerequisiteSignal = signal<boolean>(false);
  protected customSettings: ICustomSettings = {
    skipBootPrerequisite: false,
  };
  protected testBranchSignal = signal<string>('');
  protected testTargetSignal = signal<string>('');
  protected testValidBuildSignal = signal<string>('');

  protected readonly firmwareTargetOptions: {
    value: FirmwareTargetType;
    label: string;
  }[] = [
    {value: 'ap', label: 'AP'},
    {value: 'ec', label: 'EC'},
    {value: 'gsc', label: 'GSC'},
    {value: 'fpmcu', label: 'FPMCU'},
  ];
  protected readonly firmwareTypeOptions: {
    value: FirmwareReadabilityType;
    label: string;
  }[] = [
    {value: 'ro', label: 'RO'},
    {value: 'rw', label: 'RW'},
  ];
  protected readonly MAX_FIRMWARE_ROWS =
    this.firmwareTargetOptions.length * this.firmwareTypeOptions.length;
  private readonly FIRMWARE_VERSION_REGEX = /^\d+\.\d+\.\d+$/;
  private readonly MAX_INT32 = 2147483647;

  protected isFirmwareVersionEnabledSignal = signal<boolean>(false);
  protected firmwareRowsSignal = signal<FirmwareRow[]>([
    {target: 'ap', type: 'ro', version: ''},
  ]);

  protected firmwareRowErrors = computed<string[]>(() => {
    const rows = this.firmwareRowsSignal();
    const pairCounts = new Map<string, number>();
    for (const row of rows) {
      const key = `${row.target}:${row.type}`;
      pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
    }

    return rows.map(row => {
      const key = `${row.target}:${row.type}`;
      if ((pairCounts.get(key) || 0) > 1) {
        return 'Duplicate target and type combination.';
      }
      const trimmed = row.version.trim();
      if (trimmed !== '') {
        if (!this.FIRMWARE_VERSION_REGEX.test(trimmed)) {
          return 'Format must be major.minor.patch (e.g. 1.2.3).';
        }
        const parts = trimmed.split('.').map(Number);
        if (parts.some(p => p > this.MAX_INT32)) {
          return 'Version numbers are out of range.';
        }
      }
      return '';
    });
  });

  protected isFirmwareValid = computed<boolean>(() => {
    if (!this.isFirmwareVersionEnabledSignal()) {
      return true;
    }
    return this.firmwareRowErrors().every(err => err === '');
  });

  protected notAvailableMsg = signal<string>('');

  protected isRunnable = computed(() => {
    const board = this.boardSignal();
    const model = this.modelSignal();
    const branch = this.branchSignal();
    const boardTarget = this.boardTargetSignal();
    const pool = this.poolSignal();
    const build = this.buildSignal();
    const validBuild = this.validBuildSignal();
    const testplan = this.testplanSignal();
    const errMsg = this.notAvailableMsg();

    const isCrossBranch = this.isCrossBranchSignal();
    const testBranch = this.testBranchSignal();
    const testTarget = this.testTargetSignal();
    const testValidBuild = this.testValidBuildSignal();

    const crossBranchValid = isCrossBranch
      ? testBranch !== '' && testTarget !== '' && testValidBuild !== ''
      : testTarget !== '';

    return (
      board !== '' &&
      model !== '' &&
      branch !== '' &&
      boardTarget !== '' &&
      pool !== '' &&
      build !== '' &&
      validBuild !== '' &&
      testplan !== '' &&
      crossBranchValid &&
      this.isFirmwareValid() &&
      !errMsg
    );
  });

  private readonly PAGE_SIZE = 20;
  private readonly SCROLL_BOTTOM_DIFF = 5;
  private pageToken = signal<string>('');
  private isEndOfList = signal<boolean>(false);
  private readonly STATE_MAPPING: Record<TestEffort.State, Status> = {
    [TestEffort.State.STATE_UNSPECIFIED]: Status.UNKNOWN,
    [TestEffort.State.CREATED]: Status.WAITING_TO_START,
    [TestEffort.State.QUEUED]: Status.WAITING_TO_START,
    [TestEffort.State.INCOMPLETE]: Status.TESTING,
    [TestEffort.State.UNREPORTED]: Status.TESTING,
    [TestEffort.State.RUNNING]: Status.TESTING,
    [TestEffort.State.BLOCKED]: Status.NEEDS_YOUR_ACTION,
    [TestEffort.State.INVESTIGATING]: Status.GOOGLE_INVESTIGATING,
    [TestEffort.State.SUCCEEDED]: Status.PASSED,
    [TestEffort.State.NOT_APPLICABLE]: Status.PASSED,
    [TestEffort.State.FAILED]: Status.FAILED,
    [TestEffort.State.CANCEL_REQUESTED]: Status.STOPPING,
    [TestEffort.State.CANCELLED]: Status.STOPPED,
    [TestEffort.State.CANCEL_FAILED]: Status.STOP_FAILED,
  };

  // A rejected cancellation may be retried, so STOP_FAILED stays cancelable.
  private readonly notCancelableStatus: Status[] = [
    Status.PASSED,
    Status.FAILED,
    Status.STOPPED,
    Status.STOPPING,
  ];

  private refs: EffectRef[] = [];

  constructor(
    private androidService: AndroidService,
    private rpcService: SatlabRpcService,
    private notification: NotificationService,
    private route: ActivatedRoute,
    private router: Router
  ) {
    this.refs = [
      effect(() => {
        this.__onBoardChanged(this.boardSignal());
      }),
      effect(() => {
        this.__onBranchChanged(this.branchSignal());
      }),
      effect(() => {
        const board = untracked(() => this.boardSignal());
        const branch = untracked(() => this.branchSignal());
        const boardTarget = this.boardTargetSignal();
        const testTarget = this.testTargetSignal();
        const isCrossBranch = this.isCrossBranchSignal();
        const targets = isCrossBranch
          ? [boardTarget]
          : [boardTarget, testTarget];
        if (board !== '' && branch !== '' && !targets.includes('')) {
          this.__listBuilds(board, branch, targets);
        }
      }),
    ];
  }

  ngOnInit() {
    this.__listTestEfforts(this.PAGE_SIZE, this.pageToken());
    this.__listDuts();

    this.route.url.subscribe(url => {
      const isSchedule = url.some(segment => segment.path === 'schedule');
      this.isScheduleRun.set(isSchedule);
    });
  }

  ngOnDestroy(): void {
    this.refs.forEach(ref => ref.destroy());
  }

  protected trackById(_: number, record: AutoQualTestRecord) {
    return record.id.str;
  }
  protected trackByCol(_: number, col: string) {
    return col;
  }

  protected onPropsChanged(key: string, value: string) {
    console.log(`key: ${key}, value:${value}`);
    switch (key) {
      case 'board':
        this.boardSignal.set((value as string).trim());
        resetSignals([
          this.modelSignal,
          this.branchSignal,
          this.boardTargetSignal,
          this.poolSignal,
          this.buildSignal,
          this.validBuildSignal,
          this.branchOptions,
          this.targetOptions,
          this.buildOptions,
          this.notAvailableMsg,
          this.testTargetSignal,
        ]);
        break;
      case 'model':
        this.modelSignal.set((value as string).trim());
        resetSignals([
          this.branchSignal,
          this.boardTargetSignal,
          this.validBuildSignal,
          this.buildSignal,
          this.poolSignal,
          this.targetOptions,
          this.buildOptions,
          this.testTargetSignal,
        ]);
        break;
      case 'branch':
        this.branchSignal.set((value as string).trim());
        resetSignals([
          this.boardTargetSignal,
          this.buildSignal,
          this.validBuildSignal,
          this.targetOptions,
          this.buildOptions,
          this.notAvailableMsg,
          this.testTargetSignal,
        ]);

        this.allModels().forEach(m => {
          if (value.includes(m) && this.modelSignal() !== m) {
            this.modelSignal.set(m);
          }
        });
        break;
      case 'boardTarget':
        this.boardTargetSignal.set((value as string).trim());
        resetSignals([
          this.buildSignal,
          this.validBuildSignal,
          this.buildOptions,
          this.notAvailableMsg,
        ]);
        break;
      case 'testTarget':
        resetSignals([this.buildSignal, this.validBuildSignal]);
        this.testTargetSignal.set((value as string).trim());
        break;
      case 'pool':
        this.poolSignal.set((value as string).trim());
        break;
      case 'build':
        this.buildSignal.set((value as string).trim());
        this.validBuildSignal.set((value as string).trim());
        resetSignals([this.notAvailableMsg]);
        break;
    }
  }

  protected toggleMenu() {
    this.isMenuOpen.update(open => !open);
  }

  protected onColumnClicked(col: string) {
    const cur = this.selectedColumns();
    const isIncluded = cur.includes(col);

    if (isIncluded && cur.length === 1) {
      return;
    }

    const nextValue = isIncluded ? cur.filter(c => c !== col) : [...cur, col];

    this.selectedColumns.set(nextValue);
  }

  protected onScroll(event: Event) {
    const element = event.target as HTMLElement;
    const isBottom =
      element.scrollHeight - element.scrollTop <=
      element.clientHeight + this.SCROLL_BOTTOM_DIFF;

    if (
      isBottom &&
      !this.isEndOfList() &&
      !this.isViewTestEffotLoading().show
    ) {
      this.__listTestEfforts(this.PAGE_SIZE, this.pageToken());
    }
  }

  // For retry button next phase
  protected onRetryActionClicked(p: {
    board: string;
    model: string;
    branch: string;
    target: string;
    build: string;
    testplan: string;
    pools: {label: string; type: number}[];
  }) {
    const confirmed = window.confirm(
      'Are you sure you want to retry test effort?'
    );
    if (confirmed) {
      this.__createTestEffort(p);
    }
  }

  protected onCancelActionClicked(recordId: string) {
    const confirmed = window.confirm(
      `Are you sure you want to cancel test effort ${recordId}?`
    );
    if (confirmed) {
      this.__cancelTestEffort(recordId);
    }
  }

  protected onSwitchScheduleRunClicked() {
    if (this.isScheduleRun()) {
      // We're already on the schedule page, go back
      this.router.navigate(['/run_tests/android/autoqual']);
      return;
    }

    this.router.navigate(['/run_tests/android/autoqual/schedule']);
  }

  protected onCrossBranchTestingChanged(value: boolean) {
    resetSignals([
      this.buildSignal,
      this.validBuildSignal,
      this.buildOptions,
      this.testBranchSignal,
      this.testTargetSignal,
      this.testValidBuildSignal,
    ]);
    this.isCrossBranchSignal.set(value);
  }

  protected onFirmwareVersionEnabledChanged(value: boolean) {
    this.isFirmwareVersionEnabledSignal.set(value);
    if (!value) {
      this.firmwareRowsSignal.set([{target: 'ap', type: 'ro', version: ''}]);
    }
  }

  protected onAddFirmwareRowClicked() {
    const rows = this.firmwareRowsSignal();
    if (rows.length >= this.MAX_FIRMWARE_ROWS) {
      return;
    }

    const usedPairs = new Set(rows.map(r => `${r.target}:${r.type}`));
    let nextTarget: FirmwareTargetType = 'ap';
    let nextType: FirmwareReadabilityType = 'ro';
    let found = false;

    for (const targetOpt of this.firmwareTargetOptions) {
      for (const typeOpt of this.firmwareTypeOptions) {
        if (!usedPairs.has(`${targetOpt.value}:${typeOpt.value}`)) {
          nextTarget = targetOpt.value;
          nextType = typeOpt.value;
          found = true;
          break;
        }
      }
      if (found) {
        break;
      }
    }

    this.firmwareRowsSignal.set([
      ...rows,
      {target: nextTarget, type: nextType, version: ''},
    ]);
  }

  protected onRemoveFirmwareRowClicked(index: number) {
    const rows = this.firmwareRowsSignal();
    if (rows.length <= 1) {
      return;
    }
    this.firmwareRowsSignal.set(rows.filter((_, i) => i !== index));
  }

  protected onFirmwareTargetChanged(index: number, target: FirmwareTargetType) {
    this.firmwareRowsSignal.update(rows =>
      rows.map((row, i) => (i === index ? {...row, target} : row))
    );
  }

  protected onFirmwareTypeChanged(
    index: number,
    type: FirmwareReadabilityType
  ) {
    this.firmwareRowsSignal.update(rows =>
      rows.map((row, i) => (i === index ? {...row, type} : row))
    );
  }

  protected onFirmwareVersionInputChanged(index: number, event: Event) {
    const version = (event.target as HTMLInputElement).value;
    this.firmwareRowsSignal.update(rows =>
      rows.map((row, i) => (i === index ? {...row, version} : row))
    );
  }

  protected trackByFirmwareRowIndex(index: number) {
    return index;
  }

  protected onAdvancedSettingsChanged(settings: ICustomSettings) {
    this.customSettings = settings;
    this.skipBootPrerequisiteSignal.set(!!settings.skipBootPrerequisite);
  }

  protected onTestBranchTargetBuildChanged(value: ALBuildBasic) {
    this.testBranchSignal.set(value.branch);
    this.testTargetSignal.set(value.target);
    this.testValidBuildSignal.set(value.build);
  }

  protected onLoadingChanged(loadingWithMsg: {show: boolean; message: string}) {
    this.isScheduleRunLoading.set(loadingWithMsg);
  }

  protected onScheduleClicked() {
    const testplan = this.testplanSignal();
    const isCrossBranch = this.isCrossBranchSignal();
    const firmwareConfigs: FirmwareConfigParam[] =
      this.isFirmwareVersionEnabledSignal()
        ? this.firmwareRowsSignal()
            .filter(row => row.version.trim() !== '')
            .map(row => {
              const [major, minor, patch] = row.version
                .trim()
                .split('.')
                .map(Number);
              return {
                target: row.target,
                type: row.type,
                major,
                minor,
                patch,
              };
            })
        : [];

    this.__createTestEffort({
      board: this.boardSignal(),
      model: this.modelSignal(),
      branch: this.branchSignal(),
      target: this.boardTargetSignal(),
      build: this.validBuildSignal(),
      testplan: testplan,
      pools: [{label: this.poolSignal(), type: 1}],
      testBranch: isCrossBranch ? this.testBranchSignal() : this.branchSignal(),
      testTarget: this.testTargetSignal(),
      testBuild: isCrossBranch
        ? this.testValidBuildSignal()
        : this.validBuildSignal(),
      skipBootPrerequisite: this.skipBootPrerequisiteSignal(),
      firmwareConfigs: firmwareConfigs.length > 0 ? firmwareConfigs : undefined,
    });
  }

  protected onTestplanValueChanged(e: Event) {
    const value = (e.target as HTMLInputElement).value;
    this.testplanSignal.set(value);
  }

  protected onReloadTestRecordsClicked() {
    this.pageToken.set('');
    this.isEndOfList.set(false);
    this.testRecords.set([]);
    this.__listTestEfforts(this.PAGE_SIZE, this.pageToken());
  }

  private __listTestEfforts(pageSize: number, pageToken: string) {
    wrapperLoading(
      from(this.androidService.listTestEfforts(pageSize, pageToken)),
      this.isViewTestEffotLoading,
      'Loading test efforts...'
    ).subscribe({
      next: e => {
        const token = e.getNextPageToken();
        this.pageToken.set(token);
        this.isEndOfList.set(token === '' ? true : false);
        this.testRecords.set([
          ...this.testRecords(),
          ...e.getEffortsList().map(eff => {
            const effortId = eff.getId();
            const board = eff.getBoard();
            const model = eff.getModel();
            const build = eff.getAndroid()?.getBuildId() || '';
            const pools = eff.getPoolsList();
            const testplan = eff.getTestplan();
            const date = eff.getCreatedAt()?.toDate() || null;
            const status = this.STATE_MAPPING[eff.getState()] || Status.UNKNOWN;
            const resultLink = eff.getTesthausUrl();
            const fw = extractFirmwareColumns(eff.getFirmwareConfigsList());

            return {
              id: {str: effortId},
              target: {
                str: board && model ? `${board}/${model}` : '',
              },
              buildID: {str: build},
              apRo: {str: fw.apRo},
              apRw: {str: fw.apRw},
              ecRo: {str: fw.ecRo},
              ecRw: {str: fw.ecRw},
              gscRo: {str: fw.gscRo},
              gscRw: {str: fw.gscRw},
              fpmcuRo: {str: fw.fpmcuRo},
              fpmcuRw: {str: fw.fpmcuRw},
              pool: {
                str: pools.map(p => p.getLabel()).join(','),
              },
              testplan: {str: testplan},
              createdAt: {date: date},
              status: {status: status, message: eff.getStatusMessage()},
              resultsLink: {link: resultLink},
              actions: [
                {
                  btn: 'Cancel',
                  fn: () => {
                    this.onCancelActionClicked(effortId);
                  },
                  isDisabled: this.notCancelableStatus.includes(status),
                },
              ],
            };
          }),
        ]);
      },
      error: err => {
        this.notification.error(`List Test Efforts failed: ${err}`, {
          dismiss: false,
        });
      },
    });
  }

  private __createTestEffort(p: {
    board: string;
    model: string;
    branch: string;
    target: string;
    build: string;
    testplan: string;
    pools: {
      label: string;
      type: number;
    }[];
    satlabID?: string;
    product?: string;
    testBranch?: string;
    testTarget?: string;
    testBuild?: string;
    skipBootPrerequisite?: boolean;
    firmwareConfigs?: FirmwareConfigParam[];
  }) {
    wrapperLoading(
      from(
        this.androidService.createTestEffort({
          board: p.board,
          model: p.model,
          branch: p.branch,
          target: p.target,
          build: p.build,
          testplan: p.testplan,
          pools: p.pools,
          satlabID: p.satlabID,
          product: p.product,
          testBranch: p.testBranch,
          testTarget: p.testTarget,
          testBuild: p.testBuild,
          skipBootPrerequisite: p.skipBootPrerequisite,
          firmwareConfigs: p.firmwareConfigs,
        })
      ),
      this.isScheduleRunLoading,
      'Creating test effort...'
    ).subscribe({
      next: e => {
        const id = e.getId();
        this.notification.info(`Test effort ${id} created successfully.`, {
          dismiss: true,
        });
        this.router.navigate(['/run_tests/android/autoqual']);
      },
      error: err => {
        this.notification.error(`Create Test Effort failed: ${err}`, {
          dismiss: false,
        });
      },
    });
  }

  private __cancelTestEffort(testEffortID: string) {
    wrapperLoading(
      from(this.androidService.cancelTestEffort(testEffortID)),
      this.isViewTestEffotLoading,
      'Cancelling test effort...'
    ).subscribe({
      next: () => {
        this.notification.info(
          `Cancellation of test effort ${testEffortID} requested.`,
          {dismiss: true}
        );
        // Reload after the loading wrapper of this call has finished.
        queueMicrotask(() => this.onReloadTestRecordsClicked());
      },
      error: err => {
        this.notification.error(`Cancel Test Effort failed: ${err}`, {
          dismiss: false,
        });
        // The effort may have changed state, e.g. finished before the request.
        queueMicrotask(() => this.onReloadTestRecordsClicked());
      },
    });
  }

  private __listDuts() {
    wrapperLoading(
      from(this.rpcService.listEnrolledDUTs()),
      this.isScheduleRunLoading,
      'Loading DUTs...'
    ).subscribe({
      next: duts => {
        this.dutsSignal.set(duts);
      },
      error: err => {
        this.notification.error(`List DUTs failed: ${err}`, {
          dismiss: false,
        });
      },
    });
  }

  private __onBoardChanged(board: string) {
    if (board) {
      this.__listBranches([...this.allModels(), board]);
    }
  }

  private __onBranchChanged(branch: string) {
    if (branch) {
      this.__listTargets(branch);
    }
  }

  protected onBuildInputChanged(value: string) {
    this.buildSignal.set((value as string).trim());
    resetSignals([this.validBuildSignal, this.notAvailableMsg]);
    const board = this.boardSignal();
    const branch = this.branchSignal();
    const targets = this.isCrossBranchSignal()
      ? [this.boardTargetSignal()]
      : [this.boardTargetSignal(), this.testTargetSignal()];
    const build = this.buildSignal();
    if (board !== '' && branch !== '' && targets.length > 0 && build !== '') {
      this.__isBuildValid(board, branch, targets, build);
    }
  }

  private __isBuildValid(
    board: string,
    branch: string,
    targets: string[],
    build: string
  ) {
    wrapperLoading(
      this.androidService.validateBuild(board, branch, targets, build),
      this.isScheduleRunLoading,
      'Validating build...'
    ).subscribe({
      next: isValid => {
        if (isValid) {
          this.validBuildSignal.set(build);
          this.notAvailableMsg.set('');
        } else {
          this.validBuildSignal.set('');
          this.notAvailableMsg.set('This build is not valid.');
        }
      },
      error: e => {
        this.notification.error(`Validate build failed: ${e}`, {
          dismiss: false,
        });
      },
    });
  }

  private __listBranches(boardModel: string[]) {
    wrapperLoading(
      this.androidService.listBranches(boardModel),
      this.isScheduleRunLoading,
      'Listing OS branches...'
    ).subscribe({
      next: branches => {
        this.notAvailableMsg.set(
          branches.length === 0
            ? 'No branches available for the selected board/model.'
            : ''
        );
        this.branchOptions.set(branches.map(toSelectedItem));
      },
      error: err => {
        this.notification.error(`List branches failed: ${err}`, {
          dismiss: false,
        });
      },
    });
  }

  private __listTargets(branch: string) {
    wrapperLoading(
      this.androidService.listTargets(branch),
      this.isScheduleRunLoading,
      'Listing OS targets...'
    ).subscribe({
      next: targets => {
        this.notAvailableMsg.set(
          targets.length === 0
            ? 'No targets available for the selected branch.'
            : ''
        );
        this.targetOptions.set(targets.map(toSelectedItem));
      },
      error: err => {
        this.notification.error(`List targets failed: ${err}`, {
          dismiss: false,
        });
      },
    });
  }

  private __listBuilds(board: string, branch: string, targets: string[]) {
    wrapperLoading(
      this.androidService.listBuilds(board, branch, targets),
      this.isScheduleRunLoading,
      'Listing OS builds...'
    ).subscribe({
      next: builds => {
        this.notAvailableMsg.set(
          builds.length === 0
            ? 'No builds available for the selected target.'
            : ''
        );
        this.buildOptions.set(builds.map(toSelectedItem));
      },
      error: err => {
        this.notification.error(`List builds failed: ${err}`, {dismiss: false});
      },
    });
  }
}

interface FirmwareColumns {
  apRo: string;
  apRw: string;
  ecRo: string;
  ecRw: string;
  gscRo: string;
  gscRw: string;
  fpmcuRo: string;
  fpmcuRw: string;
}

function extractFirmwareColumns(
  configs: TestEffort.FirmwareConfig[]
): FirmwareColumns {
  const cols: FirmwareColumns = {
    apRo: '',
    apRw: '',
    ecRo: '',
    ecRw: '',
    gscRo: '',
    gscRw: '',
    fpmcuRo: '',
    fpmcuRw: '',
  };

  for (const cfg of configs) {
    const target = cfg.getFirmwareTarget();
    if (!target) {
      continue;
    }

    let prefix: 'ap' | 'ec' | 'gsc' | 'fpmcu' | null = null;
    let version = '';
    const ap = target.getAp();
    const ec = target.getEc();
    const gsc = target.getGsc();
    const fpmcu = target.getFpmcu();

    if (ap) {
      prefix = 'ap';
      version = `${ap.getMajorVersion()}.${ap.getMinorVersion()}.${ap.getPatchNumber()}`;
    } else if (ec) {
      prefix = 'ec';
      version = `${ec.getMajorVersion()}.${ec.getMinorVersion()}.${ec.getPatchNumber()}`;
    } else if (gsc) {
      prefix = 'gsc';
      version = `${gsc.getMajorVersion()}.${gsc.getMinorVersion()}.${gsc.getGeneration()}`;
    } else if (fpmcu) {
      prefix = 'fpmcu';
      version = `${fpmcu.getMajorVersion()}.${fpmcu.getMinorVersion()}.${fpmcu.getPatchNumber()}`;
    }

    if (!prefix) {
      continue;
    }

    // MoblabAPI merges RO and RW into one FirmwareConfig when they share the
    // same target and version, so iterate all firmware_types.
    for (const fwType of cfg.getFirmwareTypesList()) {
      if (fwType === TestEffort.FirmwareType.FIRMWARE_TYPE_READ_ONLY) {
        cols[`${prefix}Ro`] = version;
      } else if (fwType === TestEffort.FirmwareType.FIRMWARE_TYPE_READ_WRITE) {
        cols[`${prefix}Rw`] = version;
      }
    }
  }

  return cols;
}

interface AutoQualTestRecord {
  id: StringCell;
  target: StringCell;
  buildID: StringCell;
  apRo: StringCell;
  apRw: StringCell;
  ecRo: StringCell;
  ecRw: StringCell;
  gscRo: StringCell;
  gscRw: StringCell;
  fpmcuRo: StringCell;
  fpmcuRw: StringCell;
  pool: StringCell;
  testplan: StringCell;
  createdAt: DateCell;
  status: StatusCell;
  resultsLink: LinkCell;
  actions: ButtonCell[];
}

export type StringCell = {
  str: string;
};

export type StatusCell = {
  status: Status;
  // Explanation of the status shown below the chip and as its tooltip, if any.
  message?: string;
};

export type DateCell = {
  date: Date;
};

export type LinkCell = {
  link: string;
};

export type ButtonCell = {
  btn: string;
  fn: () => void;
  isDisabled?: boolean;
};
