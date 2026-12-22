import {TestBed} from '@angular/core/testing';
import {firstValueFrom, Observable, of} from 'rxjs';
import {
  dedupePreservingOrder,
  evictCacheIfFull,
  MAX_SUGGESTED_BUILDS,
  MAX_SUGGESTIONS_CACHE_ENTRIES,
  normalizeUniqueSorted,
  PresetBuildSuggestionsService,
  SUGGESTIONS_CACHE_TTL_MS,
  SUGGESTIONS_RPC_TIMEOUT_MS,
} from './preset-build-suggestions.service';
import {
  AndroidBuildInput,
  DriveArchiveInput,
  GetAndroidBuildBranchRequest,
  GetAndroidBuildBranchResponse,
  ListAndroidBranchesRequest,
  ListAndroidBranchesResponse,
  ListAndroidBuildsRequest,
  ListAndroidBuildsResponse,
  ListAndroidTargetsRequest,
  ListAndroidTargetsResponse,
  ListDriveRequest,
  ListDriveResponse,
  PresetTestBuildResolution,
  ResolvedTestBuild,
  ResolvePresetTestBuildsRequest,
  ResolvePresetTestBuildsResponse,
  TestBuildInput,
  XtsPinVariant,
} from './satlabrpc_pb';
import {
  RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS,
  SatlabRpcService,
} from './satlab-rpc.service';

interface ISuggestionsClient {
  getAndroidBuildBranch: jasmine.Spy;
  listAndroidBranches: jasmine.Spy;
  listAndroidBuilds: jasmine.Spy;
  listAndroidTargets: jasmine.Spy;
  listDrive: jasmine.Spy;
}

interface IRpcClient {
  resolvePresetTestBuilds: jasmine.Spy;
}

