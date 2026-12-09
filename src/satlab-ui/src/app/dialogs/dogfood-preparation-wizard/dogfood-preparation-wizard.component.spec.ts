import {CUSTOM_ELEMENTS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import {MatAutocompleteModule} from '@angular/material/autocomplete';
import {MatButtonToggleModule} from '@angular/material/button-toggle';
import {MatCheckboxModule} from '@angular/material/checkbox';
import {MAT_DIALOG_DATA, MatDialogRef} from '@angular/material/dialog';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatInputModule} from '@angular/material/input';
import {MatSelectModule} from '@angular/material/select';
import {MatTabsModule} from '@angular/material/tabs';
import {MatTooltipModule} from '@angular/material/tooltip';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {NotificationService} from 'app/services/notification.service';
import {SatlabRpcService} from 'app/services/satlab-rpc.service';
import {DogfoodPreparationWizardComponent} from './dogfood-preparation-wizard.component';

describe('DogfoodPreparationWizardComponent', () => {
  let component: DogfoodPreparationWizardComponent;
  let fixture: ComponentFixture<DogfoodPreparationWizardComponent>;
  let mockRpcService: jasmine.SpyObj<SatlabRpcService>;

  beforeEach(async () => {
    mockRpcService = jasmine.createSpyObj<SatlabRpcService>(
      'SatlabRpcService',
      [
        'listBoards',
        'listModels',
        'detectDogfoodDuts',
        'listDogfoodAndroidBranches',
        'getDogfoodRecoveryImage',
        'prefetchDogfoodImage',
        'prepareDutForDogfood',
        'sendMessageToCCDSession',
      ]
    );
    mockRpcService.listBoards.and.resolveTo(['atlas', 'brya', 'nissa']);
    mockRpcService.listModels.and.resolveTo(['redrix', 'vell']);
    mockRpcService.listDogfoodAndroidBranches.and.resolveTo({
      branches: [
        {
          milestone: '27Q1',
          branch: 'arsp-27Q1-desktop-release',
          supportsSignedUser: true,
        },
        {
          milestone: '26Q4',
          branch: 'arsp-26Q4-desktop-release',
          supportsSignedUser: true,
        },
        {
          milestone: 'Trunk',
          branch: 'arsp-desktop-trunk-release',
          supportsSignedUser: false,
        },
      ],
      source: 'android_build_api',
    });
    mockRpcService.detectDogfoodDuts.and.resolveTo([
      {
        servoSerial: 'SERVOV4P1-S-2202182439',
        deviceType: 'servo',
        hasGscSibling: true,
        ipAddress: '192.168.231.98',
        macAddress: 'aa:bb:cc:dd:ee:02',
        board: 'brya',
        model: 'redrix',
        discoverySource: 'ssh',
        hint: '',
      },
      {
        servoSerial: 'SERVOV4P1-456',
        deviceType: 'servo',
        hasGscSibling: true,
        ipAddress: '192.168.231.99',
        macAddress: 'aa:bb:cc:dd:ee:03',
        board: '',
        model: '',
        discoverySource: 'manual_required',
        hint: '',
      },
    ]);
    mockRpcService.getDogfoodRecoveryImage.and.resolveTo({
      chromeosVersion: '16581.24.0',
      imageGcsPath:
        'gs://chromeos-releases/beta-channel/brya/16581.24.0/chromeos_16581.24.0_brya_recovery_beta-channel_BryaMPKeys-v22.bin',
      devserverUrl:
        'http://192.168.100.1:8082/download/chromeos-releases/beta-channel/brya/16581.24.0/chromeos_16581.24.0_brya_recovery_beta-channel_BryaMPKeys-v22.bin',
      goldeneyeUrl:
        'https://cros-goldeneye.corp.google.com/chromeos/console/liveBuilds',
      gcsBrowserUrl:
        'https://pantheon.corp.google.com/storage/browser/chromeos-releases/beta-channel/brya/16581.24.0',
      androidBranch: '',
      androidTarget: '',
      source: 'chromeos_gcs',
    });
    mockRpcService.prefetchDogfoodImage.and.resolveTo({
      status: 'cached',
      bytesDownloaded: 1024,
      totalBytes: 1024,
      error: '',
    });

    await TestBed.configureTestingModule({
      declarations: [DogfoodPreparationWizardComponent],
      imports: [
        FormsModule,
        NoopAnimationsModule,
        MatAutocompleteModule,
        MatButtonToggleModule,
        MatCheckboxModule,
        MatFormFieldModule,
        MatInputModule,
        MatSelectModule,
        MatTabsModule,
        MatTooltipModule,
      ],
      schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        {provide: MAT_DIALOG_DATA, useValue: {selectedDUTs: []}},
        {
          provide: MatDialogRef,
          useValue: jasmine.createSpyObj('MatDialogRef', ['close']),
        },
        {provide: SatlabRpcService, useValue: mockRpcService},
        {
          provide: NotificationService,
          useValue: jasmine.createSpyObj('NotificationService', [
            'info',
            'error',
          ]),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DogfoodPreparationWizardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('should detect multiple DUTs, resolve Beta image, and start background caching', () => {
    expect(component).toBeTruthy();
    expect(mockRpcService.detectDogfoodDuts).toHaveBeenCalled();
    expect(mockRpcService.getDogfoodRecoveryImage).toHaveBeenCalledWith({
      board: 'brya',
      model: 'redrix',
      channel: 'beta',
      chromeosVersion: '',
    });
    expect(mockRpcService.prefetchDogfoodImage).toHaveBeenCalledWith({
      image:
        'gs://chromeos-releases/beta-channel/brya/16581.24.0/chromeos_16581.24.0_brya_recovery_beta-channel_BryaMPKeys-v22.bin',
      startIfMissing: true,
    });
  });

  it('should switch globally to Android, default to latest quarterly branch, and resolve Android Desktop image without hanging change detection', async () => {
    mockRpcService.getDogfoodRecoveryImage.calls.reset();
    mockRpcService.getDogfoodRecoveryImage.and.resolveTo({
      chromeosVersion: '16959630',
      imageGcsPath:
        'http://192.168.100.1:8082/download/android-build/builds/16959630/redrix-user/attempts/latest/artifacts/signed/android-desktop_signed_recovery_image.bin.zip',
      devserverUrl:
        'http://192.168.100.1:8082/download/android-build/builds/16959630/redrix-user/attempts/latest/artifacts/signed/android-desktop_signed_recovery_image.bin.zip',
      goldeneyeUrl:
        'https://android-build.corp.google.com/builds/branches/arsp-27Q1-desktop-release/grid',
      gcsBrowserUrl:
        'https://android-build.corp.google.com/build_explorer/artifact_viewer/16959630/redrix-user/signed/android-desktop_signed_recovery_image.bin.zip',
      androidBranch: 'arsp-27Q1-desktop-release',
      androidTarget: 'redrix-user',
      source: 'android_build_api',
    });

    await (
      component as unknown as {
        onOsTypeChanged: (os: 'chromeos' | 'android') => Promise<void>;
      }
    ).onOsTypeChanged('android');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(mockRpcService.listDogfoodAndroidBranches).toHaveBeenCalled();
    expect(mockRpcService.getDogfoodRecoveryImage).toHaveBeenCalledWith({
      board: 'brya',
      model: 'redrix',
      channel: 'beta',
      chromeosVersion: '',
      osType: 'android',
      androidBranch: '27Q1',
      androidImageType: 'consumer',
    });
  });

  it('should display full servo serial without truncation and omit Pre-cache Images button', () => {
    const html = fixture.nativeElement.textContent || '';
    expect(html).toContain('SERVOV4P1-S-2202182439');
    expect(html).not.toContain('...2202182439');
    expect(html).not.toContain('Pre-cache Images');
  });

  it('should filter board autocomplete options only while typing and show all options by default', () => {
    const internal = component as unknown as {
      boardOptions: {text: string; value: string; label: string}[];
      getFilteredAutocompleteOptions: (
        key: string,
        opts: {text: string; value: string; label: string}[]
      ) => {text: string; value: string; label: string}[];
      onAutocompleteInput: (key: string, ev: Event) => void;
    };

    const key = 'board:SERVOV4P1-S-2202182439';
    expect(
      internal.getFilteredAutocompleteOptions(key, internal.boardOptions).length
    ).toBe(3);

    internal.onAutocompleteInput(key, {
      target: {value: 'at'},
    } as unknown as Event);
    const filtered = internal.getFilteredAutocompleteOptions(
      key,
      internal.boardOptions
    );
    expect(filtered.map(o => o.text)).toEqual(['atlas']);
  });

  it('should not commit partial draft on blur while autocomplete panel is open for option click', () => {
    mockRpcService.listModels.calls.reset();
    const internal = component as unknown as {
      dutsQueue: {id: string; board: string; model: string}[];
      boardOptions: {text: string; value: string; label: string}[];
      getFilteredAutocompleteOptions: (
        key: string,
        opts: {text: string; value: string; label: string}[]
      ) => {text: string; value: string; label: string}[];
      onAutocompleteInput: (key: string, ev: Event) => void;
      onDutBoardBlur: (
        dut: {id: string; board: string; model: string},
        inputEl: HTMLInputElement,
        isPanelOpen: boolean
      ) => void;
      onDutBoardOptionSelected: (
        dut: {id: string; board: string; model: string},
        value: string,
        inputEl: HTMLInputElement
      ) => void;
      onDutBoardPanelClosed: (
        dut: {id: string; board: string; model: string},
        inputEl: HTMLInputElement
      ) => void;
    };

    const dut = internal.dutsQueue[1]; // initially empty board/model
    const key = `board:${dut.id}`;
    const fakeInput = document.createElement('input');

    // User types "at" intending to click "atlas".
    fakeInput.value = 'at';
    internal.onAutocompleteInput(key, {target: fakeInput} as unknown as Event);

    // Clicking <mat-option> triggers blur BEFORE optionSelected while panel is still open.
    internal.onDutBoardBlur(dut, fakeInput, true);
    expect(mockRpcService.listModels).not.toHaveBeenCalledWith('at');
    expect(
      internal
        .getFilteredAutocompleteOptions(key, internal.boardOptions)
        .map(o => o.text)
    ).toEqual(['atlas']);

    // optionSelected then fires with "atlas", followed by panel closed.
    internal.onDutBoardOptionSelected(dut, 'atlas', fakeInput);
    internal.onDutBoardPanelClosed(dut, fakeInput);

    expect(dut.board).toBe('atlas');
    expect(fakeInput.value).toBe('atlas');
    expect(mockRpcService.listModels).toHaveBeenCalledWith('atlas');
    expect(mockRpcService.listModels).not.toHaveBeenCalledWith('at');
  });

  it('should revert partial unmatched board text instead of loading models for partial string on panel close', () => {
    mockRpcService.listModels.calls.reset();
    const internal = component as unknown as {
      dutsQueue: {id: string; board: string; model: string}[];
      onAutocompleteInput: (key: string, ev: Event) => void;
      onDutBoardPanelClosed: (
        dut: {id: string; board: string; model: string},
        inputEl: HTMLInputElement
      ) => void;
    };

    const dut = internal.dutsQueue[0]; // board = 'brya'
    const key = `board:${dut.id}`;
    const fakeInput = document.createElement('input');
    fakeInput.value = 'at';

    internal.onAutocompleteInput(key, {target: fakeInput} as unknown as Event);
    internal.onDutBoardPanelClosed(dut, fakeInput);

    expect(dut.board).toBe('brya');
    expect(fakeInput.value).toBe('brya');
    expect(mockRpcService.listModels).not.toHaveBeenCalled();
  });

  it('should clear stale imagePath on model change or failed version lookup and block Prepare while resolving', async () => {
    const internal = component as unknown as {
      dutsQueue: {
        id: string;
        board: string;
        model: string;
        imagePath: string;
        chromeosVersion: string;
        isResolvingImage: boolean;
      }[];
      canStartPrepareDut: (dut: unknown) => boolean;
      onDutModelChanged: (dut: unknown, newModel: string) => void;
      resolveRecoveryImageForGroup: (
        duts: unknown[],
        useExplicitVersion: boolean,
        startBackgroundCache: boolean
      ) => Promise<void>;
    };

    const dut = internal.dutsQueue[0];
    expect(dut.imagePath).not.toBe('');
    expect(internal.canStartPrepareDut(dut)).toBeTrue();

    // Switching model when lookup fails must NOT retain the previous model's imagePath.
    mockRpcService.getDogfoodRecoveryImage.and.rejectWith(
      new Error('no image for vell')
    );
    internal.onDutModelChanged(dut, 'vell');
    expect(dut.imagePath).toBe('');
    expect(dut.isResolvingImage).toBeTrue();
    expect(internal.canStartPrepareDut(dut)).toBeFalse();
    await fixture.whenStable();
    expect(dut.isResolvingImage).toBeFalse();
    expect(dut.imagePath).toBe('');
    expect(internal.canStartPrepareDut(dut)).toBeFalse();

    // Partial explicit lookup (version found, imageGcsPath empty) must also clear stale imagePath.
    dut.imagePath = 'gs://stale/old.bin';
    dut.chromeosVersion = '99999.0.0';
    mockRpcService.getDogfoodRecoveryImage.and.resolveTo({
      chromeosVersion: '99999.0.0',
      imageGcsPath: '',
      devserverUrl: '',
      goldeneyeUrl: 'https://example',
      gcsBrowserUrl: 'https://example/gcs',
      androidBranch: '',
      androidTarget: '',
      source: 'chromeos_gcs',
    });
    await internal.resolveRecoveryImageForGroup([dut], true, true);
    expect(dut.imagePath).toBe('');
    expect(internal.canStartPrepareDut(dut)).toBeFalse();
  });

  it('should reset board, model, image, status, and bulk fields when re-scanning devices', async () => {
    const internal = component as unknown as {
      bulkBoard: string;
      bulkModel: string;
      dutsQueue: {
        servoSerial: string;
        board: string;
        model: string;
        imagePath: string;
        chromeosVersion: string;
        overallStatus: string;
        consoleLogs: string;
      }[];
      detectUnenrolledDuts: () => Promise<void>;
    };

    internal.bulkBoard = 'atlas';
    internal.bulkModel = 'atlas';
    internal.dutsQueue[0].board = 'brya';
    internal.dutsQueue[0].model = 'redrix';
    internal.dutsQueue[0].imagePath = 'gs://chromeos-releases/old-brya.bin';
    internal.dutsQueue[0].chromeosVersion = '16500.0.0';
    internal.dutsQueue[0].overallStatus = 'pass';
    internal.dutsQueue[0].consoleLogs = 'old run logs';

    mockRpcService.detectDogfoodDuts.and.resolveTo([
      {
        servoSerial: 'SERVOV4P1-S-2202182439',
        deviceType: 'servo',
        hasGscSibling: true,
        ipAddress: '',
        macAddress: '',
        board: '',
        model: '',
        discoverySource: 'manual_required',
        hint: 'Select board/model manually',
      },
    ]);

    await internal.detectUnenrolledDuts();

    expect(internal.bulkBoard).toBe('');
    expect(internal.bulkModel).toBe('');
    expect(internal.dutsQueue.length).toBe(1);
    expect(internal.dutsQueue[0].board).toBe('');
    expect(internal.dutsQueue[0].model).toBe('');
    expect(internal.dutsQueue[0].imagePath).toBe('');
    expect(internal.dutsQueue[0].chromeosVersion).toBe('');
    expect(internal.dutsQueue[0].overallStatus).toBe('pending');
    expect(internal.dutsQueue[0].consoleLogs).toBe('');
  });

  it('should not overwrite a DUT that starts preparing while bulk apply loads models', async () => {
    const internal = component as unknown as {
      bulkBoard: string;
      bulkModel: string;
      dutsQueue: {
        id: string;
        board: string;
        model: string;
        imagePath: string;
        isPreparing: boolean;
      }[];
      onApplyBulkBoardModel: (targetAll: boolean) => Promise<void>;
    };

    const dut = internal.dutsQueue[0];
    dut.board = 'brya';
    dut.model = 'redrix';
    dut.imagePath = 'gs://chromeos-releases/brya.bin';
    internal.bulkBoard = 'atlas';
    internal.bulkModel = 'atlas';

    let resolveModels!: (models: string[]) => void;
    mockRpcService.listModels.and.returnValue(
      new Promise<string[]>(resolve => {
        resolveModels = resolve;
      })
    );

    const applyPromise = internal.onApplyBulkBoardModel(true);
    // Simulate user starting preparation while listModels is still in flight.
    dut.isPreparing = true;
    resolveModels(['atlas']);
    await applyPromise;

    expect(dut.board).toBe('brya');
    expect(dut.model).toBe('redrix');
    expect(dut.imagePath).toBe('gs://chromeos-releases/brya.bin');
  });

  it('should clear metadata and cancel in-flight lookup when user manually edits imagePath', async () => {
    const internal = component as unknown as {
      dutsQueue: {
        id: string;
        board: string;
        model: string;
        imagePath: string;
        chromeosVersion: string;
        androidTarget: string;
        imageResolveHint: string;
        isResolvingImage: boolean;
      }[];
      canStartPrepareDut: (dut: unknown) => boolean;
      onDutImagePathChanged: (dut: unknown, newPath: string) => void;
      resolveRecoveryImageForGroup: (
        duts: unknown[],
        useExplicitVersion: boolean,
        startBackgroundCache: boolean
      ) => Promise<void>;
    };

    const dut = internal.dutsQueue[0];
    let resolveLookup!: (v: unknown) => void;
    mockRpcService.getDogfoodRecoveryImage.and.returnValue(
      new Promise<unknown>(resolve => {
        resolveLookup = resolve;
      }) as unknown as ReturnType<SatlabRpcService['getDogfoodRecoveryImage']>
    );

    const p = internal.resolveRecoveryImageForGroup([dut], false, false);
    expect(dut.isResolvingImage).toBeTrue();
    expect(internal.canStartPrepareDut(dut)).toBeFalse();

    // User pastes custom URL while lookup is still in flight.
    internal.onDutImagePathChanged(dut, 'gs://chromeos-releases/custom.bin');
    expect(dut.isResolvingImage).toBeFalse();
    expect(dut.chromeosVersion).toBe('');
    expect(dut.androidTarget).toBe('');
    expect(dut.imageResolveHint).toBe('');
    expect(internal.canStartPrepareDut(dut)).toBeTrue();

    // Late lookup response must NOT overwrite the custom URL.
    resolveLookup({
      chromeosVersion: '16999.0.0',
      imageGcsPath: 'gs://chromeos-releases/late-auto.bin',
      devserverUrl: '',
      goldeneyeUrl: '',
      gcsBrowserUrl: '',
      androidBranch: '',
      androidTarget: '',
      source: 'chromeos_gcs',
    });
    await p;
    expect(dut.imagePath).toBe('gs://chromeos-releases/custom.bin');
    expect(dut.chromeosVersion).toBe('');
  });

  it('should clear stale images immediately when switching to Android and guard against rapid OS toggles', async () => {
    const internal = component as unknown as {
      dutsQueue: {imagePath: string; isResolvingImage: boolean}[];
      loadingAndroidBranches: boolean;
      canStartPrepareDut: (dut: unknown) => boolean;
      onOsTypeChanged: (os: 'chromeos' | 'android') => Promise<void>;
    };

    let resolveBranches!: (v: unknown) => void;
    mockRpcService.listDogfoodAndroidBranches.and.returnValue(
      new Promise<unknown>(resolve => {
        resolveBranches = resolve;
      }) as unknown as ReturnType<
        SatlabRpcService['listDogfoodAndroidBranches']
      >
    );
    mockRpcService.getDogfoodRecoveryImage.calls.reset();

    const p1 = internal.onOsTypeChanged('android');
    // Stale ChromeOS image must be cleared immediately and Prepare blocked while loading branches.
    expect(internal.dutsQueue[0].imagePath).toBe('');
    expect(internal.loadingAndroidBranches).toBeTrue();
    expect(internal.canStartPrepareDut(internal.dutsQueue[0])).toBeFalse();

    // Toggle back to ChromeOS then Android again while branches RPC is still pending.
    const p2 = internal.onOsTypeChanged('chromeos');
    const p3 = internal.onOsTypeChanged('android');
    resolveBranches({
      branches: [
        {
          milestone: '27Q1',
          branch: 'arsp-27Q1-desktop-release',
          supportsSignedUser: true,
        },
      ],
      source: 'android_build_api',
    });
    await Promise.all([p1, p2, p3]);

    // Only the final Android switch should trigger Android image resolution (plus the intermediate ChromeOS toggle).
    const androidCalls = mockRpcService.getDogfoodRecoveryImage.calls
      .allArgs()
      .filter(args => args[0].osType === 'android');
    expect(androidCalls.length).toBe(1);
  });

  it('should distinguish blocker status pills and filter Select All to selectable DUTs', () => {
    const internal = component as unknown as {
      dutsQueue: {
        selected: boolean;
        hasGscSibling: boolean;
        hostname: string;
        board: string;
        model: string;
        imagePath: string;
        isResolvingImage: boolean;
      }[];
      allSelected: boolean;
      someSelected: boolean;
      toggleSelectAll: (checked: boolean) => void;
      getDutStatusLabel: (dut: unknown) => string;
    };

    const dut0 = internal.dutsQueue[0];
    const dut1 = internal.dutsQueue[1];
    dut1.hasGscSibling = false;
    dut1.selected = false;

    expect(internal.getDutStatusLabel(dut1)).toBe('No GSC');
    dut0.isResolvingImage = true;
    expect(internal.getDutStatusLabel(dut0)).toBe('Resolving...');
    dut0.isResolvingImage = false;
    dut0.imagePath = '';
    expect(internal.getDutStatusLabel(dut0)).toBe('Needs Image');
    dut0.model = '';
    expect(internal.getDutStatusLabel(dut0)).toBe('Needs Board/Model');

    // Select All must only toggle selectable DUTs (skipping dut1 with no GSC).
    internal.toggleSelectAll(true);
    expect(dut0.selected).toBeTrue();
    expect(dut1.selected).toBeFalse();
    expect(internal.allSelected).toBeTrue();
    expect(internal.someSelected).toBeFalse();
  });

  it('should guard bulk apply against stale model load and skip detached DUT on per-DUT board change', async () => {
    const internal = component as unknown as {
      bulkBoard: string;
      bulkModel: string;
      dutsQueue: {
        id: string;
        board: string;
        model: string;
        imagePath: string;
      }[];
      modelsByBoard: Record<string, {text: string; value: string; label: string}[]>;
      onApplyBulkBoardModel: (targetAll: boolean) => Promise<void>;
      onDutBoardChanged: (dut: unknown, board: string) => Promise<void>;
    };

    internal.modelsByBoard['nissa'] = [{text: 'nivviks', value: 'nivviks', label: 'nivviks'}];
    let resolveAtlas!: (m: string[]) => void;
    mockRpcService.listModels.and.callFake((b: string) => {
      if (b === 'atlas') {
        return new Promise<string[]>(resolve => {
          resolveAtlas = resolve;
        });
      }
      return Promise.resolve(['nivviks']);
    });

    internal.bulkBoard = 'atlas';
    internal.bulkModel = '';
    const slowApply = internal.onApplyBulkBoardModel(true);

    // Apply faster cached board 'nissa' before 'atlas' finishes loading.
    internal.bulkBoard = 'nissa';
    internal.bulkModel = 'nivviks';
    await internal.onApplyBulkBoardModel(true);
    expect(internal.dutsQueue[0].board).toBe('nissa');

    resolveAtlas(['atlas']);
    await slowApply;
    // Slow 'atlas' bulk apply must NOT overwrite 'nissa'.
    expect(internal.dutsQueue[0].board).toBe('nissa');

    // Detached DUT after re-scan during onDutBoardChanged must not trigger image lookup.
    mockRpcService.getDogfoodRecoveryImage.calls.reset();
    let resolveDetached!: (m: string[]) => void;
    mockRpcService.listModels.and.returnValue(
      new Promise<string[]>(resolve => {
        resolveDetached = resolve;
      })
    );
    const detachedDut = internal.dutsQueue[0];
    const changePromise = internal.onDutBoardChanged(detachedDut, 'coral');
    internal.dutsQueue = []; // simulate re-scan replacing queue
    resolveDetached(['astronaut']);
    await changePromise;
    expect(mockRpcService.getDogfoodRecoveryImage).not.toHaveBeenCalled();
  });

  it('should clamp waitMinutes, capture preparedOsType, deduplicate prefetch on start, and guard cache polling', async () => {
    const internal = component as unknown as {
      waitMinutes: number;
      selectedOsType: 'chromeos' | 'android';
      dutsQueue: {
        id: string;
        selected: boolean;
        board: string;
        model: string;
        imagePath: string;
        preparedOsType: 'chromeos' | 'android' | null;
      }[];
      imageCacheByPath: Record<
        string,
        {
          imagePath: string;
          label: string;
          status: 'idle' | 'caching' | 'cached' | 'failed';
          bytesDownloaded: number;
          totalBytes: number;
          error: string;
        }
      >;
      onStartSelectedDutsClicked: () => void;
      pollCachingEntries: () => Promise<void>;
      applyCacheResponse: (
        p: string,
        l: string,
        r: {status: string; bytesDownloaded: number; totalBytes: number; error: string},
        seq: number,
        isStart: boolean
      ) => void;
      trackByActionNeededDut: (i: number, item: {dut: {id: string}; tabIndex: number}) => string;
    };

    expect(
      internal.trackByActionNeededDut(0, {dut: {id: 'S1'}, tabIndex: 1})
    ).toBe('S1');

    mockRpcService.prefetchDogfoodImage.calls.reset();
    mockRpcService.prepareDutForDogfood.and.returnValue({
      cancel: jasmine.createSpy('cancel'),
    } as unknown as ReturnType<SatlabRpcService['prepareDutForDogfood']>);

    internal.waitMinutes = 120;
    internal.dutsQueue[0].selected = true;
    internal.dutsQueue[1].selected = false;
    internal.onStartSelectedDutsClicked();

    expect(mockRpcService.prepareDutForDogfood).toHaveBeenCalledWith(
      jasmine.objectContaining({waitMinutes: 45})
    );
    expect(internal.dutsQueue[0].preparedOsType).toBe('chromeos');
    // Must only issue 1 prefetch call (not duplicated between onStartSelectedDutsClicked and startPreparationForDut).
    expect(mockRpcService.prefetchDogfoodImage).toHaveBeenCalledTimes(1);

    // Abandoned caching entry not referenced in dutsQueue must NOT be polled.
    mockRpcService.prefetchDogfoodImage.calls.reset();
    internal.imageCacheByPath['gs://abandoned/old.bin'] = {
      imagePath: 'gs://abandoned/old.bin',
      label: 'abandoned',
      status: 'caching',
      bytesDownloaded: 10,
      totalBytes: 100,
      error: '',
    };
    await internal.pollCachingEntries();
    expect(mockRpcService.prefetchDogfoodImage).not.toHaveBeenCalled();

    // Out-of-order 'caching' response must NOT regress a 'cached' entry.
    const activePath = internal.dutsQueue[0].imagePath;
    internal.applyCacheResponse(
      activePath,
      'brya',
      {status: 'cached', bytesDownloaded: 100, totalBytes: 100, error: ''},
      5,
      false
    );
    internal.applyCacheResponse(
      activePath,
      'brya',
      {status: 'caching', bytesDownloaded: 50, totalBytes: 100, error: ''},
      4,
      false
    );
    expect(internal.imageCacheByPath[activePath].status).toBe('cached');
  });

  it('should guard in-flight cache starts from poll races, skip detached DUT lookups, clear gcsBrowserUrl on edit, and show Scanning status', async () => {
    const internal = component as unknown as {
      isDetectingDuts: boolean;
      dutsQueue: {
        id: string;
        board: string;
        model: string;
        imagePath: string;
        gcsBrowserUrl: string;
        hasGscSibling: boolean;
        hostname: string;
      }[];
      imageCacheByPath: Record<
        string,
        {
          imagePath: string;
          label: string;
          status: 'idle' | 'caching' | 'cached' | 'failed';
          bytesDownloaded: number;
          totalBytes: number;
          error: string;
        }
      >;
      getDutStatusLabel: (dut: unknown) => string;
      onDutImagePathChanged: (dut: unknown, newPath: string) => void;
      resolveRecoveryImageForGroup: (
        duts: unknown[],
        useExplicitVersion: boolean,
        startBackgroundCache: boolean
      ) => Promise<void>;
      triggerBackgroundPrefetch: (p: string) => Promise<void>;
      pollCachingEntries: () => Promise<void>;
      applyCacheResponse: (
        p: string,
        l: string,
        r: {status: string; bytesDownloaded: number; totalBytes: number; error: string},
        seq: number,
        isStart: boolean
      ) => void;
    };

    const dut = internal.dutsQueue[0];

    // 1. Status pill shows 'Scanning...' while isDetectingDuts is true instead of flashing 'Needs Image'.
    internal.isDetectingDuts = true;
    expect(internal.getDutStatusLabel(dut)).toBe('Scanning...');
    internal.isDetectingDuts = false;

    // 2. Manual imagePath edit clears stale gcsBrowserUrl.
    dut.gcsBrowserUrl = 'https://pantheon.corp.google.com/storage/browser/old';
    internal.onDutImagePathChanged(dut, 'gs://chromeos-releases/new-custom.bin');
    expect(dut.gcsBrowserUrl).toBe('');

    // 3. pollCachingEntries must skip a path whose startIfMissing: true RPC is still in flight,
    //    and non-start 'idle' responses must not overwrite 'caching' or 'cached'.
    const startPath = 'gs://chromeos-releases/new-custom.bin';
    let resolveStart!: (v: unknown) => void;
    mockRpcService.prefetchDogfoodImage.calls.reset();
    mockRpcService.prefetchDogfoodImage.and.returnValue(
      new Promise<unknown>(resolve => {
        resolveStart = resolve;
      }) as unknown as ReturnType<SatlabRpcService['prefetchDogfoodImage']>
    );

    const startPromise = internal.triggerBackgroundPrefetch(startPath);
    expect(mockRpcService.prefetchDogfoodImage).toHaveBeenCalledTimes(1);
    await internal.pollCachingEntries();
    // Poll must NOT issue a concurrent startIfMissing: false request while start is in flight.
    expect(mockRpcService.prefetchDogfoodImage).toHaveBeenCalledTimes(1);

    // Non-start 'idle' response must NOT regress 'caching' back to 'idle'.
    internal.applyCacheResponse(
      startPath,
      'brya',
      {status: 'idle', bytesDownloaded: 0, totalBytes: 0, error: ''},
      99,
      false
    );
    expect(internal.imageCacheByPath[startPath].status).toBe('caching');

    resolveStart({
      status: 'cached',
      bytesDownloaded: 2048,
      totalBytes: 2048,
      error: '',
    });
    await startPromise;
    expect(internal.imageCacheByPath[startPath].status).toBe('cached');

    // 4. Detached DUT after re-scan during resolveRecoveryImageForGroup must NOT trigger prefetch.
    let resolveDetachedLookup!: (v: unknown) => void;
    mockRpcService.getDogfoodRecoveryImage.and.returnValue(
      new Promise<unknown>(resolve => {
        resolveDetachedLookup = resolve;
      }) as unknown as ReturnType<SatlabRpcService['getDogfoodRecoveryImage']>
    );
    mockRpcService.prefetchDogfoodImage.calls.reset();
    const lookupPromise = internal.resolveRecoveryImageForGroup([dut], false, true);
    internal.dutsQueue = []; // simulate re-scan replacing queue
    resolveDetachedLookup({
      chromeosVersion: '16999.0.0',
      imageGcsPath: 'gs://chromeos-releases/detached.bin',
      devserverUrl: '',
      goldeneyeUrl: '',
      gcsBrowserUrl: '',
      androidBranch: '',
      androidTarget: '',
      source: 'chromeos_gcs',
    });
    await lookupPromise;
    expect(mockRpcService.prefetchDogfoodImage).not.toHaveBeenCalled();
  });
});
