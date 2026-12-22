import {DestroyRef} from '@angular/core';
import {fakeAsync, tick} from '@angular/core/testing';
import {of, Subject, throwError} from 'rxjs';
import {IDriveFile, IPresetTestBuildResolution} from '../../models/presets';
import {PresetBuildSuggestionsService} from '../../services/preset-build-suggestions.service';
import {
  INITIAL_TEST_BUILD_STATE,
  TestBuildController,
} from './test-build-controller';
import {TEST_BUILD_DEBOUNCE_MS} from './test-build-helpers';

function makeDestroyRef(): {destroyRef: DestroyRef; destroy: () => void} {
  const callbacks: Array<() => void> = [];
  const destroyRef = {
    destroyed: false,
    onDestroy: (cb: () => void) => {
      callbacks.push(cb);
      return () => {};
    },
  } as DestroyRef;
  return {
    destroyRef,
    destroy: () => {
      (destroyRef as {destroyed: boolean}).destroyed = true;
      for (const cb of callbacks) {
        cb();
      }
    },
  };
}

function makeResolution(
  presetId: string,
  input: IPresetTestBuildResolution['input'] = null
): IPresetTestBuildResolution {
  return {
    presetId,
    suite: 'cts',
    defaultBuild: {
      source: 'PINNED',
      buildId: '15300001',
      displayName: '',
      device: 'brya',
      branch: 'git_main-cts',
    },
    required: false,
    allowOverride: true,
    warnings: [],
    input,
  };
}

