import {IDims} from '../models/dims';
import {
  ICustomSettings,
  ALTestingBasicFields,
  normalizeMaxRetries,
} from '../models/run_suite_fields';
import {getRPCHost} from '../utils/misc';
import {SatlabRpcServiceClient} from './SatlabrpcServiceClientPb';
import {
  AdvancedSettings,
  Dim,
  PrefetchArtifactsRequest,
  PrefetchArtifactsResponse,
  RunRequest,
} from './satlabrpc_pb';
import {Injectable} from '@angular/core';
import * as grpcWeb from 'grpc-web';
import {from, Observable} from 'rxjs';

export type PrefetchArtifactsParams = {
  build?: string;
  target?: string;
  useSignedImage?: boolean;
  useFastboot?: boolean;
  testBuild?: string;
  testTarget?: string;
  testType?: string;
  testplan?: string;
  tagIncludes?: string[];
  testNameIncludes?: string[];
};

export type PrefetchProgress = {
  fileName: string;
  stage: PrefetchArtifactsResponse.Stage;
  percent: number;
  bytesDone: number;
  bytesTotal: number;
  message: string;
  artifactIndex: number;
  artifactCount: number;
};

export type Suite = {
  kind: 'suite';
  name: string;
};

export type Test = {
  kind: 'test';
  name: string;
  args?: string;
};

export type Testplan = {
  kind: 'testplan';
  name: string;
};

export type Tags =
  | 'tagsToInclude'
  | 'tagsToExclude'
  | 'testNamesInclude'
  | 'testNamesExclude';
type CommonFields = {
  board: string;
  build: string;
  run: Suite | Test | Testplan;
  pool: string;
  dims?: IDims;
  tags?: Partial<Record<Tags, string[]>>;
  advanceSettings: ICustomSettings;
};

export type RunChromeOSRequest = {
  os: 'chromeos';
  model: string;
  milestone: string;
} & CommonFields;

export type RunAndroidOSRequest = {
  os: 'android';
  model?: string;
  target: string;
  skipProvisioning?: boolean;
  testOptions: ALTestingBasicFields;
} & CommonFields;

@Injectable({
  providedIn: 'root',
})
export class RunService {
  private client: SatlabRpcServiceClient;

  constructor() {
    this.client = new SatlabRpcServiceClient(getRPCHost());
  }