describe('PresetBuildSuggestionsService', () => {
  const BASE_NOW_MS = 1_700_000_000_000;
  let service: PresetBuildSuggestionsService;
  let client: ISuggestionsClient;
  let rpcClient: IRpcClient;
  let nowMs: number;

  beforeEach(() => {
    nowMs = BASE_NOW_MS;
    spyOn(Date, 'now').and.callFake(() => nowMs);
    TestBed.configureTestingModule({});
    service = TestBed.inject(PresetBuildSuggestionsService);
    const rawClient = (service as unknown as {client: ISuggestionsClient})
      .client;
    const rawRpcClient = (
      TestBed.inject(SatlabRpcService) as unknown as {client: IRpcClient}
    ).client;
    client = {
      getAndroidBuildBranch: spyOn(rawClient, 'getAndroidBuildBranch'),
      listAndroidBranches: spyOn(rawClient, 'listAndroidBranches'),
      listAndroidBuilds: spyOn(rawClient, 'listAndroidBuilds'),
      listAndroidTargets: spyOn(rawClient, 'listAndroidTargets'),
      listDrive: spyOn(rawClient, 'listDrive'),
    };
    rpcClient = {
      resolvePresetTestBuilds: spyOn(rawRpcClient, 'resolvePresetTestBuilds'),
    };
  });

  describe('pure helpers', () => {
    it('normalizes, deduplicates, and sorts non-empty strings', () => {
      expect(
        normalizeUniqueSorted([' vell ', '', 'brya', 'vell', '   '])
      ).toEqual(['brya', 'vell']);
      expect(normalizeUniqueSorted([])).toEqual([]);
    });

    it('deduplicates preserving order and honors optional limit', () => {
      expect(
        dedupePreservingOrder([' 103 ', '102', '103', '', '101', '100'])
      ).toEqual(['103', '102', '101', '100']);
      expect(dedupePreservingOrder(['103', '102', '101', '100'], 2)).toEqual([
        '103',
        '102',
      ]);
    });

    it('evicts expired entries (including exact boundary), loops oversized maps, and guards maxEntries <= 0', () => {
      const cache = new Map<
        string,
        {expiresAt: number; observable$: Observable<string>}
      >();
      cache.set('live-old', {expiresAt: 300, observable$: of('live-old')});
      cache.set('boundary-expired', {
        expiresAt: 200,
        observable$: of('boundary-expired'),
      });

      // Under capacity: no eviction.
      evictCacheIfFull(cache, 200, 3);
      expect(Array.from(cache.keys())).toEqual([
        'live-old',
        'boundary-expired',
      ]);

      // Exact boundary (expiresAt === now): prunes boundary-expired, keeps live-old.
      evictCacheIfFull(cache, 200, 2);
      expect(Array.from(cache.keys())).toEqual(['live-old']);

      // Oversized unexpired map: loops until strictly below maxEntries.
      cache.set('b', {expiresAt: 400, observable$: of('b')});
      cache.set('c', {expiresAt: 500, observable$: of('c')});
      cache.set('d', {expiresAt: 600, observable$: of('d')});
      evictCacheIfFull(cache, 200, 2);
      expect(Array.from(cache.keys())).toEqual(['d']);

      // Non-positive maxEntries clears all entries cleanly.
      evictCacheIfFull(cache, 200, 0);
      expect(cache.size).toBe(0);
    });
  });

  describe('getAndroidBuildBranch', () => {
    it('short-circuits blank build IDs without calling the RPC', async () => {
      expect(await firstValueFrom(service.getAndroidBuildBranch(''))).toBe('');
      expect(await firstValueFrom(service.getAndroidBuildBranch('   '))).toBe(
        ''
      );
      expect(client.getAndroidBuildBranch).not.toHaveBeenCalled();
    });

    it('sends trimmed request with 15s deadline and caches non-empty results for 5 minutes', async () => {
      client.getAndroidBuildBranch.and.callFake(
        (req: GetAndroidBuildBranchRequest) => {
          expect(req.getBuildId()).toBe('15200215');
          expect(req.getTarget()).toBe('brya-trunk_staging-userdebug');
          return Promise.resolve(
            new GetAndroidBuildBranchResponse().setBranch(
              ' arsp-27Q1-desktop-release '
            )
          );
        }
      );

      const [first, second] = await Promise.all([
        firstValueFrom(
          service.getAndroidBuildBranch(
            ' 15200215 ',
            ' brya-trunk_staging-userdebug '
          )
        ),
        firstValueFrom(
          service.getAndroidBuildBranch(
            '15200215',
            'brya-trunk_staging-userdebug'
          )
        ),
      ]);

      expect(first).toBe('arsp-27Q1-desktop-release');
      expect(second).toBe('arsp-27Q1-desktop-release');
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(1);
      const [, metadata] = client.getAndroidBuildBranch.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + SUGGESTIONS_RPC_TIMEOUT_MS)
      );

      // Still cached before TTL.
      nowMs += SUGGESTIONS_CACHE_TTL_MS - 1;
      expect(
        await firstValueFrom(
          service.getAndroidBuildBranch(
            '15200215',
            'brya-trunk_staging-userdebug'
          )
        )
      ).toBe('arsp-27Q1-desktop-release');
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(1);

      // Expired at TTL boundary: re-fetches.
      nowMs += 1;
      await firstValueFrom(
        service.getAndroidBuildBranch(
          '15200215',
          'brya-trunk_staging-userdebug'
        )
      );
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(2);
    });

    it('does not cache empty branch responses or RPC errors', async () => {
      let attempt = 0;
      client.getAndroidBuildBranch.and.callFake(() => {
        attempt++;
        if (attempt === 1) {
          return Promise.resolve(
            new GetAndroidBuildBranchResponse().setBranch('   ')
          );
        }
        if (attempt === 2) {
          return Promise.reject(new Error('not found'));
        }
        return Promise.resolve(
          new GetAndroidBuildBranchResponse().setBranch('arsp-main')
        );
      });

      expect(
        await firstValueFrom(service.getAndroidBuildBranch('15200215'))
      ).toBe('');
      await expectAsync(
        firstValueFrom(service.getAndroidBuildBranch('15200215'))
      ).toBeRejectedWithError('not found');
      expect(
        await firstValueFrom(service.getAndroidBuildBranch('15200215'))
      ).toBe('arsp-main');
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(3);
    });

    it('keeps a newer entry if clearCache ran before an older request settled', async () => {
      let rejectFirst!: (err: Error) => void;
      let resolveEmpty!: (resp: GetAndroidBuildBranchResponse) => void;
      let calls = 0;
      client.getAndroidBuildBranch.and.callFake(() => {
        calls++;
        if (calls === 1) {
          return new Promise<GetAndroidBuildBranchResponse>((_, reject) => {
            rejectFirst = reject;
          });
        }
        if (calls === 2) {
          return new Promise<GetAndroidBuildBranchResponse>(resolve => {
            resolveEmpty = resolve;
          });
        }
        return Promise.resolve(
          new GetAndroidBuildBranchResponse().setBranch('fresh-branch')
        );
      });

      const firstPromise = firstValueFrom(service.getAndroidBuildBranch('111'));
      service.clearCache();
      const secondPromise = firstValueFrom(
        service.getAndroidBuildBranch('111')
      );
      service.clearCache();
      const thirdBranch = await firstValueFrom(
        service.getAndroidBuildBranch('111')
      );
      expect(thirdBranch).toBe('fresh-branch');

      rejectFirst(new Error('stale error'));
      resolveEmpty(new GetAndroidBuildBranchResponse().setBranch(''));
      await expectAsync(firstPromise).toBeRejectedWithError('stale error');
      expect(await secondPromise).toBe('');

      // Fresh entry must still be cached.
      expect(await firstValueFrom(service.getAndroidBuildBranch('111'))).toBe(
        'fresh-branch'
      );
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(3);
    });

    it('isolates cache entries across target values and embedded NUL bytes', async () => {
      client.getAndroidBuildBranch.and.callFake(
        (req: GetAndroidBuildBranchRequest) =>
          Promise.resolve(
            new GetAndroidBuildBranchResponse().setBranch(
              `branch:${req.getBuildId()}:${req.getTarget()}`
            )
          )
      );

      expect(
        await firstValueFrom(
          service.getAndroidBuildBranch('15200215', 'target-a')
        )
      ).toBe('branch:15200215:target-a');
      expect(
        await firstValueFrom(
          service.getAndroidBuildBranch('15200215', 'target-b')
        )
      ).toBe('branch:15200215:target-b');
      expect(
        await firstValueFrom(service.getAndroidBuildBranch('15200215', ''))
      ).toBe('branch:15200215:');
      expect(
        await firstValueFrom(service.getAndroidBuildBranch('123\0x', 'y'))
      ).toBe('branch:123\0x:y');
      expect(
        await firstValueFrom(service.getAndroidBuildBranch('123', 'x\0y'))
      ).toBe('branch:123:x\0y');
      expect(client.getAndroidBuildBranch).toHaveBeenCalledTimes(5);
    });
  });

  describe('listBranches', () => {
    it('short-circuits empty or blank target lists', async () => {
      expect(await firstValueFrom(service.listBranches([]))).toEqual([]);
      expect(await firstValueFrom(service.listBranches(['', '  ']))).toEqual(
        []
      );
      expect(client.listAndroidBranches).not.toHaveBeenCalled();
    });

    it('normalizes targets, passes 15s deadline, caches, and clones results', async () => {
      client.listAndroidBranches.and.callFake(
        (req: ListAndroidBranchesRequest) => {
          expect(req.getTargetsList()).toEqual(['brya', 'vell']);
          return Promise.resolve(
            new ListAndroidBranchesResponse().setBranchesList([
              'arsp-main',
              'git_main',
              'arsp-main',
            ])
          );
        }
      );

      const first = await firstValueFrom(
        service.listBranches([' vell ', 'brya', 'vell'])
      );
      first.push('mutated');
      const second = await firstValueFrom(
        service.listBranches(['brya', 'vell'])
      );

      expect(second).toEqual(['arsp-main', 'git_main']);
      expect(client.listAndroidBranches).toHaveBeenCalledTimes(1);
      const [, metadata] = client.listAndroidBranches.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + SUGGESTIONS_RPC_TIMEOUT_MS)
      );
    });

    it('evicts failed branch lookups so retries succeed', async () => {
      let attempt = 0;
      client.listAndroidBranches.and.callFake(() => {
        attempt++;
        if (attempt === 1) {
          return Promise.reject(new Error('unavailable'));
        }
        return Promise.resolve(
          new ListAndroidBranchesResponse().setBranchesList(['arsp-27Q1'])
        );
      });

      await expectAsync(
        firstValueFrom(service.listBranches(['brya']))
      ).toBeRejectedWithError('unavailable');
      expect(await firstValueFrom(service.listBranches(['brya']))).toEqual([
        'arsp-27Q1',
      ]);
      expect(client.listAndroidBranches).toHaveBeenCalledTimes(2);
    });

    it('isolates cache across target sets and NUL bytes, and clears via clearCache()', async () => {
      client.listAndroidBranches.and.callFake(
        (req: ListAndroidBranchesRequest) =>
          Promise.resolve(
            new ListAndroidBranchesResponse().setBranchesList([
              `b:${JSON.stringify(req.getTargetsList())}`,
            ])
          )
      );

      expect(
        await firstValueFrom(service.listBranches(['brya', 'vell']))
      ).toEqual(['b:["brya","vell"]']);
      expect(
        await firstValueFrom(service.listBranches(['nissa', 'nivviks']))
      ).toEqual(['b:["nissa","nivviks"]']);
      expect(await firstValueFrom(service.listBranches(['a\0b']))).toEqual([
        'b:["a\\u0000b"]',
      ]);
      expect(await firstValueFrom(service.listBranches(['a', 'b']))).toEqual([
        'b:["a","b"]',
      ]);
      expect(client.listAndroidBranches).toHaveBeenCalledTimes(4);

      service.clearCache();
      await firstValueFrom(service.listBranches(['brya', 'vell']));
      expect(client.listAndroidBranches).toHaveBeenCalledTimes(5);
    });
  });

  describe('listTestTargets', () => {
    it('skips blank branches', async () => {
      expect(await firstValueFrom(service.listTestTargets(' '))).toEqual([]);
      expect(client.listAndroidTargets).not.toHaveBeenCalled();
    });

    it('requests test suites only and caches separate copies by branch', async () => {
      client.listAndroidTargets.and.resolveTo(
        new ListAndroidTargetsResponse().setTargetsList([' b ', 'a', 'b', ''])
      );

      const first = await firstValueFrom(service.listTestTargets(' main '));
      first.push('mutated');
      expect(await firstValueFrom(service.listTestTargets('main'))).toEqual([
        'b',
        'a',
      ]);
      expect(client.listAndroidTargets).toHaveBeenCalledOnceWith(
        new ListAndroidTargetsRequest()
          .setBranch('main')
          .setTestSuitesOnly(true),
        {deadline: String(BASE_NOW_MS + SUGGESTIONS_RPC_TIMEOUT_MS)}
      );

      await firstValueFrom(service.listTestTargets('release'));
      expect(client.listAndroidTargets).toHaveBeenCalledTimes(2);
      service.clearCache();
      await firstValueFrom(service.listTestTargets('main'));
      expect(client.listAndroidTargets).toHaveBeenCalledTimes(3);
    });

    it('allows retry after a target lookup fails', async () => {
      client.listAndroidTargets.and.rejectWith(new Error('unavailable'));
      await expectAsync(
        firstValueFrom(service.listTestTargets('main'))
      ).toBeRejectedWithError('unavailable');

      client.listAndroidTargets.and.resolveTo(
        new ListAndroidTargetsResponse().setTargetsList(['test_suites_arm64'])
      );
      expect(await firstValueFrom(service.listTestTargets('main'))).toEqual([
        'test_suites_arm64',
      ]);
    });
  });

  describe('listBuilds', () => {
    it('short-circuits missing board, branch, or targets', async () => {
      expect(await firstValueFrom(service.listBuilds('', 'b', ['t']))).toEqual(
        []
      );
      expect(
        await firstValueFrom(service.listBuilds('brya', ' ', ['t']))
      ).toEqual([]);
      expect(
        await firstValueFrom(service.listBuilds('brya', 'arsp-main', [' ']))
      ).toEqual([]);
      expect(client.listAndroidBuilds).not.toHaveBeenCalled();
    });

    it('sends normalized request with 15s deadline, caps to 10 builds, caches, and clones', async () => {
      const twelveBuilds = Array.from({length: 12}, (_, i) => String(2000 - i));
      client.listAndroidBuilds.and.callFake((req: ListAndroidBuildsRequest) => {
        expect(req.getBoard()).toBe('brya');
        expect(req.getBranch()).toBe('arsp-27Q1');
        expect(req.getTargetsList()).toEqual(['target-a', 'target-b']);
        return Promise.resolve(
          new ListAndroidBuildsResponse().setBuildsList([
            '2000',
            ...twelveBuilds,
          ])
        );
      });

      const first = await firstValueFrom(
        service.listBuilds(' brya ', ' arsp-27Q1 ', [
          'target-b',
          'target-a',
          'target-b',
        ])
      );
      expect(first.length).toBe(MAX_SUGGESTED_BUILDS);
      expect(first[0]).toBe('2000');
      expect(first[9]).toBe('1991');

      first.push('mutated');
      const second = await firstValueFrom(
        service.listBuilds('brya', 'arsp-27Q1', ['target-a', 'target-b'])
      );
      expect(second.length).toBe(MAX_SUGGESTED_BUILDS);
      expect(client.listAndroidBuilds).toHaveBeenCalledTimes(1);
      const [, metadata] = client.listAndroidBuilds.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + SUGGESTIONS_RPC_TIMEOUT_MS)
      );

      service.clearCache();
      await firstValueFrom(
        service.listBuilds('brya', 'arsp-27Q1', ['target-a', 'target-b'])
      );
      expect(client.listAndroidBuilds).toHaveBeenCalledTimes(2);
    });

    it('bounds cache size at MAX_SUGGESTIONS_CACHE_ENTRIES', async () => {
      client.listAndroidBuilds.and.callFake((req: ListAndroidBuildsRequest) =>
        Promise.resolve(
          new ListAndroidBuildsResponse().setBuildsList([req.getBranch()])
        )
      );

      for (let i = 0; i <= MAX_SUGGESTIONS_CACHE_ENTRIES; i++) {
        await firstValueFrom(
          service.listBuilds('brya', `branch-${i}`, ['target-a'])
        );
      }
      expect(client.listAndroidBuilds).toHaveBeenCalledTimes(
        MAX_SUGGESTIONS_CACHE_ENTRIES + 1
      );

      // Oldest entry (branch-0) was evicted, so querying it triggers a new RPC.
      await firstValueFrom(
        service.listBuilds('brya', 'branch-0', ['target-a'])
      );
      expect(client.listAndroidBuilds).toHaveBeenCalledTimes(
        MAX_SUGGESTIONS_CACHE_ENTRIES + 2
      );
    });

    it('isolates cache across boards, targets, and embedded NUL bytes', async () => {
      client.listAndroidBuilds.and.callFake((req: ListAndroidBuildsRequest) =>
        Promise.resolve(
          new ListAndroidBuildsResponse().setBuildsList([
            `${req.getBoard()}|${req.getBranch()}|${req
              .getTargetsList()
              .join(',')}`,
          ])
        )
      );

      expect(
        await firstValueFrom(service.listBuilds('brya', 'arsp-27Q1', ['t1']))
      ).toEqual(['brya|arsp-27Q1|t1']);
      expect(
        await firstValueFrom(service.listBuilds('nissa', 'arsp-27Q1', ['t1']))
      ).toEqual(['nissa|arsp-27Q1|t1']);
      expect(
        await firstValueFrom(service.listBuilds('brya', 'arsp-27Q1', ['t2']))
      ).toEqual(['brya|arsp-27Q1|t2']);
      expect(
        await firstValueFrom(service.listBuilds('a\0b', 'c', ['d']))
      ).toEqual(['a\0b|c|d']);
      expect(
        await firstValueFrom(service.listBuilds('a', 'b\0c', ['d']))
      ).toEqual(['a|b\0c|d']);
      expect(client.listAndroidBuilds).toHaveBeenCalledTimes(5);
    });
  });

  describe('resolvePresetTestBuilds', () => {
    function makeResolutionResponse(): ResolvePresetTestBuildsResponse {
      return new ResolvePresetTestBuildsResponse().setItemsList([
        new PresetTestBuildResolution()
          .setPresetId('p-cts')
          .setSuite('cts')
          .setDefaultBuild(
            new ResolvedTestBuild()
              .setSource(ResolvedTestBuild.Source.PINNED)
              .setBuildId('15300001')
              .setDevice('brya')
              .setBranch('git_main-cts')
          )
          .setAllowOverride(true)
          .setAndroidBuild(
            new AndroidBuildInput()
              .setTargetsList(['test_suites_x86_64'])
              .setBranchLookupTargetsList(['brya-userdebug'])
              .setDefaultBranch('git_main-cts')
          ),
        new PresetTestBuildResolution()
          .setPresetId('p-sts')
          .setSuite('sts')
          .setDefaultBuild(
            new ResolvedTestBuild().setSource(
              ResolvedTestBuild.Source.PINNED_MULTI_ARCH
            )
          )
          .setRequired(true)
          .setAllowOverride(true)
          .setDriveArchive(
            new DriveArchiveInput()
              .setDriveType('sts')
              .setPinnedVariantsList([
                new XtsPinVariant()
                  .setArch('arm64')
                  .setTestBuild('drive-1')
                  .setTestBuildName('android-sts-arm64.zip'),
              ])
          ),
      ]);
    }

    it('short-circuits blank assignmentId and blank-only explicit presetIds', async () => {
      expect(
        await firstValueFrom(
          service.resolvePresetTestBuilds({assignmentId: ''})
        )
      ).toEqual([]);
      expect(
        await firstValueFrom(
          service.resolvePresetTestBuilds({assignmentId: '   '})
        )
      ).toEqual([]);
      expect(
        await firstValueFrom(
          service.resolvePresetTestBuilds({
            assignmentId: 'a-1',
            presetIds: ['', '   '],
          })
        )
      ).toEqual([]);
      expect(rpcClient.resolvePresetTestBuilds).not.toHaveBeenCalled();
    });

    it('allows omitted or empty presetIds to resolve all launchable presets', async () => {
      rpcClient.resolvePresetTestBuilds.and.callFake(
        (req: ResolvePresetTestBuildsRequest) => {
          expect(req.getAssignmentId()).toBe('a-1');
          expect(req.getPresetIdsList()).toEqual([]);
          expect(req.getOsBuild()).toBe('');
          return Promise.resolve(new ResolvePresetTestBuildsResponse());
        }
      );

      expect(
        await firstValueFrom(
          service.resolvePresetTestBuilds({assignmentId: 'a-1'})
        )
      ).toEqual([]);
      // Empty array shares the same cache entry as omitted presetIds.
      expect(
        await firstValueFrom(
          service.resolvePresetTestBuilds({assignmentId: 'a-1', presetIds: []})
        )
      ).toEqual([]);
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
    });

    it('normalizes params, deduplicates in-flight calls, uses 15s deadline, caches for 5 min, and deep-clones', async () => {
      rpcClient.resolvePresetTestBuilds.and.callFake(
        (req: ResolvePresetTestBuildsRequest) => {
          expect(req.getAssignmentId()).toBe('a-1');
          expect(req.getOsBuild()).toBe('15200215');
          expect(req.getPresetIdsList()).toEqual(['p-cts', 'p-sts']);
          return Promise.resolve(makeResolutionResponse());
        }
      );

      const [first, second] = await Promise.all([
        firstValueFrom(
          service.resolvePresetTestBuilds({
            assignmentId: ' a-1 ',
            presetIds: [' p-sts ', 'p-cts', 'p-sts', ' '],
            osBuild: ' 15200215 ',
          })
        ),
        firstValueFrom(
          service.resolvePresetTestBuilds({
            assignmentId: 'a-1',
            presetIds: ['p-cts', 'p-sts'],
            osBuild: '15200215',
          })
        ),
      ]);

      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
      const [, metadata] =
        rpcClient.resolvePresetTestBuilds.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + RESOLVE_TEST_BUILDS_RPC_TIMEOUT_MS)
      );

      // Mutate every nested structure on `first` and verify cached copy is intact.
      (first[0].defaultBuild as {buildId: string}).buildId = 'mutated';
      (first[0].warnings as string[]).push('mutated');
      if (first[0].input?.kind === 'android_build') {
        (first[0].input.targets as string[]).push('mutated');
        (first[0].input.branchLookupTargets as string[]).push('mutated');
      }
      if (first[1].input?.kind === 'drive_archive') {
        (first[1].input.pinnedVariants[0] as {testBuild: string}).testBuild =
          'mutated';
      }
      first.pop();

      expect(second.length).toBe(2);
      expect(second[0].defaultBuild.buildId).toBe('15300001');
      expect(second[0].warnings).toEqual([]);
      expect(
        second[0].input?.kind === 'android_build' ? second[0].input.targets : []
      ).toEqual(['test_suites_x86_64']);
      expect(
        second[1].input?.kind === 'drive_archive'
          ? second[1].input.pinnedVariants[0].testBuild
          : ''
      ).toBe('drive-1');

      nowMs += SUGGESTIONS_CACHE_TTL_MS - 1;
      await firstValueFrom(
        service.resolvePresetTestBuilds({
          assignmentId: 'a-1',
          presetIds: ['p-cts', 'p-sts'],
          osBuild: '15200215',
        })
      );
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);

      nowMs += 1;
      await firstValueFrom(
        service.resolvePresetTestBuilds({
          assignmentId: 'a-1',
          presetIds: ['p-cts', 'p-sts'],
          osBuild: '15200215',
        })
      );
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(2);
    });

    it('deep-clones alternative inputs and retains target settings', async () => {
      const resolution = new PresetTestBuildResolution()
        .setDriveArchive(new DriveArchiveInput().setDriveType('sts'))
        .setAlternativeInputsList([
          new TestBuildInput().setAndroidBuild(
            new AndroidBuildInput()
              .setTargetsList(['lookup'])
              .setDefaultTarget('target')
              .setTargetSelectable(true)
          ),
        ]);
      rpcClient.resolvePresetTestBuilds.and.resolveTo(
        new ResolvePresetTestBuildsResponse().setItemsList([resolution])
      );
      const params = {assignmentId: 'a-1'};
      const [first] = await firstValueFrom(
        service.resolvePresetTestBuilds(params)
      );
      const [second] = await firstValueFrom(
        service.resolvePresetTestBuilds(params)
      );

      expect(first.alternativeInputs).not.toBe(second.alternativeInputs);
      const a = first.alternativeInputs?.[0];
      const b = second.alternativeInputs?.[0];
      if (a?.kind !== 'android_build' || b?.kind !== 'android_build') {
        return fail('Missing Android alternative');
      }
      expect(a.targets).not.toBe(b.targets);
      expect(a.branchLookupTargets).not.toBe(b.branchLookupTargets);
      expect(b.targets).toEqual(['lookup']);
      expect(b.targetSelectable).toBeTrue();
      expect(b.defaultTarget).toBe('target');
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(1);
    });

    it('does not cache responses with warnings or RPC errors so retries re-fetch', async () => {
      let attempt = 0;
      rpcClient.resolvePresetTestBuilds.and.callFake(() => {
        attempt++;
        if (attempt === 1) {
          return Promise.resolve(
            new ResolvePresetTestBuildsResponse().setItemsList([
              new PresetTestBuildResolution()
                .setPresetId('p-cts')
                .setWarningsList(['GCS pin lookup timed out']),
            ])
          );
        }
        if (attempt === 2) {
          return Promise.reject(new Error('deadline exceeded'));
        }
        return Promise.resolve(
          new ResolvePresetTestBuildsResponse().setItemsList([
            new PresetTestBuildResolution().setPresetId('p-cts'),
          ])
        );
      });

      const warned = await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1'})
      );
      expect(warned[0].warnings).toEqual(['GCS pin lookup timed out']);
      await expectAsync(
        firstValueFrom(service.resolvePresetTestBuilds({assignmentId: 'a-1'}))
      ).toBeRejectedWithError('deadline exceeded');
      const clean = await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1'})
      );
      expect(clean[0].warnings).toEqual([]);
      // Clean response is now cached.
      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1'})
      );
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(3);
    });

    it('isolates cache keys and resets on clearCache()', async () => {
      rpcClient.resolvePresetTestBuilds.and.callFake(() =>
        Promise.resolve(new ResolvePresetTestBuildsResponse())
      );

      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1', osBuild: '1'})
      );
      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1', osBuild: '2'})
      );
      await firstValueFrom(
        service.resolvePresetTestBuilds({
          assignmentId: 'a-1',
          osBuild: '1',
          presetIds: ['p-1'],
        })
      );
      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a\0x', osBuild: 'y'})
      );
      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a', osBuild: 'x\0y'})
      );
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(5);

      service.clearCache();
      await firstValueFrom(
        service.resolvePresetTestBuilds({assignmentId: 'a-1', osBuild: '1'})
      );
      expect(rpcClient.resolvePresetTestBuilds).toHaveBeenCalledTimes(6);
    });
  });

  describe('listDrive', () => {
    it('short-circuits blank drive types without calling the RPC', async () => {
      expect(await firstValueFrom(service.listDrive(''))).toEqual([]);
      expect(await firstValueFrom(service.listDrive('   '))).toEqual([]);
      expect(client.listDrive).not.toHaveBeenCalled();
    });

    it('normalizes driveType, uses 15s deadline, deduplicates/filters files, caches, and clones', async () => {
      client.listDrive.and.callFake((req: ListDriveRequest) => {
        expect(req.getType()).toBe('gts');
        return Promise.resolve(
          new ListDriveResponse().setFilesList([
            new ListDriveResponse.File()
              .setId(' id-1 ')
              .setName(' android-gts-12.zip '),
            new ListDriveResponse.File().setId('').setName('missing-id.zip'),
            new ListDriveResponse.File().setId('id-no-name').setName('   '),
            new ListDriveResponse.File()
              .setId('id-1')
              .setName('duplicate-id.zip'),
            new ListDriveResponse.File()
              .setId('id-2')
              .setName('android-gts-11.zip'),
          ])
        );
      });

      const [first, second] = await Promise.all([
        firstValueFrom(service.listDrive(' GTS ')),
        firstValueFrom(service.listDrive('gts')),
      ]);
      expect(first).toEqual([
        {id: 'id-1', name: 'android-gts-12.zip'},
        {id: 'id-2', name: 'android-gts-11.zip'},
      ]);
      expect(second).toEqual(first);
      expect(client.listDrive).toHaveBeenCalledTimes(1);
      const [, metadata] = client.listDrive.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + SUGGESTIONS_RPC_TIMEOUT_MS)
      );

      // Mutate emitted file and array.
      (first[0] as {name: string}).name = 'mutated';
      first.push({id: 'id-3', name: 'extra.zip'});
      const cached = await firstValueFrom(service.listDrive('gts'));
      expect(cached).toEqual([
        {id: 'id-1', name: 'android-gts-12.zip'},
        {id: 'id-2', name: 'android-gts-11.zip'},
      ]);

      nowMs += SUGGESTIONS_CACHE_TTL_MS;
      await firstValueFrom(service.listDrive('gts'));
      expect(client.listDrive).toHaveBeenCalledTimes(2);
    });

    it('caches empty lists, evicts RPC errors, and clears via clearCache()', async () => {
      let attempt = 0;
      client.listDrive.and.callFake(() => {
        attempt++;
        if (attempt === 1) {
          return Promise.reject(new Error('drive unavailable'));
        }
        return Promise.resolve(new ListDriveResponse());
      });

      await expectAsync(
        firstValueFrom(service.listDrive('sts'))
      ).toBeRejectedWithError('drive unavailable');
      expect(await firstValueFrom(service.listDrive('sts'))).toEqual([]);
      expect(await firstValueFrom(service.listDrive('sts'))).toEqual([]);
      expect(client.listDrive).toHaveBeenCalledTimes(2);

      service.clearCache();
      await firstValueFrom(service.listDrive('sts'));
      expect(client.listDrive).toHaveBeenCalledTimes(3);
    });
  });
});
