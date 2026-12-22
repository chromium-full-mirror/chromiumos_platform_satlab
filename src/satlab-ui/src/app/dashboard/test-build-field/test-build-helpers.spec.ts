import {
  IDriveFile,
  IPresetTestBuildResolution,
  IResolvedTestBuild,
  IXtsPinVariant,
} from '../../models/presets';
import {
  areTestBuildFieldStatesEqual,
  filterDriveFiles,
  formatDrivePlaceholder,
  formatResolvedTestBuildBadge,
  formatResolvedTestBuildHint,
  formatTestBuildOverrideLabel,
  getPinnedVariantLabel,
  getPinnedVariantValue,
  getResolvedBuildLabel,
  isTestBuildOverridden,
  ITestBuildFieldState,
  MAX_RENDERED_DRIVE_OPTIONS,
  resolveDriveDisplayText,
} from './test-build-helpers';

function makeDefault(
  overrides: Partial<IResolvedTestBuild> = {}
): IResolvedTestBuild {
  return {
    source: 'NONE',
    buildId: '',
    displayName: '',
    device: '',
    branch: '',
    ...overrides,
  };
}

function makeResolution(
  overrides: Partial<IPresetTestBuildResolution> = {}
): IPresetTestBuildResolution {
  return {
    presetId: 'p-1',
    suite: 'cts',
    defaultBuild: makeDefault(),
    required: false,
    allowOverride: true,
    warnings: [],
    input: null,
    ...overrides,
  };
}

