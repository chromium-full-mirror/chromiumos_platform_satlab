import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Inject,
  OnDestroy,
  OnInit,
} from '@angular/core';
import {MatAutocompleteTrigger} from '@angular/material/autocomplete';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {IDut} from 'app/models/dut';
import {SelectableItem} from 'app/models/selectable_item';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {PrepareDutForDogfoodResponse} from 'app/services/satlabrpc_pb';
import {ClientReadableStream} from 'grpc-web';

export type DogfoodStageStatus =
  | 'pending'
  | 'running'
  | 'pass'
  | 'skipped'
  | 'fail';
export type DogfoodImageCacheStatus = 'idle' | 'caching' | 'cached' | 'failed';
export type DogfoodOSType = 'chromeos' | 'android';
export type DogfoodAndroidImageType =
  | 'consumer'
  | 'hpa'
  | 'userdebug'
  | 'corp_userdebug';

export interface DogfoodAndroidBranchOption {
  milestone: string;
  branch: string;
  supportsSignedUser: boolean;
}

export interface DogfoodAndroidImageTypeOption {
  value: DogfoodAndroidImageType;
  label: string;
  description: string;
  requiresSignedBranch: boolean;
}

export interface DogfoodImageCacheState {
  imagePath: string;
  label: string;
  status: DogfoodImageCacheStatus;
  bytesDownloaded: number;
  totalBytes: number;
  error: string;
}

export interface DogfoodTargetDut {
  id: string;
  selected: boolean;
  hostname: string;
  servoSerial: string;
  deviceType: string;
  hasGscSibling: boolean;
  ipAddress: string;
  macAddress: string;
  board: string;
  model: string;
  discoverySource: string;
  hint: string;
  chromeosVersion: string;
  androidBranch: string;
  androidTarget: string;
  imagePath: string;
  goldeneyeUrl: string;
  gcsBrowserUrl: string;
  isResolvingImage: boolean;
  imageResolveHint: string;
  imageResolveSeq: number;
  prepSeq: number;
  preparedOsType: DogfoodOSType | null;
  isPreparing: boolean;
  overallStatus: DogfoodStageStatus;
  lockdownStatus: DogfoodStageStatus;
  usbFlashStatus: DogfoodStageStatus;
  recoveryStatus: DogfoodStageStatus;
  rebootPingStatus: DogfoodStageStatus;
  ccdLockStatus: DogfoodStageStatus;
  consoleLogs: string;
  lastError: string;
  powerButtonPromptActive: boolean;
  awaitingUserConfirmation: boolean;
  confirmationPrompt: string;
  sendingConfirmation: boolean;
  activeStream?: ClientReadableStream<PrepareDutForDogfoodResponse>;
}

const DEFAULT_GOLDENEYE_URL =
  'https://cros-goldeneye.corp.google.com/chromeos/console/liveBuilds';
const DEFAULT_ANDROID_BUILD_URL = 'https://android-build.corp.google.com/';
const EMPTY_SELECTABLE_ITEMS: SelectableItem[] = [];