describe('TestBuildController', () => {
  let spy: jasmine.SpyObj<PresetBuildSuggestionsService>;
  let destroy: () => void;
  let controller: TestBuildController;

  beforeEach(() => {
    spy = jasmine.createSpyObj<PresetBuildSuggestionsService>(
      'PresetBuildSuggestionsService',
      ['resolvePresetTestBuilds', 'listDrive']
    );
    spy.resolvePresetTestBuilds.and.returnValue(of([]));
    spy.listDrive.and.returnValue(of([]));
    const ref = makeDestroyRef();
    destroy = ref.destroy;
    controller = new TestBuildController(spy, ref.destroyRef);
  });

  afterEach(() => {
    destroy();
  });

  it('ignores blank assignmentId or presetId and resets when cleared', () => {
    controller.updateQuery({assignmentId: '', presetId: 'p-1', osBuild: '1'});
    controller.updateQuery({assignmentId: 'a-1', presetId: '  ', osBuild: '1'});
    expect(spy.resolvePresetTestBuilds).not.toHaveBeenCalled();
    expect(controller.state()).toEqual(INITIAL_TEST_BUILD_STATE);

    const res = makeResolution('p-1', {
      kind: 'drive_archive',
      driveType: 'gts',
      pinnedVariants: [],
    });
    spy.resolvePresetTestBuilds.and.returnValue(of([res]));
    spy.listDrive.and.returnValue(of([{id: 'id-1', name: 'a.zip'}]));
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-1',
      osBuild: '1',
    });
    expect(controller.state().resolution).toBe(res);
    expect(spy.listDrive).not.toHaveBeenCalled();
    controller.setDriveType('gts');
    expect(controller.state().driveFiles.length).toBe(1);

    controller.updateQuery({assignmentId: '', presetId: 'p-1', osBuild: '1'});
    expect(controller.state()).toEqual(INITIAL_TEST_BUILD_STATE);
  });

  it('resolves immediately on initial load, deduplicates identical queries, and debounces osBuild edits by 300ms', fakeAsync(() => {
    const first = makeResolution('p-cts');
    const second = makeResolution('p-cts');
    let call = 0;
    spy.resolvePresetTestBuilds.and.callFake(() => {
      call++;
      return of([call === 1 ? first : second]);
    });

    controller.updateQuery({
      assignmentId: ' a-1 ',
      presetId: ' p-cts ',
      osBuild: ' 100 ',
    });
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledWith({
      assignmentId: 'a-1',
      presetIds: ['p-cts'],
      osBuild: '100',
    });
    expect(controller.state().resolution).toBe(first);

    // Identical normalized query is a no-op.
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-cts',
      osBuild: '100',
    });
    tick(TEST_BUILD_DEBOUNCE_MS);
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);

    // Rapid osBuild edits collapse to one RPC after 300ms.
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-cts',
      osBuild: '20',
    });
    expect(controller.state().loading).toBeTrue();
    tick(TEST_BUILD_DEBOUNCE_MS - 50);
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-cts',
      osBuild: '200',
    });
    tick(TEST_BUILD_DEBOUNCE_MS - 1);
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
    tick(1);
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
    expect(spy.resolvePresetTestBuilds.calls.mostRecent().args[0].osBuild).toBe(
      '200'
    );
    expect(controller.state().resolution).toBe(second);
    expect(controller.state().loading).toBeFalse();
  }));

  it('cancels stale in-flight resolutions via switchMap and matches strictly by presetId', () => {
    const req1$ = new Subject<IPresetTestBuildResolution[]>();
    const req2$ = new Subject<IPresetTestBuildResolution[]>();
    spy.resolvePresetTestBuilds.and.returnValues(req1$, req2$);

    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-1',
      osBuild: '1',
    });
    expect(controller.state().loading).toBeTrue();

    // Switching preset cancels req1$ immediately and fires req2$ at 0ms.
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-2',
      osBuild: '1',
    });
    expect(req1$.observed).toBeFalse();
    expect(controller.state().loading).toBeTrue();

    // Mismatched presetId yields null resolution.
    req2$.next([makeResolution('other-preset')]);
    req2$.complete();
    expect(controller.state().loading).toBeFalse();
    expect(controller.state().resolution).toBeNull();
    expect(controller.state().error).toBeFalse();
  });

  it('keeps the previous resolution and Drive state on refresh RPC error and retries immediately', fakeAsync(() => {
    const driveRes = makeResolution('p-gts', {
      kind: 'drive_archive',
      driveType: 'GTS',
      pinnedVariants: [],
    });
    spy.listDrive.and.returnValue(of([{id: 'id-1', name: 'gts.zip'}]));
    spy.resolvePresetTestBuilds.and.returnValues(
      of([driveRes]),
      throwError(() => new Error('unavailable')),
      of([driveRes])
    );

    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-gts',
      osBuild: '1',
    });
    expect(spy.listDrive).not.toHaveBeenCalled();
    controller.setDriveType('gts');
    expect(controller.state().driveFiles.length).toBe(1);

    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-gts',
      osBuild: '2',
    });
    tick(TEST_BUILD_DEBOUNCE_MS);
    expect(controller.state().error).toBeTrue();
    expect(controller.state().resolution).toBe(driveRes);
    expect(controller.state().driveFiles).toEqual([
      {id: 'id-1', name: 'gts.zip'},
    ]);

    // retry() executes immediately (0ms).
    controller.retry();
    expect(controller.state().error).toBeFalse();
    expect(controller.state().resolution).toBe(driveRes);
    expect(spy.resolvePresetTestBuilds).toHaveBeenCalledTimes(3);
  }));

  it('loads Drive files on drive_archive, avoids duplicate loads, resets on android_build, and supports retryDrive', fakeAsync(() => {
    const gtsRes = makeResolution('p-x', {
      kind: 'drive_archive',
      driveType: ' GTS ',
      pinnedVariants: [],
    });
    const androidRes = makeResolution('p-x', {
      kind: 'android_build',
      targets: ['test_suites_x86_64'],
      branchLookupTargets: [],
      defaultBranch: 'git_main',
      branchLocked: false,
    });
    spy.resolvePresetTestBuilds.and.returnValues(
      of([gtsRes]),
      of([gtsRes]),
      of([androidRes])
    );
    spy.listDrive.and.returnValues(
      throwError(() => new Error('drive error')),
      of([{id: 'id-1', name: 'android-gts.zip'}])
    );

    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-x',
      osBuild: '1',
    });
    expect(spy.listDrive).not.toHaveBeenCalled();
    controller.setDriveType(' GTS ');
    expect(spy.listDrive).toHaveBeenCalledWith('gts');
    expect(controller.state().driveError).toBeTrue();

    controller.retryDrive();
    expect(spy.listDrive).toHaveBeenCalledTimes(2);
    expect(controller.state().driveError).toBeFalse();
    expect(controller.state().driveFiles).toEqual([
      {id: 'id-1', name: 'android-gts.zip'},
    ]);

    // Same driveType after osBuild update does not re-fetch Drive.
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-x',
      osBuild: '2',
    });
    tick(TEST_BUILD_DEBOUNCE_MS);
    controller.setDriveType('gts');
    expect(spy.listDrive).toHaveBeenCalledTimes(2);

    // Switching to android_build clears Drive state.
    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-x',
      osBuild: '3',
    });
    tick(TEST_BUILD_DEBOUNCE_MS);
    controller.setDriveType('');
    expect(controller.state().driveType).toBe('');
    expect(controller.state().driveFiles).toEqual([]);
  }));

  it('cancels the active folder when switching away from Drive', () => {
    const pending = new Subject<IDriveFile[]>();
    spy.listDrive.and.returnValue(pending);
    controller.setDriveType('folder');
    expect(pending.observed).toBeTrue();
    controller.setDriveType('');
    expect(pending.observed).toBeFalse();
    expect(controller.state().loadingDrive).toBeFalse();
  });

  it('unsubscribes in-flight resolution and Drive observables on destroy', () => {
    const res$ = new Subject<IPresetTestBuildResolution[]>();
    spy.resolvePresetTestBuilds.and.returnValue(res$);

    controller.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-1',
      osBuild: '1',
    });
    expect(res$.observed).toBeTrue();
    destroy();
    expect(res$.observed).toBeFalse();

    const ref2 = makeDestroyRef();
    const controller2 = new TestBuildController(spy, ref2.destroyRef);
    const res2$ = new Subject<IPresetTestBuildResolution[]>();
    const drive$ = new Subject<IDriveFile[]>();
    spy.resolvePresetTestBuilds.and.returnValue(res2$);
    spy.listDrive.and.returnValue(drive$);

    controller2.updateQuery({
      assignmentId: 'a-1',
      presetId: 'p-2',
      osBuild: '1',
    });
    res2$.next([
      makeResolution('p-2', {
        kind: 'drive_archive',
        driveType: 'gts',
        pinnedVariants: [],
      }),
    ]);
    res2$.complete();
    controller2.setDriveType('gts');
    expect(drive$.observed).toBeTrue();
    ref2.destroy();
    expect(drive$.observed).toBeFalse();
  });
});