describe('test-build-helpers', () => {
  it('prefers displayName over buildId for resolved build labels', () => {
    expect(
      getResolvedBuildLabel(
        makeDefault({buildId: 'id-1', displayName: 'android-gts-12.zip'})
      )
    ).toBe('android-gts-12.zip');
    expect(getResolvedBuildLabel(makeDefault({buildId: ' 15300001 '}))).toBe(
      '15300001'
    );
    expect(getResolvedBuildLabel(makeDefault())).toBe('');
  });

  it('does not ask for input on a required read-only preset', () => {
    const res = makeResolution({required: true, allowOverride: false});
    expect(formatResolvedTestBuildHint(res, false)).toBe(
      'A test build is required, but this preset does not allow overrides.'
    );
  });

  it('formats default hints for all ResolvedTestBuildSource variants', () => {
    expect(formatResolvedTestBuildHint(null, false)).toBe(
      'Optional. Leave blank to use the default test build.'
    );
    expect(formatResolvedTestBuildHint(null, true)).toBe(
      'Required. Select or enter a test build ID.'
    );
    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'PINNED',
            buildId: '15300001',
            branch: 'git_main-cts',
            device: 'brya',
          }),
        }),
        false
      )
    ).toBe(
      'Default: pinned 15300001 (on git_main-cts, for brya). Leave blank to use it.'
    );
    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'PINNED',
            buildId: 'drive-id',
            displayName: 'android-gts-12.zip',
            device: 'brya',
          }),
        }),
        false
      )
    ).toBe(
      'Default: pinned android-gts-12.zip (for brya). Leave blank to use it.'
    );
    expect(
      formatResolvedTestBuildHint(
        makeResolution({defaultBuild: makeDefault({source: 'PINNED'})}),
        false
      )
    ).toBe('Default: pinned test build. Leave blank to use it.');

    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          required: true,
          defaultBuild: makeDefault({
            source: 'PINNED_MULTI_ARCH',
            displayName: 'android-sts-{arch}.zip',
          }),
        }),
        true
      )
    ).toBe(
      'Required. Choose an architecture variant below (android-sts-{arch}.zip).'
    );
    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          required: true,
          defaultBuild: makeDefault({source: 'PINNED_MULTI_ARCH'}),
        }),
        true
      )
    ).toBe('Required. Choose a matching architecture variant below.');
    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          required: false,
          defaultBuild: makeDefault({
            source: 'PINNED_MULTI_ARCH',
            displayName: 'android-sts-{arch}.zip',
            device: 'brya',
          }),
        }),
        false
      )
    ).toBe(
      'Default: multi-arch pin (android-sts-{arch}.zip) (for brya). Leave blank to use it.'
    );

    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'TEST_BRANCH',
            branch: 'git_main-cts',
          }),
        }),
        false
      )
    ).toBe('Default: latest build on git_main-cts. Leave blank to use it.');
    expect(
      formatResolvedTestBuildHint(
        makeResolution({defaultBuild: makeDefault({source: 'TEST_BRANCH'})}),
        false
      )
    ).toBe('Default: latest build from test branch. Leave blank to use it.');

    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          defaultBuild: makeDefault({source: 'OS_BUILD', buildId: '15200215'}),
        }),
        false
      )
    ).toBe('Default: OS build 15200215. Leave blank to use it.');
    expect(
      formatResolvedTestBuildHint(
        makeResolution({defaultBuild: makeDefault({source: 'OS_BUILD'})}),
        false
      )
    ).toBe('Default: matches the selected OS build. Leave blank to use it.');

    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          required: true,
          input: {kind: 'drive_archive', driveType: 'gts', pinnedVariants: []},
        }),
        false
      )
    ).toBe('Required. Select a Drive archive or enter a file ID.');
    expect(
      formatResolvedTestBuildHint(
        makeResolution({
          required: true,
          defaultBuild: makeDefault({source: 'UNKNOWN'}),
        }),
        false
      )
    ).toBe('Required. Select or enter a test build ID.');
  });

  for (const source of ['PINNED', 'OS_BUILD', 'TEST_BRANCH'] as const) {
    it(`never suggests leaving a required ${source} blank`, () => {
      const res = makeResolution({
        defaultBuild: makeDefault({source, buildId: '123', branch: 'main'}),
        required: true,
      });

      const hint = formatResolvedTestBuildHint(res, false);
      expect(hint).toContain('Required');
      expect(hint).not.toContain('Leave blank');
    });
  }

  for (const source of ['PINNED', 'OS_BUILD'] as const) {
    it(`compares ${source} by both ID and display name`, () => {
      const res = makeResolution({
        defaultBuild: makeDefault({
          source,
          buildId: '123',
          displayName: 'a.zip',
        }),
      });

      expect(isTestBuildOverridden('  ', res, false)).toBeFalse();
      expect(isTestBuildOverridden(' 123 ', res, true)).toBeFalse();
      expect(isTestBuildOverridden(' a.zip ', res, false)).toBeFalse();
      expect(isTestBuildOverridden('456', res, false)).toBeTrue();
    });
  }

  it('recognizes all recommended multi-arch IDs and filenames', () => {
    const res = makeResolution({
      required: true,
      defaultBuild: makeDefault({source: 'PINNED_MULTI_ARCH'}),
      input: {
        kind: 'drive_archive',
        driveType: 'sts',
        pinnedVariants: [
          {arch: 'arm', testBuild: 'a', testBuildName: 'arm.zip'},
          {arch: 'x86', testBuild: 'b', testBuildName: 'x86.zip'},
        ],
      },
    });

    for (const value of ['a', ' arm.zip ', ' b ', 'x86.zip']) {
      expect(isTestBuildOverridden(value, res, false)).toBeFalse();
    }
    expect(isTestBuildOverridden('other', res, false)).toBeTrue();
  });

  it('treats a required value without a default as a selection, not an override', () => {
    const required = makeResolution({required: true});
    expect(isTestBuildOverridden('123', required, false)).toBeFalse();
    expect(isTestBuildOverridden('123', null, true)).toBeFalse();
    expect(isTestBuildOverridden('123', null, false)).toBeTrue();
    expect(isTestBuildOverridden('123', makeResolution(), true)).toBeTrue();
  });

  it('recognizes an explicit build instead of the latest on a branch', () => {
    const res = makeResolution({
      defaultBuild: makeDefault({source: 'TEST_BRANCH', branch: 'main'}),
    });
    expect(isTestBuildOverridden('123', res, false)).toBeTrue();
  });

  it('formats override labels for each source and null/required states', () => {
    expect(formatTestBuildOverrideLabel(null)).toBe(
      'Overrides default test build'
    );
    expect(
      formatTestBuildOverrideLabel(
        makeResolution({
          defaultBuild: makeDefault({source: 'PINNED', buildId: '15300001'}),
        })
      )
    ).toBe('Overrides pinned 15300001');
    expect(
      formatTestBuildOverrideLabel(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'PINNED_MULTI_ARCH',
            displayName: 'android-sts-{arch}.zip',
          }),
        })
      )
    ).toBe('Overrides pinned android-sts-{arch}.zip');
    expect(
      formatTestBuildOverrideLabel(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'TEST_BRANCH',
            branch: 'git_main',
          }),
        })
      )
    ).toBe('Overrides branch git_main');
    expect(
      formatTestBuildOverrideLabel(
        makeResolution({
          defaultBuild: makeDefault({source: 'OS_BUILD', buildId: '15200215'}),
        })
      )
    ).toBe('Overrides OS build 15200215');
    expect(formatTestBuildOverrideLabel(makeResolution({required: true}))).toBe(
      'Custom test build'
    );
    expect(
      formatTestBuildOverrideLabel(makeResolution({required: false}))
    ).toBe('Overrides default test build');
  });

  it('formats Drive placeholder and resolves pinned variant value/label', () => {
    expect(formatDrivePlaceholder(' gts ')).toBe(
      'Search GTS archive or paste Drive file ID'
    );
    expect(formatDrivePlaceholder('')).toBe(
      'Search archive or paste Drive file ID'
    );
    const v: IXtsPinVariant = {
      arch: 'arm64',
      testBuild: 'id-arm64',
      testBuildName: 'android-sts-arm64.zip',
    };
    expect(getPinnedVariantValue(v)).toBe('id-arm64');
    expect(getPinnedVariantLabel(v)).toBe('android-sts-arm64.zip');
    expect(
      getPinnedVariantValue({
        arch: 'x86',
        testBuild: '',
        testBuildName: 'a.zip',
      })
    ).toBe('a.zip');
  });

  it('resolves Drive display text from selectedFile, files, variants, or raw value', () => {
    const files: IDriveFile[] = [
      {id: 'id-1', name: 'android-gts-12.zip'},
      {id: 'id-2', name: 'android-gts-11.zip'},
    ];
    const variants: IXtsPinVariant[] = [
      {
        arch: 'arm64',
        testBuild: 'id-v',
        testBuildName: 'android-sts-arm64.zip',
      },
    ];
    expect(
      resolveDriveDisplayText({value: '', selectedFile: null, files, variants})
    ).toBe('');
    expect(
      resolveDriveDisplayText({
        value: 'id-sel',
        selectedFile: {id: 'id-sel', name: 'selected.zip'},
        files,
        variants,
      })
    ).toBe('selected.zip');
    expect(
      resolveDriveDisplayText({
        value: 'id-2',
        selectedFile: null,
        files,
        variants,
      })
    ).toBe('android-gts-11.zip');
    expect(
      resolveDriveDisplayText({
        value: 'id-v',
        selectedFile: null,
        files,
        variants,
      })
    ).toBe('android-sts-arm64.zip');
    expect(
      resolveDriveDisplayText({
        value: 'custom-raw-id',
        selectedFile: null,
        files,
        variants,
      })
    ).toBe('custom-raw-id');
  });

  it('filters Drive files by name or id and honors showAll and limit', () => {
    const files: IDriveFile[] = Array.from(
      {length: MAX_RENDERED_DRIVE_OPTIONS + 5},
      (_, i) => ({id: `id-${i}`, name: `android-gts-${i}.zip`})
    );
    expect(
      filterDriveFiles({files, inputValue: '', showAll: false}).length
    ).toBe(MAX_RENDERED_DRIVE_OPTIONS);
    expect(
      filterDriveFiles({files, inputValue: 'NO-MATCH', showAll: true, limit: 3})
        .length
    ).toBe(3);
    expect(
      filterDriveFiles({files, inputValue: 'gts-42', showAll: false})
    ).toEqual([{id: 'id-42', name: 'android-gts-42.zip'}]);
    expect(
      filterDriveFiles({files, inputValue: 'ID-7', showAll: false}).map(
        f => f.id
      )
    ).toEqual(['id-7']);
    expect(filterDriveFiles({files, inputValue: 'gts', limit: 0})).toEqual([]);
  });

  it('formats compact resolved test build badges', () => {
    expect(formatResolvedTestBuildBadge(null)).toBe('');
    expect(formatResolvedTestBuildBadge(undefined)).toBe('');
    expect(
      formatResolvedTestBuildBadge(
        makeResolution({
          defaultBuild: makeDefault({source: 'PINNED', buildId: '15300001'}),
        })
      )
    ).toBe('Pinned: 15300001');
    expect(
      formatResolvedTestBuildBadge(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'PINNED_MULTI_ARCH',
            displayName: 'android-sts-{arch}.zip',
          }),
        })
      )
    ).toBe('Pinned: android-sts-{arch}.zip');
    expect(
      formatResolvedTestBuildBadge(
        makeResolution({
          defaultBuild: makeDefault({
            source: 'TEST_BRANCH',
            branch: 'git_main',
          }),
        })
      )
    ).toBe('Branch: git_main');
    expect(
      formatResolvedTestBuildBadge(
        makeResolution({
          defaultBuild: makeDefault({source: 'OS_BUILD', buildId: '15200215'}),
        })
      )
    ).toBe('Matches OS build');
    expect(formatResolvedTestBuildBadge(makeResolution())).toBe('');
  });

  it('compares ITestBuildFieldState snapshots', () => {
    const res = makeResolution();
    const base: ITestBuildFieldState = {
      value: '',
      required: false,
      isValid: true,
      loading: false,
      resolution: res,
      error: false,
    };
    expect(areTestBuildFieldStatesEqual(null, base)).toBeFalse();
    expect(areTestBuildFieldStatesEqual(base, {...base})).toBeTrue();
    expect(
      areTestBuildFieldStatesEqual(base, {...base, value: '123'})
    ).toBeFalse();
    expect(
      areTestBuildFieldStatesEqual(base, {
        ...base,
        resolution: makeResolution(),
      })
    ).toBeFalse();
  });
});