  /**
   * run is a function to trigger a job by given model, board, milestone, build version, pool, suite,
   * and additional tags if needed.
   * @param params an object contains the required information
   */
  public run(params: RunChromeOSRequest | RunAndroidOSRequest) {
    const settings = new AdvancedSettings();
    settings.setCft(params.advanceSettings.cft ?? false);
    settings.setTrv2(params.advanceSettings.trv2 ?? false);
    settings.setUploadToCpcon(params.advanceSettings.uploadToCpcon ?? false);
    settings.setMaxInShard(params.advanceSettings.maxInShard ?? 0);
    settings.setTestRunnerTimeout(params.advanceSettings.trTimeout ?? 0);
    settings.setStaticShard(params.advanceSettings.nShards ?? 0);
    // UI shows CTP timeout in hours, but RPC expects minutes.
    settings.setCtpTimeout(
      params.advanceSettings.ctpTimeout
        ? params.advanceSettings.ctpTimeout * 60
        : 0
    );
    settings.setUseSignedImage(params.advanceSettings.useSignedImage ?? false);
    settings.setUseTestRamdisk(params.advanceSettings.useTestRamdisk ?? false);
    settings.setUseSatlabCache(params.advanceSettings.useSatlabCache ?? false);
    settings.setPrimaryAbiOnly(params.advanceSettings.primaryAbiOnly ?? true);
    const maxRetries = normalizeMaxRetries(params.advanceSettings.maxRetries);
    settings.setMaxRetries(maxRetries);
    settings.setRetryFailureType(
      maxRetries > 0 ? params.advanceSettings.retryFailureType ?? '' : ''
    );

    const servoRequired =
      (params.advanceSettings?.servoRequired as boolean) ?? false;

    const req = new RunRequest()
      .setOs(params.os)
      .setModel(params.model)
      .setBoard(params.board)
      .setPool(params.pool)
      .setDimsList(toDims(servoRequired, params.dims))
      .setTagIncludesList(params.tags.tagsToInclude)
      .setTagExcludesList(params.tags.tagsToExclude)
      .setTestNameIncludesList(params.tags.testNamesInclude)
      .setTestNameExcludesList(params.tags.testNamesExclude)
      .setSettings(settings);

    if (params.os === 'chromeos') {
      req.setModel(params.model).setMilestone(params.milestone);
    } else {
      req.setTarget(params.target ?? '');
      const testOption = params.testOptions;
      const drive = new RunRequest.Drive();
      const testBuild = new RunRequest.Build();
      if (testOption.mode === 'ANDROID_BUILD') {
        testBuild.setBranch(testOption.buildValues.branch ?? '');
        testBuild.setTarget(testOption.buildValues.target ?? '');
        testBuild.setId(testOption.buildValues.build ?? '');
        req.setAndroidTestBuild(testBuild);
      } else {
        drive.setId(testOption.zipFileId ?? '');
        req.setDrive(drive);
      }
      if (!params.skipProvisioning) {
        req.setBuild(params.build);
      } else {
        req.setSkipProvisioning(true);
        req.setBuild(
          testBuild.getId() === '' ? drive.getId() : testBuild.getId()
        );
      }
    }

    switch (params.run.kind) {
      case 'suite': {
        const suite = new RunRequest.Suite();
        suite.setName(params.run.name);
        req.setSuite(suite);
        break;
      }
      case 'test': {
        const test = new RunRequest.Test();
        test.setName(params.run.name);
        test.setArgs((params.run as Test).args);
        req.setTest(test);
        break;
      }
      case 'testplan': {
        const testplan = new RunRequest.Testplan();
        testplan.setName(params.run.name);
        req.setPlan(testplan);
        break;
      }
    }

    return from(
      this.client.run(req, {}).then(resp => {
        return resp.getLink();
      })
    );
  }

  /**
   * prefetchArtifacts streams progress updates while the backend downloads
   * the Desktop OS image and/or xTS suite into the local Satlab nginx cache.
   */
  public prefetchArtifacts(
    params: PrefetchArtifactsParams
  ): Observable<PrefetchProgress> {
    return new Observable<PrefetchProgress>(subscriber => {
      const req = new PrefetchArtifactsRequest()
        .setBuild(params.build ?? '')
        .setTarget(params.target ?? '')
        .setUseSignedImage(params.useSignedImage ?? false)
        .setUseFastboot(params.useFastboot ?? false)
        .setTestBuild(params.testBuild ?? '')
        .setTestTarget(params.testTarget ?? '')
        .setTestType(params.testType ?? '')
        .setTestplan(params.testplan ?? '')
        .setTagIncludesList(params.tagIncludes ?? [])
        .setTestNameIncludesList(params.testNameIncludes ?? []);

      const stream = this.client.prefetchArtifacts(
        req,
        {}
      ) as unknown as grpcWeb.ClientReadableStream<PrefetchArtifactsResponse>;

      let finished = false;
      stream.on('data', (resp: PrefetchArtifactsResponse) => {
        subscriber.next({
          fileName: resp.getFileName(),
          stage: resp.getStage(),
          percent: resp.getPercent(),
          bytesDone: resp.getBytesDone(),
          bytesTotal: resp.getBytesTotal(),
          message: resp.getMessage(),
          artifactIndex: resp.getArtifactIndex(),
          artifactCount: resp.getArtifactCount(),
        });
      });
      stream.on('error', (err: unknown) => {
        finished = true;
        subscriber.error(err);
      });
      stream.on('end', () => {
        finished = true;
        subscriber.complete();
      });

      return () => {
        if (!finished) {
          stream.cancel();
        }
      };
    });
  }
}

function toDims(servoRequired: boolean, input?: IDims) {
  const values = {...input};

  if (servoRequired) {
    values['label-servo_state'] = 'WORKING';
  }

  return Object.entries(values).map(([k, v]) => {
    return new Dim().setKey(k).setValue(v);
  });
}
