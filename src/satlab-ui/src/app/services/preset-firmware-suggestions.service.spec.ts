import {TestBed} from '@angular/core/testing';
import {firstValueFrom} from 'rxjs';
import {
  FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS,
  normalizeFirmwareMilestones,
  normalizeFirmwareVersions,
  PresetFirmwareSuggestionsService,
} from './preset-firmware-suggestions.service';
import {
  BuildItem,
  ListBuildVersionsRequest,
  ListBuildVersionsResponse,
  ListMilestonesRequest,
  ListMilestonesResponse,
} from './satlabrpc_pb';
import {
  MAX_SUGGESTIONS_CACHE_ENTRIES,
  SUGGESTIONS_CACHE_TTL_MS,
} from './suggestions-ttl-cache';

interface IFirmwareSuggestionsClient {
  listMilestones: jasmine.Spy;
  listBuildVersions: jasmine.Spy;
}

function buildItem(
  value: string,
  status: BuildItem.BuildStatus = BuildItem.BuildStatus.BUILD_STATUS_PASS
): BuildItem {
  return new BuildItem().setValue(value).setStatus(status);
}

function buildItems(values: readonly string[]): BuildItem[] {
  return values.map(v => buildItem(v));
}

describe('PresetFirmwareSuggestionsService', () => {
  const BASE_NOW_MS = 1_700_000_000_000;
  let service: PresetFirmwareSuggestionsService;
  let client: IFirmwareSuggestionsClient;
  let nowMs: number;

  beforeEach(() => {
    nowMs = BASE_NOW_MS;
    spyOn(Date, 'now').and.callFake(() => nowMs);
    TestBed.configureTestingModule({});
    service = TestBed.inject(PresetFirmwareSuggestionsService);
    const rawClient = (
      service as unknown as {client: IFirmwareSuggestionsClient}
    ).client;
    client = {
      listMilestones: spyOn(rawClient, 'listMilestones'),
      listBuildVersions: spyOn(rawClient, 'listBuildVersions'),
    };
  });

  describe('normalizers', () => {
    it('keeps only numeric int32 milestones, deduplicated in server order', () => {
      expect(
        normalizeFirmwareMilestones([
          ' 135 ',
          '134',
          '135',
          'R134',
          '',
          'abc',
          '-1',
          '133',
          '999999999999',
        ])
      ).toEqual(['135', '134', '133']);
    });

    it('keeps only bare major.minor.patch versions, deduplicated in server order', () => {
      expect(
        normalizeFirmwareVersions([
          ' 15217.500.0 ',
          'Google_Brya.15217.400.0',
          '15217.450.0',
          '15217.500.0',
          '15217.450',
          '15217.450.0.1',
          '15217.450.x',
          '',
          '15217.300.12',
        ])
      ).toEqual(['15217.500.0', '15217.450.0', '15217.300.12']);
    });
  });

  describe('listFirmwareMilestones', () => {
    it('short-circuits blank board or model without calling the RPC', async () => {
      expect(
        await firstValueFrom(service.listFirmwareMilestones('', 'vell'))
      ).toEqual([]);
      expect(
        await firstValueFrom(service.listFirmwareMilestones('brya', '   '))
      ).toEqual([]);
      expect(client.listMilestones).not.toHaveBeenCalled();
    });

    it('sends filter_type=all with 30s deadline, filters, caches, clones, and expires after TTL', async () => {
      client.listMilestones.and.callFake((req: ListMilestonesRequest) => {
        expect(req.getBoard()).toBe('brya');
        expect(req.getModel()).toBe('vell');
        expect(req.getFilterType()).toBe('all');
        return Promise.resolve(
          new ListMilestonesResponse().setMilestonesList(
            buildItems([' 135 ', 'bad', '134', '135', '133'])
          )
        );
      });

      const [first, second] = await Promise.all([
        firstValueFrom(service.listFirmwareMilestones(' brya ', ' vell ')),
        firstValueFrom(service.listFirmwareMilestones('brya', 'vell')),
      ]);
      expect(first).toEqual(['135', '134', '133']);
      expect(second).toEqual(['135', '134', '133']);
      expect(client.listMilestones).toHaveBeenCalledTimes(1);

      const [, metadata] = client.listMilestones.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS)
      );

      // Mutating returned array does not corrupt the cache.
      first.push('999');
      nowMs += SUGGESTIONS_CACHE_TTL_MS - 1;
      expect(
        await firstValueFrom(service.listFirmwareMilestones('brya', 'vell'))
      ).toEqual(['135', '134', '133']);
      expect(client.listMilestones).toHaveBeenCalledTimes(1);

      // Expired at TTL boundary: re-fetches.
      nowMs += 1;
      await firstValueFrom(service.listFirmwareMilestones('brya', 'vell'));
      expect(client.listMilestones).toHaveBeenCalledTimes(2);
    });

    it('caches empty milestone lists but never caches RPC errors', async () => {
      client.listMilestones.and.resolveTo(
        new ListMilestonesResponse().setMilestonesList([])
      );
      expect(
        await firstValueFrom(service.listFirmwareMilestones('brya', 'vell'))
      ).toEqual([]);
      expect(
        await firstValueFrom(service.listFirmwareMilestones('brya', 'vell'))
      ).toEqual([]);
      expect(client.listMilestones).toHaveBeenCalledTimes(1);

      let attempt = 0;
      client.listMilestones.and.callFake(() => {
        attempt++;
        if (attempt === 1) {
          return Promise.reject(new Error('creds missing'));
        }
        return Promise.resolve(
          new ListMilestonesResponse().setMilestonesList(buildItems(['136']))
        );
      });

      await expectAsync(
        firstValueFrom(service.listFirmwareMilestones('nissa', 'nivviks'))
      ).toBeRejectedWithError('creds missing');
      expect(
        await firstValueFrom(service.listFirmwareMilestones('nissa', 'nivviks'))
      ).toEqual(['136']);
      expect(client.listMilestones).toHaveBeenCalledTimes(3);
    });
  });

  describe('listFirmwareVersions', () => {
    it('short-circuits blank board, model, or non-numeric / overflowing milestone', async () => {
      expect(
        await firstValueFrom(service.listFirmwareVersions('', 'vell', '135'))
      ).toEqual([]);
      expect(
        await firstValueFrom(service.listFirmwareVersions('brya', '', '135'))
      ).toEqual([]);
      expect(
        await firstValueFrom(service.listFirmwareVersions('brya', 'vell', ''))
      ).toEqual([]);
      expect(
        await firstValueFrom(
          service.listFirmwareVersions('brya', 'vell', 'R135')
        )
      ).toEqual([]);
      expect(
        await firstValueFrom(
          service.listFirmwareVersions('brya', 'vell', '999999999999')
        )
      ).toEqual([]);
      expect(client.listBuildVersions).not.toHaveBeenCalled();
    });

    it('sends numeric milestone + filter_type=all with 30s deadline, filters, caches, and clones', async () => {
      client.listBuildVersions.and.callFake((req: ListBuildVersionsRequest) => {
        expect(req.getBoard()).toBe('brya');
        expect(req.getModel()).toBe('vell');
        expect(req.getMilestone()).toBe(135);
        expect(req.getFilterType()).toBe('all');
        return Promise.resolve(
          new ListBuildVersionsResponse().setBuildVersionsList(
            buildItems([
              ' 15217.500.0 ',
              'Google_Brya.15217.400.0',
              '15217.499.0',
              '15217.500.0',
            ])
          )
        );
      });

      const first = await firstValueFrom(
        service.listFirmwareVersions(' brya ', ' vell ', ' 135 ')
      );
      expect(first).toEqual(['15217.500.0', '15217.499.0']);
      first.push('mutated');

      const second = await firstValueFrom(
        service.listFirmwareVersions('brya', 'vell', '135')
      );
      expect(second).toEqual(['15217.500.0', '15217.499.0']);
      expect(client.listBuildVersions).toHaveBeenCalledTimes(1);

      const [, metadata] = client.listBuildVersions.calls.mostRecent().args;
      expect(metadata.deadline).toBe(
        String(BASE_NOW_MS + FIRMWARE_SUGGESTIONS_RPC_TIMEOUT_MS)
      );

      service.clearCache();
      await firstValueFrom(service.listFirmwareVersions('brya', 'vell', '135'));
      expect(client.listBuildVersions).toHaveBeenCalledTimes(2);
    });

    it('excludes FAIL, RUNNING, ABORTED, and unknown-status firmware builds', async () => {
      client.listBuildVersions.and.resolveTo(
        new ListBuildVersionsResponse().setBuildVersionsList([
          buildItem('15217.505.0', BuildItem.BuildStatus.BUILD_STATUS_PASS),
          buildItem('15217.504.0', BuildItem.BuildStatus.BUILD_STATUS_FAIL),
          buildItem('15217.503.0', BuildItem.BuildStatus.BUILD_STATUS_RUNNING),
          buildItem('15217.502.0', BuildItem.BuildStatus.BUILD_STATUS_ABORTED),
          buildItem('15217.501.0', 99 as BuildItem.BuildStatus),
          buildItem('15217.500.0', BuildItem.BuildStatus.BUILD_STATUS_PASS),
        ])
      );

      expect(
        await firstValueFrom(
          service.listFirmwareVersions('brya', 'vell', '135')
        )
      ).toEqual(['15217.505.0', '15217.500.0']);
    });

    it('evicts failed version lookups so retries succeed and bounds cache entries', async () => {
      let failedOnce = false;
      client.listBuildVersions.and.callFake((req: ListBuildVersionsRequest) => {
        if (!failedOnce) {
          failedOnce = true;
          return Promise.reject(new Error('timeout'));
        }
        return Promise.resolve(
          new ListBuildVersionsResponse().setBuildVersionsList(
            buildItems([`15217.${req.getMilestone()}.0`])
          )
        );
      });

      await expectAsync(
        firstValueFrom(service.listFirmwareVersions('brya', 'vell', '100'))
      ).toBeRejectedWithError('timeout');
      expect(
        await firstValueFrom(
          service.listFirmwareVersions('brya', 'vell', '100')
        )
      ).toEqual(['15217.100.0']);

      for (let i = 1; i <= MAX_SUGGESTIONS_CACHE_ENTRIES; i++) {
        await firstValueFrom(
          service.listFirmwareVersions('brya', 'vell', String(100 + i))
        );
      }
      const callsBefore = client.listBuildVersions.calls.count();
      // Milestone 100 was evicted when cache reached MAX_SUGGESTIONS_CACHE_ENTRIES.
      await firstValueFrom(service.listFirmwareVersions('brya', 'vell', '100'));
      expect(client.listBuildVersions.calls.count()).toBe(callsBefore + 1);
    });
  });
});