@Component({
  selector: 'app-dogfood-preparation-wizard',
  templateUrl: './dogfood-preparation-wizard.component.html',
  styleUrls: ['./dogfood-preparation-wizard.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class DogfoodPreparationWizardComponent implements OnInit, OnDestroy {
  protected readonly isSelectedEnrolledMode: boolean;
  protected dutsQueue: DogfoodTargetDut[] = [];
  protected selectedTabIndex = 0; // 0 = Overview tab; 1..N = individual DUT tabs
  protected anyDutPrepared = false;

  // Detection & board/model options state
  protected isDetectingDuts = false;
  protected detectError = '';
  protected boardOptions: SelectableItem[] = [];
  protected loadingBoards = false;
  protected modelsByBoard: Record<string, SelectableItem[]> = {};
  protected loadingModelsByBoard: Record<string, boolean> = {};

  // Global OS & Android Desktop settings (apply across all DUTs)
  protected selectedOsType: DogfoodOSType = 'chromeos';
  protected selectedAndroidBranch = '';
  protected selectedAndroidImageType: DogfoodAndroidImageType = 'consumer';
  protected androidBranches: DogfoodAndroidBranchOption[] = [];
  protected androidImageTypeOptions: DogfoodAndroidImageTypeOption[] = [];
  protected loadingAndroidBranches = false;
  protected androidBranchesError = '';

  // Bulk board/model application controls (Overview tab)
  protected bulkBoard = '';
  protected bulkModel = '';
  protected waitMinutes = 10;

  // Shared background caching service progress map (keyed by imagePath)
  protected imageCacheByPath: Record<string, DogfoodImageCacheState> = {};

  private readonly pendingModelLoads = new Map<string, Promise<SelectableItem[]>>();
  private readonly autocompleteDrafts = new Map<string, string>();
  private readonly cacheRequestSeqByPath = new Map<string, number>();
  private readonly cacheAppliedSeqByPath = new Map<string, number>();
  private readonly cacheStartInFlightCount = new Map<string, number>();
  private pendingAndroidBranchesLoad?: Promise<void>;
  private osChangeSeq = 0;
  private bulkApplySeq = 0;
  private userEditedWaitMinutes = false;
  private cachePollTimer?: ReturnType<typeof setTimeout>;
  private cachePollInFlight = false;
  private destroyed = false;

  constructor(
    @Inject(MAT_DIALOG_DATA)
    data: {selectedDUTs?: IDut[]},
    private dialogRef: MatDialogRef<DogfoodPreparationWizardComponent>,
    private service: SatlabRpcService,
    private notification: NotificationService,
    private cdr: ChangeDetectorRef
  ) {
    const enrolled = (data?.selectedDUTs ?? []).filter(
      d => (d.hostname || '').trim() !== ''
    );
    this.isSelectedEnrolledMode = enrolled.length > 0;
    if (this.isSelectedEnrolledMode) {
      this.dutsQueue = enrolled.map((d, idx) =>
        this.createTargetFromEnrolledDut(d, idx)
      );
    }
    this.refreshAndroidImageTypeOptions();
  }

  ngOnInit(): void {
    this.loadBoards();
    if (this.isSelectedEnrolledMode) {
      this.initializeDetectedDuts();
    } else {
      this.detectUnenrolledDuts();
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopCachePolling();
    for (const dut of this.dutsQueue) {
      dut.activeStream?.cancel();
      dut.activeStream = undefined;
    }
  }

  // ---- Global OS / Android Helpers ----

  protected get isAndroidOs(): boolean {
    return this.selectedOsType === 'android';
  }

  protected get isSelectedAndroidBranchSignedSupported(): boolean {
    if (!this.selectedAndroidBranch) {
      return true;
    }
    const found = this.androidBranches.find(
      b => b.milestone === this.selectedAndroidBranch
    );
    if (found) {
      return found.supportsSignedUser;
    }
    return this.selectedAndroidBranch.toLowerCase() !== 'trunk';
  }

  protected get isSelectedAndroidUserdebug(): boolean {
    return (
      this.isAndroidOs &&
      (this.selectedAndroidImageType === 'userdebug' ||
        this.selectedAndroidImageType === 'corp_userdebug')
    );
  }

  protected trackByBranchMilestone(
    _index: number,
    b: DogfoodAndroidBranchOption
  ): string {
    return b.milestone;
  }

  protected trackByImageTypeValue(
    _index: number,
    opt: DogfoodAndroidImageTypeOption
  ): string {
    return opt.value;
  }

  protected trackByCacheImagePath(
    _index: number,
    entry: DogfoodImageCacheState
  ): string {
    return entry.imagePath;
  }

  protected trackByActionNeededDut(
    _index: number,
    item: {dut: DogfoodTargetDut; tabIndex: number}
  ): string {
    return item.dut.id;
  }

  private refreshAndroidImageTypeOptions(): void {
    const isTrunk = this.selectedAndroidBranch.toLowerCase() === 'trunk';
    const weeklyPrefix = isTrunk ? 'Trunkfood Weekly' : 'Nextfood Weekly';
    this.androidImageTypeOptions = [
      {
        value: 'consumer',
        label: 'Consumer (MP-signed)',
        description: '<device>-user',
        requiresSignedBranch: true,
      },
      {
        value: 'hpa',
        label: 'HPA / Corp (MP-signed)',
        description: '<device>_corp-user',
        requiresSignedBranch: true,
      },
      {
        value: 'userdebug',
        label: `${weeklyPrefix} — Non-corp (userdebug)`,
        description: '<device>-userdebug',
        requiresSignedBranch: false,
      },
      {
        value: 'corp_userdebug',
        label: `${weeklyPrefix} — Basic Access / Corp (userdebug)`,
        description: '<device>_corp-userdebug',
        requiresSignedBranch: false,
      },
    ];
  }

  protected get selectedAndroidImageTypeLabel(): string {
    const opt = this.androidImageTypeOptions.find(
      o => o.value === this.selectedAndroidImageType
    );
    return opt ? opt.label : this.selectedAndroidImageType;
  }

  protected get activeAndroidBranchDashboardUrl(): string {
    const found = this.androidBranches.find(
      b => b.milestone === this.selectedAndroidBranch
    );
    if (found && found.branch) {
      return `https://android-build.corp.google.com/builds/branches/${encodeURIComponent(
        found.branch
      )}/grid`;
    }
    return DEFAULT_ANDROID_BUILD_URL;
  }

  protected get activeOsShortLabel(): string {
    if (!this.isAndroidOs) {
      return 'ChromeOS Beta';
    }
    const branch = this.selectedAndroidBranch || 'Latest Quarter';
    return `Android (${branch} • ${this.selectedAndroidImageTypeLabel})`;
  }

  protected onWaitMinutesChanged(): void {
    this.userEditedWaitMinutes = true;
  }

  protected async onOsTypeChanged(os: DogfoodOSType): Promise<void> {
    if (this.anyPreparing || os === this.selectedOsType) {
      return;
    }
    const seq = ++this.osChangeSeq;
    this.selectedOsType = os;
    if (!this.userEditedWaitMinutes) {
      this.waitMinutes = os === 'android' ? 15 : 10;
    }
    this.refreshAndroidImageTypeOptions();
    this.clearIdleDutImagesForCurrentOs();
    this.cdr.markForCheck();

    if (os === 'android' && this.androidBranches.length === 0) {
      await this.loadAndroidBranches();
      if (
        this.destroyed ||
        this.osChangeSeq !== seq ||
        this.selectedOsType !== 'android'
      ) {
        return;
      }
    }
    await this.reResolveAllIdleDuts();
  }

  private clearIdleDutImagesForCurrentOs(): void {
    const defaultUrl = this.isAndroidOs
      ? this.activeAndroidBranchDashboardUrl
      : DEFAULT_GOLDENEYE_URL;
    for (const dut of this.dutsQueue) {
      if (dut.isPreparing) {
        continue;
      }
      dut.chromeosVersion = '';
      dut.androidBranch = '';
      dut.androidTarget = '';
      dut.imagePath = '';
      dut.gcsBrowserUrl = '';
      dut.goldeneyeUrl = defaultUrl;
      dut.imageResolveHint = '';
      dut.imageResolveSeq++;
      dut.isResolvingImage = false;
    }
  }

  protected async onAndroidBranchChanged(milestone: string): Promise<void> {
    if (this.anyPreparing || milestone === this.selectedAndroidBranch) {
      return;
    }
    this.selectedAndroidBranch = milestone;
    this.refreshAndroidImageTypeOptions();
    if (
      !this.isSelectedAndroidBranchSignedSupported &&
      (this.selectedAndroidImageType === 'consumer' ||
        this.selectedAndroidImageType === 'hpa')
    ) {
      this.selectedAndroidImageType = 'userdebug';
    }
    this.cdr.markForCheck();
    await this.reResolveAllIdleDuts();
  }

  protected async onAndroidImageTypeChanged(
    imageType: DogfoodAndroidImageType
  ): Promise<void> {
    if (this.anyPreparing || imageType === this.selectedAndroidImageType) {
      return;
    }
    this.selectedAndroidImageType = imageType;
    this.cdr.markForCheck();
    await this.reResolveAllIdleDuts();
  }

  protected async loadAndroidBranches(force = false): Promise<void> {
    if (!force && this.pendingAndroidBranchesLoad) {
      return this.pendingAndroidBranchesLoad;
    }
    this.loadingAndroidBranches = true;
    this.androidBranchesError = '';
    this.cdr.markForCheck();

    const p = this.service
      .listDogfoodAndroidBranches()
      .then(res => {
        if (this.destroyed) {
          return;
        }
        this.androidBranches = res.branches || [];
        const hasCurrent = this.androidBranches.some(
          b => b.milestone === this.selectedAndroidBranch
        );
        if (!hasCurrent && this.androidBranches.length > 0) {
          const latestQuarter =
            this.androidBranches.find(
              b => b.milestone.toLowerCase() !== 'trunk'
            ) || this.androidBranches[0];
          this.selectedAndroidBranch = latestQuarter.milestone;
        }
        this.refreshAndroidImageTypeOptions();
        if (
          !this.isSelectedAndroidBranchSignedSupported &&
          (this.selectedAndroidImageType === 'consumer' ||
            this.selectedAndroidImageType === 'hpa')
        ) {
          this.selectedAndroidImageType = 'userdebug';
        }
      })
      .catch(e => {
        if (this.destroyed) {
          return;
        }
        this.androidBranchesError = `Failed to load Android branches: ${this.formatError(
          e
        )}`;
      })
      .finally(() => {
        this.loadingAndroidBranches = false;
        this.pendingAndroidBranchesLoad = undefined;
        if (!this.destroyed) {
          this.cdr.markForCheck();
        }
      });

    this.pendingAndroidBranchesLoad = p;
    return p;
  }

  private async reResolveAllIdleDuts(): Promise<void> {
    const defaultUrl = this.isAndroidOs
      ? this.activeAndroidBranchDashboardUrl
      : DEFAULT_GOLDENEYE_URL;
    const grouped = new Map<string, DogfoodTargetDut[]>();

    for (const dut of this.dutsQueue) {
      if (dut.isPreparing) {
        continue;
      }
      dut.chromeosVersion = '';
      dut.androidBranch = '';
      dut.androidTarget = '';
      dut.imagePath = '';
      dut.gcsBrowserUrl = '';
      dut.goldeneyeUrl = defaultUrl;
      dut.imageResolveHint = '';
      dut.imageResolveSeq++;
      dut.isResolvingImage = false;

      const hasLookupKey = this.isAndroidOs
        ? Boolean(dut.model.trim() || dut.board.trim())
        : Boolean(dut.board.trim());
      if (hasLookupKey) {
        const key = `${dut.board.trim()}::${dut.model.trim()}`;
        const list = grouped.get(key) || [];
        list.push(dut);
        grouped.set(key, list);
      }
    }
    this.cdr.markForCheck();

    await Promise.all(
      Array.from(grouped.values()).map(duts =>
        this.resolveRecoveryImageForGroup(duts, false, true)
      )
    );
  }

  // ---- Aggregate Getters ----

  protected get anyPreparing(): boolean {
    return this.dutsQueue.some(d => d.isPreparing);
  }

  protected get runningCount(): number {
    return this.dutsQueue.filter(d => d.isPreparing).length;
  }

  protected get passedCount(): number {
    return this.dutsQueue.filter(d => d.overallStatus === 'pass').length;
  }

  protected get failedCount(): number {
    return this.dutsQueue.filter(d => d.overallStatus === 'fail').length;
  }

  protected get actionNeededDuts(): {dut: DogfoodTargetDut; tabIndex: number}[] {
    const out: {dut: DogfoodTargetDut; tabIndex: number}[] = [];
    this.dutsQueue.forEach((dut, idx) => {
      if (this.dutNeedsAction(dut)) {
        out.push({dut, tabIndex: idx + 1});
      }
    });
    return out;
  }

  protected isDutSelectable(dut: DogfoodTargetDut): boolean {
    return Boolean(dut && (dut.hasGscSibling || dut.hostname.trim() !== ''));
  }

  protected get selectableDuts(): DogfoodTargetDut[] {
    return this.dutsQueue.filter(d => this.isDutSelectable(d));
  }

  protected get selectedDuts(): DogfoodTargetDut[] {
    return this.dutsQueue.filter(d => d.selected && this.isDutSelectable(d));
  }

  protected get selectedStartableDuts(): DogfoodTargetDut[] {
    return this.dutsQueue.filter(d => d.selected && this.canStartPrepareDut(d));
  }

  protected get allSelected(): boolean {
    const selectable = this.selectableDuts;
    return selectable.length > 0 && selectable.every(d => d.selected);
  }

  protected get someSelected(): boolean {
    const selectable = this.selectableDuts;
    const count = selectable.filter(d => d.selected).length;
    return count > 0 && count < selectable.length;
  }

  protected get bulkModelOptions(): SelectableItem[] {
    return this.getModelOptionsForBoard(this.bulkBoard);
  }

  protected get activeImageCacheEntries(): DogfoodImageCacheState[] {
    const uniquePaths = new Set<string>();
    for (const d of this.dutsQueue) {
      const p = (d.imagePath || '').trim();
      if (p) {
        uniquePaths.add(p);
      }
    }
    const entries: DogfoodImageCacheState[] = [];
    uniquePaths.forEach(p => {
      const existing = this.imageCacheByPath[p];
      if (existing) {
        entries.push(existing);
      } else {
        entries.push({
          imagePath: p,
          label: this.buildCacheLabelForImage(p),
          status: 'idle',
          bytesDownloaded: 0,
          totalBytes: 0,
          error: '',
        });
      }
    });
    return entries;
  }

  protected get headerSummary(): string {
    if (this.dutsQueue.length === 0) {
      return this.isSelectedEnrolledMode
        ? `Preparing selected enrolled DUT(s) for ${this.activeOsShortLabel} dogfooding`
        : 'Detecting unenrolled DUTs via SSH/ADB';
    }
    const parts = [this.activeOsShortLabel, `${this.dutsQueue.length} DUT(s)`];
    if (this.runningCount > 0) {
      parts.push(`${this.runningCount} running`);
    }
    if (this.actionNeededDuts.length > 0) {
      parts.push(`${this.actionNeededDuts.length} action required`);
    }
    if (this.passedCount > 0) {
      parts.push(`${this.passedCount} passed`);
    }
    if (this.failedCount > 0) {
      parts.push(`${this.failedCount} failed`);
    }
    return parts.join(' • ');
  }

  // ---- Per-DUT Helpers ----

  protected trackByDutId(_index: number, dut: DogfoodTargetDut): string {
    return dut.id;
  }

  protected dutDisplayName(dut: DogfoodTargetDut): string {
    if (dut.hostname) {
      return dut.hostname;
    }
    const s = (dut.servoSerial || '').trim();
    return s || dut.id;
  }

  // ---- Autocomplete Draft / Filter Helpers ----

  protected trackBySelectableOption(
    _index: number,
    opt: SelectableItem
  ): string {
    return typeof opt.value === 'string' && opt.value ? opt.value : opt.text;
  }

  protected getAutocompleteDisplayValue(
    key: string,
    committedValue: string
  ): string {
    return this.autocompleteDrafts.has(key)
      ? this.autocompleteDrafts.get(key) || ''
      : committedValue || '';
  }

  protected getFilteredAutocompleteOptions(
    key: string,
    options: SelectableItem[]
  ): SelectableItem[] {
    if (!this.autocompleteDrafts.has(key)) {
      return options;
    }
    const q = (this.autocompleteDrafts.get(key) || '').trim().toLowerCase();
    if (!q) {
      return options;
    }
    return options.filter(opt => opt.text.toLowerCase().includes(q));
  }

  protected onAutocompleteInput(key: string, event: Event): void {
    const val = (event.target as HTMLInputElement).value;
    this.autocompleteDrafts.set(key, val);
    this.cdr.markForCheck();
  }

  protected onAutocompleteEnter(
    inputEl: HTMLInputElement,
    trigger: MatAutocompleteTrigger
  ): void {
    if (trigger.activeOption) {
      return;
    }
    trigger.closePanel();
    inputEl.blur();
  }

  protected onBulkBoardOptionSelected(
    value: string,
    inputEl: HTMLInputElement
  ): void {
    this.autocompleteDrafts.delete('bulk:board');
    this.autocompleteDrafts.delete('bulk:model');
    inputEl.value = value;
    this.onBulkBoardChanged(value);
  }

  protected onBulkBoardBlur(
    inputEl: HTMLInputElement,
    isPanelOpen: boolean
  ): void {
    if (isPanelOpen) {
      return;
    }
    this.commitBulkBoardDraft(inputEl);
  }

  protected onBulkBoardPanelClosed(inputEl: HTMLInputElement): void {
    if (document.activeElement === inputEl) {
      return;
    }
    this.commitBulkBoardDraft(inputEl);
  }

  private commitBulkBoardDraft(inputEl: HTMLInputElement): void {
    if (!this.autocompleteDrafts.has('bulk:board')) {
      return;
    }
    const raw = this.autocompleteDrafts.get('bulk:board') || '';
    this.autocompleteDrafts.delete('bulk:board');
    const resolved = this.resolveAutocompleteCommitValue(
      raw,
      this.boardOptions
    );
    if (resolved !== null) {
      this.autocompleteDrafts.delete('bulk:model');
      this.onBulkBoardChanged(resolved);
    }
    inputEl.value = this.bulkBoard;
    this.cdr.markForCheck();
  }

  protected onBulkModelOptionSelected(
    value: string,
    inputEl: HTMLInputElement
  ): void {
    this.autocompleteDrafts.delete('bulk:model');
    inputEl.value = value;
    this.onBulkModelChanged(value);
  }

  protected onBulkModelBlur(
    inputEl: HTMLInputElement,
    isPanelOpen: boolean
  ): void {
    if (isPanelOpen) {
      return;
    }
    this.commitBulkModelDraft(inputEl);
  }

  protected onBulkModelPanelClosed(inputEl: HTMLInputElement): void {
    if (document.activeElement === inputEl) {
      return;
    }
    this.commitBulkModelDraft(inputEl);
  }

  private commitBulkModelDraft(inputEl: HTMLInputElement): void {
    if (!this.autocompleteDrafts.has('bulk:model')) {
      return;
    }
    const raw = this.autocompleteDrafts.get('bulk:model') || '';
    this.autocompleteDrafts.delete('bulk:model');
    const resolved = this.resolveAutocompleteCommitValue(
      raw,
      this.bulkModelOptions
    );
    if (resolved !== null) {
      this.onBulkModelChanged(resolved);
    }
    inputEl.value = this.bulkModel;
    this.cdr.markForCheck();
  }

  protected onDutBoardOptionSelected(
    dut: DogfoodTargetDut,
    value: string,
    inputEl: HTMLInputElement
  ): void {
    this.autocompleteDrafts.delete(`board:${dut.id}`);
    this.autocompleteDrafts.delete(`model:${dut.id}`);
    inputEl.value = value;
    this.onDutBoardChanged(dut, value);
  }

  protected onDutBoardBlur(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement,
    isPanelOpen: boolean
  ): void {
    if (isPanelOpen) {
      return;
    }
    this.commitDutBoardDraft(dut, inputEl);
  }

  protected onDutBoardPanelClosed(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement
  ): void {
    if (document.activeElement === inputEl) {
      return;
    }
    this.commitDutBoardDraft(dut, inputEl);
  }

  private commitDutBoardDraft(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement
  ): void {
    const key = `board:${dut.id}`;
    if (!this.autocompleteDrafts.has(key)) {
      return;
    }
    const raw = this.autocompleteDrafts.get(key) || '';
    this.autocompleteDrafts.delete(key);
    const resolved = this.resolveAutocompleteCommitValue(
      raw,
      this.boardOptions
    );
    if (resolved !== null) {
      this.autocompleteDrafts.delete(`model:${dut.id}`);
      this.onDutBoardChanged(dut, resolved);
    }
    inputEl.value = dut.board;
    this.cdr.markForCheck();
  }

  protected onDutModelOptionSelected(
    dut: DogfoodTargetDut,
    value: string,
    inputEl: HTMLInputElement
  ): void {
    this.autocompleteDrafts.delete(`model:${dut.id}`);
    inputEl.value = value;
    this.onDutModelChanged(dut, value);
  }

  protected onDutModelBlur(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement,
    isPanelOpen: boolean
  ): void {
    if (isPanelOpen) {
      return;
    }
    this.commitDutModelDraft(dut, inputEl);
  }

  protected onDutModelPanelClosed(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement
  ): void {
    if (document.activeElement === inputEl) {
      return;
    }
    this.commitDutModelDraft(dut, inputEl);
  }

  private commitDutModelDraft(
    dut: DogfoodTargetDut,
    inputEl: HTMLInputElement
  ): void {
    const key = `model:${dut.id}`;
    if (!this.autocompleteDrafts.has(key)) {
      return;
    }
    const raw = this.autocompleteDrafts.get(key) || '';
    this.autocompleteDrafts.delete(key);
    const resolved = this.resolveAutocompleteCommitValue(
      raw,
      this.getModelOptionsForBoard(dut.board)
    );
    if (resolved !== null) {
      this.onDutModelChanged(dut, resolved);
    }
    inputEl.value = dut.model;
    this.cdr.markForCheck();
  }

  private resolveAutocompleteCommitValue(
    rawValue: string,
    options: SelectableItem[]
  ): string | null {
    const trimmed = (rawValue || '').trim();
    if (!trimmed) {
      return '';
    }
    if (options.length === 0) {
      return trimmed;
    }
    const lower = trimmed.toLowerCase();
    const match = options.find(
      opt =>
        opt.text.toLowerCase() === lower ||
        (typeof opt.value === 'string' && opt.value.toLowerCase() === lower)
    );
    return match ? match.text : null;
  }

  protected dutNeedsAction(dut: DogfoodTargetDut): boolean {
    return (
      dut.isPreparing &&
      (dut.awaitingUserConfirmation || dut.powerButtonPromptActive)
    );
  }

  protected canStartPrepareDut(dut: DogfoodTargetDut): boolean {
    if (
      !dut ||
      dut.isPreparing ||
      dut.isResolvingImage ||
      this.isDetectingDuts ||
      this.loadingAndroidBranches
    ) {
      return false;
    }
    if (!dut.servoSerial.trim() && !dut.hostname.trim()) {
      return false;
    }
    if (!dut.hasGscSibling && !dut.hostname.trim()) {
      return false;
    }
    return (
      dut.board.trim() !== '' &&
      dut.model.trim() !== '' &&
      dut.imagePath.trim() !== ''
    );
  }

  protected getModelOptionsForBoard(board: string): SelectableItem[] {
    const key = (board || '').trim();
    return key ? this.modelsByBoard[key] || EMPTY_SELECTABLE_ITEMS : EMPTY_SELECTABLE_ITEMS;
  }

  protected isLoadingModelsForBoard(board: string): boolean {
    const key = (board || '').trim();
    return key ? !!this.loadingModelsByBoard[key] : false;
  }

  protected getDiscoverySourceLabel(dut: DogfoodTargetDut): string {
    const src = (dut.discoverySource || '').toLowerCase();
    switch (src) {
      case 'enrolled':
        return 'Enrolled DUT';
      case 'ssh':
        return 'SSH';
      case 'adb':
        return 'ADB';
      case 'manual_required':
        return 'Manual Input';
      default:
        return src || 'Unknown';
    }
  }

  protected getGoldenEyeUrl(dut: DogfoodTargetDut): string {
    if (dut.goldeneyeUrl) {
      return dut.goldeneyeUrl;
    }
    return this.isAndroidOs
      ? this.activeAndroidBranchDashboardUrl
      : DEFAULT_GOLDENEYE_URL;
  }

  protected getCacheStateForDut(
    dut: DogfoodTargetDut
  ): DogfoodImageCacheState | undefined {
    const p = (dut.imagePath || '').trim();
    return p ? this.imageCacheByPath[p] : undefined;
  }

  protected getCachePercent(entry: DogfoodImageCacheState): number {
    if (entry.status === 'cached') {
      return 100;
    }
    if (entry.totalBytes > 0) {
      return Math.min(
        100,
        Math.round((entry.bytesDownloaded * 100) / entry.totalBytes)
      );
    }
    return 0;
  }

  protected formatCacheSummary(entry?: DogfoodImageCacheState): string {
    if (!entry || entry.status === 'idle') {
      return 'Not cached';
    }
    if (entry.status === 'cached') {
      return entry.bytesDownloaded > 0
        ? `Cached (${this.formatBytes(entry.bytesDownloaded)})`
        : 'Cached ✓';
    }
    if (entry.status === 'failed') {
      return 'Cache retry on flash';
    }
    if (entry.totalBytes > 0) {
      const pct = this.getCachePercent(entry);
      return `Caching ${pct}% (${this.formatBytes(
        entry.bytesDownloaded
      )} / ${this.formatBytes(entry.totalBytes)})`;
    }
    if (entry.bytesDownloaded > 0) {
      return `Caching (${this.formatBytes(entry.bytesDownloaded)})`;
    }
    return 'Caching...';
  }

  protected getDutStatusLabel(dut: DogfoodTargetDut): string {
    if (this.dutNeedsAction(dut)) {
      return 'Action Required';
    }
    if (dut.isPreparing) {
      if (dut.ccdLockStatus === 'running') {
        return 'Locking CCD';
      }
      if (dut.rebootPingStatus === 'running') {
        return 'Verifying Ping';
      }
      if (dut.recoveryStatus === 'running') {
        return 'OS Recovery';
      }
      if (dut.usbFlashStatus === 'running') {
        return 'Flashing USB';
      }
      return 'FW Keys & WP';
    }
    switch (dut.overallStatus) {
      case 'pass':
        return dut.recoveryStatus === 'skipped'
          ? 'Manual Rec Ready'
          : 'Completed';
      case 'fail':
        return 'Failed';
      default:
        if (this.canStartPrepareDut(dut)) {
          return 'Ready';
        }
        if (!dut.hasGscSibling && !dut.hostname.trim()) {
          return 'No GSC';
        }
        if (this.isDetectingDuts) {
          return 'Scanning...';
        }
        if (dut.isResolvingImage || this.loadingAndroidBranches) {
          return 'Resolving...';
        }
        if (!dut.board.trim() || !dut.model.trim()) {
          return 'Needs Board/Model';
        }
        return 'Needs Image';
    }
  }

  // ---- Selection & Tab Navigation ----

  protected toggleSelectAll(checked: boolean): void {
    for (const dut of this.dutsQueue) {
      dut.selected = this.isDutSelectable(dut) ? checked : false;
    }
    this.cdr.markForCheck();
  }

  protected openDutTab(tabIndex: number): void {
    if (tabIndex >= 0 && tabIndex <= this.dutsQueue.length) {
      this.selectedTabIndex = tabIndex;
      this.cdr.markForCheck();
    }
  }

  // ---- Discovery & Board/Model Loading ----

  protected async detectUnenrolledDuts(): Promise<void> {
    if (this.anyPreparing) {
      return;
    }
    this.isDetectingDuts = true;
    this.detectError = '';
    this.cdr.markForCheck();

    try {
      const detected = await this.service.detectDogfoodDuts();
      if (this.destroyed || this.anyPreparing) {
        return;
      }
      this.autocompleteDrafts.clear();
      this.bulkBoard = '';
      this.bulkModel = '';
      const defaultGoldenEyeUrl = this.isAndroidOs
        ? this.activeAndroidBranchDashboardUrl
        : DEFAULT_GOLDENEYE_URL;
      this.dutsQueue = (detected || []).map((c, idx) => {
        const board = (c.board || '').trim();
        const model = (c.model || '').trim();
        return {
          id: c.servoSerial || `dut-${idx}`,
          selected: c.hasGscSibling,
          hostname: '',
          servoSerial: c.servoSerial || '',
          deviceType: c.deviceType || 'servo',
          hasGscSibling: c.hasGscSibling,
          ipAddress: c.ipAddress || '',
          macAddress: c.macAddress || '',
          board,
          model,
          discoverySource: c.discoverySource || 'manual_required',
          hint: c.hint || '',
          chromeosVersion: '',
          androidBranch: '',
          androidTarget: '',
          imagePath: '',
          goldeneyeUrl: defaultGoldenEyeUrl,
          gcsBrowserUrl: '',
          isResolvingImage: false,
          imageResolveHint: '',
          imageResolveSeq: 0,
          prepSeq: 0,
          preparedOsType: null,
          isPreparing: false,
          overallStatus: 'pending',
          lockdownStatus: 'pending',
          usbFlashStatus: 'pending',
          recoveryStatus: 'pending',
          rebootPingStatus: 'pending',
          ccdLockStatus: 'pending',
          consoleLogs: '',
          lastError: '',
          powerButtonPromptActive: false,
          awaitingUserConfirmation: false,
          confirmationPrompt: '',
          sendingConfirmation: false,
        };
      });

      if (this.selectedTabIndex > this.dutsQueue.length) {
        this.selectedTabIndex = 0;
      }
      await this.initializeDetectedDuts();
    } catch (e) {
      if (this.destroyed) {
        return;
      }
      this.detectError = `Failed to detect unenrolled DUTs: ${this.formatError(
        e
      )}`;
      this.notification.error(this.detectError);
    } finally {
      this.isDetectingDuts = false;
      if (!this.destroyed) {
        this.cdr.markForCheck();
      }
    }
  }

  private async initializeDetectedDuts(): Promise<void> {
    const uniqueBoards = new Set<string>();
    for (const dut of this.dutsQueue) {
      if (dut.board.trim()) {
        uniqueBoards.add(dut.board.trim());
      }
    }
    await Promise.all(
      Array.from(uniqueBoards).map(b => this.ensureModelsLoaded(b))
    );
    if (this.destroyed) {
      return;
    }

    // Deduplicate initial Beta image lookups by (board, model).
    const grouped = new Map<string, DogfoodTargetDut[]>();
    for (const dut of this.dutsQueue) {
      if (dut.board.trim() && !dut.imagePath.trim()) {
        const key = `${dut.board.trim()}::${dut.model.trim()}`;
        const list = grouped.get(key) || [];
        list.push(dut);
        grouped.set(key, list);
      } else if (dut.imagePath.trim()) {
        this.triggerBackgroundPrefetch(dut.imagePath.trim(), dut);
      }
    }

    await Promise.all(
      Array.from(grouped.values()).map(duts =>
        this.resolveRecoveryImageForGroup(duts, false, true)
      )
    );
  }

  protected async loadBoards(): Promise<void> {
    this.loadingBoards = true;
    this.cdr.markForCheck();
    try {
      const boards = await this.service.listBoards();
      if (this.destroyed) {
        return;
      }
      this.boardOptions = (boards || []).map(b => ({
        text: b,
        value: b,
        label: '',
      }));
    } catch (e) {
      if (this.destroyed) {
        return;
      }
      this.notification.error(`Failed to load boards: ${this.formatError(e)}`);
    } finally {
      this.loadingBoards = false;
      if (!this.destroyed) {
        this.cdr.markForCheck();
      }
    }
  }

  protected async ensureModelsLoaded(
    boardName: string
  ): Promise<SelectableItem[]> {
    const key = (boardName || '').trim();
    if (!key) {
      return [];
    }
    if (this.modelsByBoard[key]) {
      return this.modelsByBoard[key];
    }
    const existingPromise = this.pendingModelLoads.get(key);
    if (existingPromise) {
      return existingPromise;
    }

    this.loadingModelsByBoard[key] = true;
    this.cdr.markForCheck();
    const promise = this.service
      .listModels(key)
      .then(models => {
        if (this.destroyed) {
          return [] as SelectableItem[];
        }
        const opts: SelectableItem[] = (models || []).map(m => ({
          text: m,
          value: m,
          label: '',
        }));
        this.modelsByBoard[key] = opts;
        return opts;
      })
      .catch(e => {
        if (!this.destroyed) {
          this.notification.error(
            `Failed to load models for ${key}: ${this.formatError(e)}`
          );
        }
        return [] as SelectableItem[];
      })
      .finally(() => {
        this.loadingModelsByBoard[key] = false;
        this.pendingModelLoads.delete(key);
        if (!this.destroyed) {
          this.cdr.markForCheck();
        }
      });

    this.pendingModelLoads.set(key, promise);
    return promise;
  }

  // ---- Bulk Board / Model Selection ----

  protected async onBulkBoardChanged(newBoard: string): Promise<void> {
    const trimmed = (newBoard || '').trim();
    if (trimmed === this.bulkBoard) {
      return;
    }
    this.bulkBoard = trimmed;
    this.bulkModel = '';
    if (!trimmed) {
      this.cdr.markForCheck();
      return;
    }
    const models = await this.ensureModelsLoaded(trimmed);
    if (this.destroyed || this.bulkBoard !== trimmed) {
      return;
    }
    if (models.length === 1) {
      this.bulkModel = models[0].text;
    }
    this.cdr.markForCheck();
  }

  protected onBulkModelChanged(newModel: string): void {
    this.bulkModel = (newModel || '').trim();
    this.cdr.markForCheck();
  }

  protected async onApplyBulkBoardModel(targetAll: boolean): Promise<void> {
    const board = this.bulkBoard.trim();
    const model = this.bulkModel.trim();
    if (!board) {
      return;
    }
    const targets = (targetAll ? this.dutsQueue : this.selectedDuts).filter(
      d => !d.isPreparing
    );
    if (targets.length === 0) {
      this.notification.info('No idle DUTs matched to apply board/model.');
      return;
    }
    const bulkSeq = ++this.bulkApplySeq;
    const targetSeqs = new Map<DogfoodTargetDut, number>();
    for (const d of targets) {
      targetSeqs.set(d, d.imageResolveSeq);
    }
    await this.ensureModelsLoaded(board);
    if (
      this.destroyed ||
      this.bulkApplySeq !== bulkSeq ||
      this.bulkBoard.trim() !== board
    ) {
      return;
    }
    const idleTargets = targets.filter(
      d =>
        !d.isPreparing &&
        this.dutsQueue.includes(d) &&
        d.imageResolveSeq === targetSeqs.get(d)
    );
    if (idleTargets.length === 0) {
      return;
    }
    const resolvedModel =
      model ||
      (this.getModelOptionsForBoard(board).length === 1
        ? this.getModelOptionsForBoard(board)[0].text
        : '');

    for (const dut of idleTargets) {
      this.autocompleteDrafts.delete(`board:${dut.id}`);
      this.autocompleteDrafts.delete(`model:${dut.id}`);
      dut.board = board;
      dut.model = resolvedModel;
      dut.chromeosVersion = '';
      dut.androidBranch = '';
      dut.androidTarget = '';
      dut.imagePath = '';
      dut.gcsBrowserUrl = '';
      dut.goldeneyeUrl = this.isAndroidOs
        ? this.activeAndroidBranchDashboardUrl
        : DEFAULT_GOLDENEYE_URL;
      dut.imageResolveHint = '';
    }
    this.cdr.markForCheck();
    await this.resolveRecoveryImageForGroup(idleTargets, false, true);
  }

  // ---- Per-DUT Board / Model / Image Editing ----

  protected async onDutBoardChanged(
    dut: DogfoodTargetDut,
    newBoard: string
  ): Promise<void> {
    if (dut.isPreparing) {
      return;
    }
    const trimmed = (newBoard || '').trim();
    if (trimmed === dut.board) {
      return;
    }
    dut.board = trimmed;
    dut.model = '';
    dut.chromeosVersion = '';
    dut.androidBranch = '';
    dut.androidTarget = '';
    dut.imagePath = '';
    dut.gcsBrowserUrl = '';
    dut.goldeneyeUrl = this.isAndroidOs
      ? this.activeAndroidBranchDashboardUrl
      : DEFAULT_GOLDENEYE_URL;
    dut.imageResolveHint = '';
    const editSeq = ++dut.imageResolveSeq;
    dut.isResolvingImage = false;

    if (!trimmed) {
      this.cdr.markForCheck();
      return;
    }
    const models = await this.ensureModelsLoaded(trimmed);
    if (
      this.destroyed ||
      dut.isPreparing ||
      dut.board !== trimmed ||
      dut.imageResolveSeq !== editSeq ||
      !this.dutsQueue.includes(dut)
    ) {
      return;
    }
    if (models.length === 1) {
      dut.model = models[0].text;
    }
    await this.resolveRecoveryImageForGroup([dut], false, true);
  }

  protected onDutModelChanged(dut: DogfoodTargetDut, newModel: string): void {
    if (dut.isPreparing) {
      return;
    }
    const trimmed = (newModel || '').trim();
    if (trimmed === dut.model) {
      return;
    }
    dut.model = trimmed;
    dut.chromeosVersion = '';
    dut.androidBranch = '';
    dut.androidTarget = '';
    dut.imagePath = '';
    dut.gcsBrowserUrl = '';
    dut.goldeneyeUrl = this.isAndroidOs
      ? this.activeAndroidBranchDashboardUrl
      : DEFAULT_GOLDENEYE_URL;
    dut.imageResolveHint = '';
    dut.imageResolveSeq++;
    dut.isResolvingImage = false;
    const canLookup = this.isAndroidOs
      ? Boolean(dut.model.trim() || dut.board.trim())
      : Boolean(dut.board.trim());
    if (canLookup) {
      this.resolveRecoveryImageForGroup([dut], false, true);
    }
    this.cdr.markForCheck();
  }

  protected onDutImagePathChanged(
    dut: DogfoodTargetDut,
    newPath: string
  ): void {
    if (dut.isPreparing) {
      return;
    }
    dut.imagePath = newPath ?? '';
    dut.imageResolveSeq++;
    dut.isResolvingImage = false;
    dut.chromeosVersion = '';
    dut.androidBranch = '';
    dut.androidTarget = '';
    dut.gcsBrowserUrl = '';
    dut.imageResolveHint = '';
    if (this.hasActiveCachingEntries()) {
      this.ensureCachePolling();
    }
    this.cdr.markForCheck();
  }

  protected onLookupVersionClicked(dut: DogfoodTargetDut): void {
    const canLookup = this.isAndroidOs
      ? Boolean(dut.model.trim() || dut.board.trim())
      : Boolean(dut.board.trim());
    if (dut && canLookup && !dut.isPreparing) {
      this.resolveRecoveryImageForGroup(
        [dut],
        !!dut.chromeosVersion.trim(),
        true
      );
    }
  }

  protected async resolveRecoveryImageForGroup(
    duts: DogfoodTargetDut[],
    useExplicitVersion: boolean,
    startBackgroundCache: boolean
  ): Promise<void> {
    if (duts.length === 0) {
      return;
    }
    const lead = duts[0];
    const board = lead.board.trim();
    const model = lead.model.trim();
    const osType = this.selectedOsType;
    const isAndroid = osType === 'android';
    const androidBranch = isAndroid ? this.selectedAndroidBranch : '';
    const androidImageType = isAndroid ? this.selectedAndroidImageType : '';

    if (isAndroid ? !model && !board : !board) {
      return;
    }

    const seqMap = new Map<DogfoodTargetDut, number>();
    for (const d of duts) {
      d.imageResolveSeq++;
      seqMap.set(d, d.imageResolveSeq);
      d.isResolvingImage = true;
      d.imagePath = '';
      d.gcsBrowserUrl = '';
      d.androidBranch = '';
      d.androidTarget = '';
      d.imageResolveHint = '';
    }
    this.cdr.markForCheck();

    try {
      const req: {
        board: string;
        model?: string;
        channel?: string;
        chromeosVersion?: string;
        osType?: string;
        androidBranch?: string;
        androidImageType?: string;
      } = {
        board,
        model,
        channel: 'beta',
        chromeosVersion: useExplicitVersion ? lead.chromeosVersion.trim() : '',
      };
      if (isAndroid) {
        req.osType = 'android';
        req.androidBranch = androidBranch;
        req.androidImageType = androidImageType;
      }

      const res = await this.service.getDogfoodRecoveryImage(req);
      if (this.destroyed) {
        return;
      }

      let resolvedImagePath = '';
      let sampleDut: DogfoodTargetDut | undefined;
      for (const d of duts) {
        if (
          d.imageResolveSeq !== seqMap.get(d) ||
          !this.dutsQueue.includes(d)
        ) {
          continue;
        }
        if (res.chromeosVersion) {
          d.chromeosVersion = res.chromeosVersion;
        }
        if (res.androidBranch) {
          d.androidBranch = res.androidBranch;
        }
        if (res.androidTarget) {
          d.androidTarget = res.androidTarget;
        }
        if (res.imageGcsPath) {
          d.imagePath = res.imageGcsPath;
          resolvedImagePath = res.imageGcsPath;
          if (!sampleDut) {
            sampleDut = d;
          }
          if (isAndroid) {
            const targetDesc = res.androidTarget || model || board;
            const branchDesc = res.androidBranch || androidBranch || 'latest';
            const srcNote =
              res.source === 'goldeneye_gcs'
                ? 'recovery catalog'
                : 'Android Build API';
            d.imageResolveHint = `Resolved Android Desktop ${targetDesc} build ${res.chromeosVersion} on ${branchDesc} (${srcNote}).`;
          } else {
            d.imageResolveHint = `Resolved live Beta recovery image (${res.chromeosVersion}).`;
          }
        } else if (res.chromeosVersion) {
          d.imageResolveHint = isAndroid
            ? `Build ${res.chromeosVersion} was found, but the recovery archive could not be located. Check Android Build below and paste the image URL manually.`
            : `Found Beta version ${res.chromeosVersion}, but could not auto-locate the .bin filename in GCS. Check the Pantheon GCS link below and paste the image path.`;
        }
        if (res.goldeneyeUrl) {
          d.goldeneyeUrl = res.goldeneyeUrl;
        }
        if (res.gcsBrowserUrl) {
          d.gcsBrowserUrl = res.gcsBrowserUrl;
        }
      }

      if (startBackgroundCache && resolvedImagePath && sampleDut) {
        this.triggerBackgroundPrefetch(resolvedImagePath, sampleDut, isAndroid);
      }
    } catch (e) {
      if (this.destroyed) {
        return;
      }
      for (const d of duts) {
        if (
          d.imageResolveSeq !== seqMap.get(d) ||
          !this.dutsQueue.includes(d)
        ) {
          continue;
        }
        d.imageResolveHint = isAndroid
          ? `Auto-lookup note: ${this.formatError(
              e
            )}. You can open Android Build below and paste a recovery .zip or Build Explorer URL manually.`
          : `Auto-lookup note: ${this.formatError(
              e
            )}. You can open GoldenEye / Pantheon below and paste a gs:// or HTTP recovery .bin path manually.`;
      }
    } finally {
      for (const d of duts) {
        if (d.imageResolveSeq === seqMap.get(d)) {
          d.isResolvingImage = false;
        }
      }
      if (!this.destroyed) {
        this.cdr.markForCheck();
      }
    }
  }

  // ---- Background Image Caching ----

  private nextCacheRequestSeq(imagePath: string): number {
    const next = (this.cacheRequestSeqByPath.get(imagePath) ?? 0) + 1;
    this.cacheRequestSeqByPath.set(imagePath, next);
    return next;
  }

  private getActiveImagePaths(): Set<string> {
    const active = new Set<string>();
    for (const d of this.dutsQueue) {
      const p = (d.imagePath || '').trim();
      if (p) {
        active.add(p);
      }
    }
    return active;
  }

  private hasActiveCachingEntries(): boolean {
    for (const p of this.getActiveImagePaths()) {
      if (
        (this.cacheStartInFlightCount.get(p) ?? 0) === 0 &&
        this.imageCacheByPath[p]?.status === 'caching'
      ) {
        return true;
      }
    }
    return false;
  }

  protected async triggerBackgroundPrefetch(
    imagePath: string,
    sampleDut?: DogfoodTargetDut,
    isAndroid = this.isAndroidOs
  ): Promise<void> {
    const clean = (imagePath || '').trim();
    if (!clean || this.destroyed) {
      return;
    }
    const label = sampleDut
      ? this.buildCacheLabel(
          isAndroid
            ? sampleDut.androidTarget || sampleDut.model || sampleDut.board
            : sampleDut.board,
          sampleDut.chromeosVersion,
          clean
        )
      : this.buildCacheLabelForImage(clean, isAndroid);

    const existing = this.imageCacheByPath[clean];
    if (!existing) {
      this.imageCacheByPath[clean] = {
        imagePath: clean,
        label,
        status: 'caching',
        bytesDownloaded: 0,
        totalBytes: 0,
        error: '',
      };
    } else if (label) {
      existing.label = label;
    }
    this.cdr.markForCheck();

    const reqSeq = this.nextCacheRequestSeq(clean);
    this.cacheStartInFlightCount.set(
      clean,
      (this.cacheStartInFlightCount.get(clean) ?? 0) + 1
    );
    try {
      const res = await this.service.prefetchDogfoodImage({
        image: clean,
        startIfMissing: true,
      });
      if (this.destroyed) {
        return;
      }
      this.applyCacheResponse(clean, label, res, reqSeq, true);
    } catch (e) {
      if (this.destroyed) {
        return;
      }
      const lastApplied = this.cacheAppliedSeqByPath.get(clean) ?? 0;
      const cur = this.imageCacheByPath[clean];
      if (reqSeq >= lastApplied && cur?.status !== 'cached') {
        this.cacheAppliedSeqByPath.set(clean, reqSeq);
        this.imageCacheByPath[clean] = {
          imagePath: clean,
          label,
          status: 'failed',
          bytesDownloaded: 0,
          totalBytes: 0,
          error: this.formatError(e),
        };
        this.cdr.markForCheck();
      }
    } finally {
      const remaining = (this.cacheStartInFlightCount.get(clean) ?? 1) - 1;
      if (remaining <= 0) {
        this.cacheStartInFlightCount.delete(clean);
      } else {
        this.cacheStartInFlightCount.set(clean, remaining);
      }
      if (!this.destroyed && this.hasActiveCachingEntries()) {
        this.ensureCachePolling();
      }
    }
  }

  private ensureCachePolling(): void {
    if (this.cachePollTimer || this.cachePollInFlight || this.destroyed) {
      return;
    }
    if (!this.hasActiveCachingEntries()) {
      return;
    }
    this.cachePollTimer = setTimeout(() => {
      this.cachePollTimer = undefined;
      void this.pollCachingEntries();
    }, 3000);
  }

  private stopCachePolling(): void {
    if (this.cachePollTimer) {
      clearTimeout(this.cachePollTimer);
      this.cachePollTimer = undefined;
    }
  }

  private async pollCachingEntries(): Promise<void> {
    if (this.destroyed || this.cachePollInFlight) {
      this.stopCachePolling();
      return;
    }
    const activePaths = this.getActiveImagePaths();
    const caching = Array.from(activePaths)
      .filter(p => (this.cacheStartInFlightCount.get(p) ?? 0) === 0)
      .map(p => this.imageCacheByPath[p])
      .filter((e): e is DogfoodImageCacheState =>
        Boolean(e && e.status === 'caching')
      );
    if (caching.length === 0) {
      this.stopCachePolling();
      return;
    }
    this.cachePollInFlight = true;
    try {
      await Promise.all(
        caching.map(async entry => {
          const reqSeq = this.nextCacheRequestSeq(entry.imagePath);
          try {
            const res = await this.service.prefetchDogfoodImage({
              image: entry.imagePath,
              startIfMissing: false,
            });
            if (!this.destroyed) {
              this.applyCacheResponse(
                entry.imagePath,
                entry.label,
                res,
                reqSeq,
                false
              );
            }
          } catch {
            // Keep polling until completion or dialog close.
          }
        })
      );
    } finally {
      this.cachePollInFlight = false;
      if (!this.destroyed) {
        if (this.hasActiveCachingEntries()) {
          this.ensureCachePolling();
        } else {
          this.stopCachePolling();
        }
        this.cdr.markForCheck();
      }
    }
  }

  private applyCacheResponse(
    imagePath: string,
    label: string,
    res: {
      status: string;
      bytesDownloaded: number;
      totalBytes: number;
      error: string;
    },
    reqSeq: number,
    isStartRequest: boolean
  ): void {
    const lastApplied = this.cacheAppliedSeqByPath.get(imagePath) ?? 0;
    if (reqSeq < lastApplied) {
      return;
    }
    const status = this.normalizeCacheStatus(res.status);
    const prev = this.imageCacheByPath[imagePath];
    // Prevent a premature non-start poll from regressing an active/completed entry to 'idle'.
    if (
      !isStartRequest &&
      status === 'idle' &&
      (prev?.status === 'caching' || prev?.status === 'cached')
    ) {
      return;
    }
    // Prevent a delayed poll/prefetch response from regressing a completed 'cached' entry back to 'caching'.
    if (prev?.status === 'cached' && status === 'caching' && !isStartRequest) {
      return;
    }
    if (
      prev?.status === 'cached' &&
      status === 'caching' &&
      reqSeq < (this.cacheRequestSeqByPath.get(imagePath) ?? reqSeq)
    ) {
      return;
    }
    this.cacheAppliedSeqByPath.set(imagePath, reqSeq);
    const bytesDownloaded =
      prev?.status === 'caching' && status === 'caching'
        ? Math.max(prev.bytesDownloaded, res.bytesDownloaded || 0)
        : res.bytesDownloaded || 0;
    const totalBytes = res.totalBytes || prev?.totalBytes || 0;
    this.imageCacheByPath[imagePath] = {
      imagePath,
      label: label || prev?.label || '',
      status,
      bytesDownloaded,
      totalBytes,
      error: res.error || '',
    };
    if (!this.destroyed) {
      this.cdr.markForCheck();
    }
  }

  private normalizeCacheStatus(raw: string): DogfoodImageCacheStatus {
    switch ((raw || '').toLowerCase()) {
      case 'caching':
        return 'caching';
      case 'cached':
        return 'cached';
      case 'failed':
        return 'failed';
      default:
        return 'idle';
    }
  }

  private buildCacheLabel(
    board: string,
    version: string,
    imagePath: string
  ): string {
    const b = (board || '').trim();
    const v = (version || '').trim();
    if (b && v) {
      return `${b} (${v})`;
    }
    if (b) {
      return b;
    }
    return this.buildCacheLabelForImage(imagePath);
  }

  private buildCacheLabelForImage(
    imagePath: string,
    isAndroid = this.isAndroidOs
  ): string {
    const matchingDut = this.dutsQueue.find(
      d => (d.imagePath || '').trim() === imagePath
    );
    if (matchingDut) {
      const targetName = isAndroid
        ? matchingDut.androidTarget || matchingDut.model || matchingDut.board
        : matchingDut.board;
      if (targetName) {
        return matchingDut.chromeosVersion
          ? `${targetName} (${matchingDut.chromeosVersion})`
          : targetName;
      }
    }
    const parts = imagePath.split('/');
    return parts[parts.length - 1] || imagePath;
  }

  // ---- Parallel & Per-DUT Preparation Execution ----

  protected onStartSelectedDutsClicked(): void {
    const targets = this.selectedStartableDuts;
    if (targets.length === 0) {
      return;
    }
    // Kick off deduplicated background caching for all unique images first.
    const seenImages = new Set<string>();
    for (const dut of targets) {
      const p = dut.imagePath.trim();
      if (p && !seenImages.has(p)) {
        seenImages.add(p);
        this.triggerBackgroundPrefetch(p, dut, this.isAndroidOs);
      }
    }
    for (const dut of targets) {
      this.startPreparationForDut(dut, false);
    }
    if (targets.length === 1) {
      const idx = this.dutsQueue.indexOf(targets[0]);
      if (idx >= 0) {
        this.selectedTabIndex = idx + 1;
      }
    }
    this.cdr.markForCheck();
  }

  protected onStopAllRunningClicked(): void {
    for (const dut of this.dutsQueue) {
      if (dut.isPreparing) {
        this.onCancelPreparationClicked(dut);
      }
    }
  }

  protected startPreparationForDut(
    dut: DogfoodTargetDut,
    triggerPrefetch = true
  ): void {
    if (!dut || !this.canStartPrepareDut(dut)) {
      return;
    }

    const runSeq = ++dut.prepSeq;
    dut.activeStream?.cancel();
    dut.preparedOsType = this.selectedOsType;
    dut.isPreparing = true;
    dut.powerButtonPromptActive = false;
    dut.awaitingUserConfirmation = false;
    dut.confirmationPrompt = '';
    dut.sendingConfirmation = false;

    dut.overallStatus = 'running';
    dut.lockdownStatus = 'running';
    dut.usbFlashStatus = 'pending';
    dut.recoveryStatus = 'pending';
    dut.rebootPingStatus = 'pending';
    dut.ccdLockStatus = 'pending';
    dut.lastError = '';
    dut.consoleLogs = this.formatConsoleLine(
      `Starting ${this.activeOsShortLabel} Dogfood preparation for ${
        dut.hostname || dut.ipAddress || dut.servoSerial
      } (${dut.board}/${dut.model})...`
    );
    this.cdr.markForCheck();

    let streamHadError = false;
    const isStaleStream = () => this.destroyed || dut.prepSeq !== runSeq;
    const defaultWait = this.isAndroidOs ? 15 : 10;
    const waitMins =
      Number.isFinite(this.waitMinutes) && this.waitMinutes > 0
        ? Math.min(45, Math.max(1, Math.round(this.waitMinutes)))
        : defaultWait;

    if (triggerPrefetch) {
      // Ensure UI cache progress tracker is active when started from an individual DUT tab.
      this.triggerBackgroundPrefetch(
        dut.imagePath.trim(),
        dut,
        this.isAndroidOs
      );
    }

    dut.activeStream = this.service.prepareDutForDogfood({
      servoSerial: dut.servoSerial.trim(),
      hostname: dut.hostname.trim(),
      board: dut.board.trim(),
      model: dut.model.trim(),
      ipAddress: dut.ipAddress.trim(),
      macAddress: dut.macAddress.trim(),
      image: dut.imagePath.trim(),
      waitMinutes: waitMins,
      osType: this.selectedOsType,
      androidImageType: this.isAndroidOs ? this.selectedAndroidImageType : '',
      onData: ev => {
        if (isStaleStream()) {
          return;
        }
        if (ev.stage) {
          this.updateStageBadge(dut, ev.stage, ev.stageStatus);
        }
        if (ev.ipAddress) {
          dut.ipAddress = ev.ipAddress;
        }
        if (ev.awaitingUserConfirmation) {
          dut.awaitingUserConfirmation = true;
          dut.confirmationPrompt = ev.message || '';
          dut.sendingConfirmation = false;
        } else if (dut.awaitingUserConfirmation && ev.message) {
          dut.awaitingUserConfirmation = false;
          dut.confirmationPrompt = '';
          dut.sendingConfirmation = false;
        }
        if (ev.message) {
          const lower = ev.message.toLowerCase();
          if (lower.includes('press the physical button now')) {
            dut.powerButtonPromptActive = true;
          } else if (
            lower.includes('testlab mode disabled') ||
            lower.includes('ccd opened') ||
            lower.includes('ccd locked')
          ) {
            dut.powerButtonPromptActive = false;
          }
          dut.consoleLogs += this.formatConsoleLine(ev.message);
        }
        if (ev.done) {
          dut.powerButtonPromptActive = false;
          dut.awaitingUserConfirmation = false;
          dut.confirmationPrompt = '';
          dut.sendingConfirmation = false;
          if (ev.success) {
            dut.overallStatus = 'pass';
            this.anyDutPrepared = true;
            this.notification.info(
              `DUT ${
                dut.hostname || dut.ipAddress || dut.servoSerial
              } prepared for dogfooding!`
            );
          } else {
            dut.overallStatus = 'fail';
            dut.lastError = ev.message || 'Dogfood preparation failed.';
          }
        }
        this.cdr.markForCheck();
      },
      onError: e => {
        if (isStaleStream()) {
          return;
        }
        streamHadError = true;
        dut.isPreparing = false;
        dut.activeStream = undefined;
        dut.powerButtonPromptActive = false;
        dut.awaitingUserConfirmation = false;
        dut.confirmationPrompt = '';
        dut.sendingConfirmation = false;
        const msg = this.formatError(e);
        dut.overallStatus = 'fail';
        dut.lastError = msg;
        this.markRunningStageFailed(dut);
        dut.consoleLogs += this.formatConsoleLine(`Error: ${msg}`, 'error');
        this.notification.error(
          `Dogfood preparation failed for ${
            dut.hostname || dut.servoSerial
          }: ${msg}`,
          {dismiss: false}
        );
        this.cdr.markForCheck();
      },
      finalize: () => {
        if (isStaleStream()) {
          return;
        }
        dut.isPreparing = false;
        dut.activeStream = undefined;
        dut.powerButtonPromptActive = false;
        dut.awaitingUserConfirmation = false;
        dut.confirmationPrompt = '';
        dut.sendingConfirmation = false;
        if (!streamHadError && dut.overallStatus === 'running') {
          dut.overallStatus = 'fail';
          dut.lastError =
            'Preparation stream ended unexpectedly before completion.';
          this.markRunningStageFailed(dut);
          dut.consoleLogs += this.formatConsoleLine(
            `Error: ${dut.lastError}`,
            'error'
          );
        }
        this.cdr.markForCheck();
      },
    });
  }

  protected async onConfirmContinueClicked(
    dut: DogfoodTargetDut
  ): Promise<void> {
    const sessionKey = (dut?.servoSerial || dut?.hostname || '').trim();
    if (!sessionKey || dut.sendingConfirmation) {
      return;
    }
    dut.sendingConfirmation = true;
    this.cdr.markForCheck();
    try {
      await this.service.sendMessageToCCDSession({
        servoSerial: sessionKey,
        message: 'continue',
      });
      if (this.destroyed) {
        return;
      }
      dut.awaitingUserConfirmation = false;
      dut.confirmationPrompt = '';
    } catch (e) {
      if (this.destroyed) {
        return;
      }
      this.notification.error(
        `Failed to continue preparation for ${sessionKey}: ${this.formatError(
          e
        )}`
      );
    } finally {
      dut.sendingConfirmation = false;
      if (!this.destroyed) {
        this.cdr.markForCheck();
      }
    }
  }

  protected onCancelPreparationClicked(dut: DogfoodTargetDut): void {
    dut.prepSeq++;
    dut.activeStream?.cancel();
    dut.activeStream = undefined;
    dut.isPreparing = false;
    dut.powerButtonPromptActive = false;
    dut.awaitingUserConfirmation = false;
    dut.confirmationPrompt = '';
    dut.sendingConfirmation = false;
    if (dut.overallStatus === 'running') {
      dut.overallStatus = 'fail';
      this.markRunningStageFailed(dut);
      dut.consoleLogs += this.formatConsoleLine(
        'Preparation cancelled by user.',
        'warn'
      );
    }
    this.cdr.markForCheck();
  }

  protected onCloseClicked(): void {
    for (const dut of this.dutsQueue) {
      dut.prepSeq++;
      dut.activeStream?.cancel();
      dut.activeStream = undefined;
    }
    this.stopCachePolling();
    this.dialogRef.close(this.anyDutPrepared ? {prepared: true} : undefined);
  }

  private markRunningStageFailed(dut: DogfoodTargetDut): void {
    if (dut.lockdownStatus === 'running') {
      dut.lockdownStatus = 'fail';
    } else if (dut.usbFlashStatus === 'running') {
      dut.usbFlashStatus = 'fail';
    } else if (dut.recoveryStatus === 'running') {
      dut.recoveryStatus = 'fail';
    } else if (dut.rebootPingStatus === 'running') {
      dut.rebootPingStatus = 'fail';
    } else if (dut.ccdLockStatus === 'running') {
      dut.ccdLockStatus = 'fail';
    }
  }

  // ---- Internal Utilities ----

  private createTargetFromEnrolledDut(
    dut: IDut,
    idx: number
  ): DogfoodTargetDut {
    const serial = (dut.servoSerial || '').trim();
    const healthyServo =
      serial !== '' &&
      serial !== 'NOT DETECTED' &&
      serial !== 'NOT APPLICABLE' &&
      dut.isServoWiredCorrectly !== false;
    return {
      id: dut.hostname || serial || `enrolled-${idx}`,
      selected: true,
      hostname: (dut.hostname || '').trim(),
      servoSerial:
        serial === 'NOT DETECTED' || serial === 'NOT APPLICABLE' ? '' : serial,
      deviceType: dut.isMauiOnly ? 'maui' : 'servo',
      hasGscSibling: healthyServo,
      ipAddress: (dut.address || '').trim(),
      macAddress: (dut.mac || '').trim(),
      board: (dut.board || '').trim(),
      model: (dut.model || '').trim(),
      discoverySource: 'enrolled',
      hint: '',
      chromeosVersion: '',
      androidBranch: '',
      androidTarget: '',
      imagePath: '',
      goldeneyeUrl: this.isAndroidOs
        ? this.activeAndroidBranchDashboardUrl
        : DEFAULT_GOLDENEYE_URL,
      gcsBrowserUrl: '',
      isResolvingImage: false,
      imageResolveHint: '',
      imageResolveSeq: 0,
      prepSeq: 0,
      preparedOsType: null,
      isPreparing: false,
      overallStatus: 'pending',
      lockdownStatus: 'pending',
      usbFlashStatus: 'pending',
      recoveryStatus: 'pending',
      rebootPingStatus: 'pending',
      ccdLockStatus: 'pending',
      consoleLogs: '',
      lastError: '',
      powerButtonPromptActive: false,
      awaitingUserConfirmation: false,
      confirmationPrompt: '',
      sendingConfirmation: false,
    };
  }

  private updateStageBadge(
    dut: DogfoodTargetDut,
    stage: string,
    statusRaw: string
  ): void {
    const status = this.toStageStatus(statusRaw);
    switch (stage) {
      case 'lockdown':
        dut.lockdownStatus = status;
        break;
      case 'usb_flash':
      case 'usb_recovery':
        dut.usbFlashStatus = status;
        break;
      case 'recovery':
        dut.recoveryStatus = status;
        break;
      case 'reboot_ping':
        dut.rebootPingStatus = status;
        break;
      case 'ccd_lock':
        dut.ccdLockStatus = status;
        break;
      default:
        break;
    }
  }

  private toStageStatus(val: string): DogfoodStageStatus {
    switch ((val || '').toLowerCase()) {
      case 'running':
        return 'running';
      case 'pass':
        return 'pass';
      case 'skipped':
        return 'skipped';
      case 'fail':
        return 'fail';
      default:
        return 'pending';
    }
  }

  private formatBytes(bytes: number): string {
    const mb = 1024 * 1024;
    const gb = 1024 * mb;
    if (bytes >= gb) {
      return `${(bytes / gb).toFixed(2)} GB`;
    }
    if (bytes >= mb) {
      return `${(bytes / mb).toFixed(0)} MB`;
    }
    return `${bytes} B`;
  }

  private formatConsoleLine(
    raw: string,
    forcedLevel?: 'error' | 'warn' | 'pass'
  ): string {
    const trimmed = (raw || '').trim();
    if (!trimmed) {
      return '';
    }
    const escaped = this.escapeHtml(trimmed);
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
      return `<p><a href="${escaped}" target="_blank" rel="noopener noreferrer">${escaped}</a></p>`;
    }
    const lower = trimmed.toLowerCase();
    let cls = '';
    if (
      forcedLevel === 'error' ||
      lower.startsWith('failed:') ||
      lower.startsWith('error:')
    ) {
      cls = 'console-error';
    } else if (
      forcedLevel === 'warn' ||
      lower.includes('press the physical button now') ||
      lower.includes('physical presence check required') ||
      lower.includes('press esc + refresh') ||
      lower.includes('warning:')
    ) {
      cls = 'console-warn';
    } else if (
      forcedLevel === 'pass' ||
      lower.includes('pp press counted') ||
      lower.includes('succeeded') ||
      lower.includes('complete') ||
      lower.includes('ccd locked') ||
      lower.includes('testlab mode disabled') ||
      lower.includes('verified ap firmware re-keyed') ||
      lower.includes('recovery image cached locally')
    ) {
      cls = 'console-pass';
    }
    return cls ? `<p class="${cls}">${escaped}</p>` : `<p>${escaped}</p>`;
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  private formatError(e: unknown): string {
    return typeof e === 'object' && e !== null && 'message' in e
      ? String((e as {message: unknown}).message)
      : String(e);
  }
}
