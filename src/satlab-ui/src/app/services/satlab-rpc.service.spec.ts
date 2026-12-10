import {TestBed, fakeAsync, tick} from '@angular/core/testing';
import {SatlabRpcService} from './satlab-rpc.service';
import {
  BotInfo,
  Dut,
  ListEnrolledDutsResponse,
  StartDeviceAuthResponse,
  PollDeviceAuthResponse,
  GetCloudConfigurationResponse,
  SetCloudConfigurationResponse,
  TaskBuildLinkResponse,
  RunSuiteResponse,
  RunTestResponse,
  RunTestPlanResponse,
  RunResponse,
} from './satlabrpc_pb';

describe('SatlabRpcService', () => {
  let service: SatlabRpcService;
  let mockClient: any;

  beforeEach(() => {
    mockClient = jasmine.createSpyObj('SatlabRpcServiceClient', [
      'startDeviceAuth',
      'pollDeviceAuth',
      'setCloudConfiguration',
      'getCloudConfiguration',
      'isAuth',
      'taskBuildLink',
      'listEnrolledDuts',
      'run',
      'runSuite',
      'runTest',
      'runTestPlan',
    ]);

    TestBed.configureTestingModule({
      providers: [SatlabRpcService],
    });
    service = TestBed.inject(SatlabRpcService);
    // Inject mockClient into private client field
    (service as any).client = mockClient;
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('Google OAuth Device Flow RPCs', () => {
    it('should call startDeviceAuth and map response fields correctly', fakeAsync(() => {
      const mockResp = new StartDeviceAuthResponse()
        .setDeviceCode('dev-abc')
        .setUserCode('WDJB-MJHT')
        .setVerificationUrl('https://www.google.com/device')
        .setExpiresIn(1800)
        .setInterval(5);

      mockClient.startDeviceAuth.and.returnValue(Promise.resolve(mockResp));

      let result: any = null;
      service.startDeviceAuth().then(res => {
        result = res;
      });
      tick();

      expect(mockClient.startDeviceAuth).toHaveBeenCalled();
      expect(result).toEqual({
        deviceCode: 'dev-abc',
        userCode: 'WDJB-MJHT',
        verificationUrl: 'https://www.google.com/device',
        expiresIn: 1800,
        interval: 5,
      });
    }));

    it('should call pollDeviceAuth and map status and email', fakeAsync(() => {
      const mockResp = new PollDeviceAuthResponse()
        .setStatus(PollDeviceAuthResponse.Status.SUCCESS)
        .setErrorMessage('')
        .setAuthenticatedEmail('partner@example.com');

      mockClient.pollDeviceAuth.and.returnValue(Promise.resolve(mockResp));

      let result: any = null;
      service.pollDeviceAuth('dev-abc').then(res => {
        result = res;
      });
      tick();

      expect(mockClient.pollDeviceAuth).toHaveBeenCalled();
      expect(result).toEqual({
        status: PollDeviceAuthResponse.Status.SUCCESS,
        errorMessage: '',
        authenticatedEmail: 'partner@example.com',
      });
    }));
  });

  describe('Cloud Configuration RPCs', () => {
    it('should set cloud configuration with bucket only (OAuth flow)', fakeAsync(() => {
      const mockResp = new SetCloudConfigurationResponse();
      mockClient.setCloudConfiguration.and.returnValue(Promise.resolve(mockResp));

      service.setCloudConfiguration({bucket: 'partner-bucket'});
      tick();

      expect(mockClient.setCloudConfiguration).toHaveBeenCalled();
    }));

    it('should get cloud configuration and extract OAuth user info if present', fakeAsync(() => {
      const mockResp = new GetCloudConfigurationResponse()
        .setBotoKeyId('')
        .setGcsBucketUrl('partner-bucket')
        .setUserEmail('partner@example.com')
        .setIsUserAuthenticated(true);

      mockClient.getCloudConfiguration.and.returnValue(Promise.resolve(mockResp));

      let result: any = null;
      service.getCloudConfiguration().then(res => {
        result = res;
      });
      tick();

      expect(mockClient.getCloudConfiguration).toHaveBeenCalled();
      expect(result.bucket).toBe('partner-bucket');
      // The whole point of this case: the two OAuth fields have to survive the
      // mapping. Without these the test passed even with the mapping deleted.
      expect(result.userEmail).toBe('partner@example.com');
      expect(result.isUserAuthenticated).toBeTrue();
      // The real secret never leaves the box; the mapping substitutes a
      // placeholder, and the configuration page relies on that.
      expect(result.secret).toBe('secret');
    }));
  });

  describe('taskBuildLink', () => {
    it('maps buildLink and isReady from response', async () => {
      const taskUrl =
        'https://chromeos-swarming.appspot.com/tasklist?f=scheduke-admin-task:dut-123';
      const mockResp = new TaskBuildLinkResponse()
        .setBuildLink('https://ci.chromium.org/p/chromeos/builders/repair/b123')
        .setIsReady(true);

      mockClient.taskBuildLink.and.resolveTo(mockResp);

      const result = await service.taskBuildLink(taskUrl);

      expect(mockClient.taskBuildLink).toHaveBeenCalledTimes(1);
      expect(
        mockClient.taskBuildLink.calls.mostRecent().args[0].getTaskUrl()
      ).toBe(taskUrl);
      expect(result).toEqual({
        buildLink: 'https://ci.chromium.org/p/chromeos/builders/repair/b123',
        isReady: true,
      });
    });
  });

  describe('retry settings forwarding', () => {
    it('forwards retry settings on runSuite, runTest, runTestPlan, and run', async () => {
      mockClient.runSuite.and.resolveTo(
        new RunSuiteResponse().setBuildLink('https://suite')
      );
      mockClient.runTest.and.resolveTo(
        new RunTestResponse().setBuildLink('https://test')
      );
      mockClient.runTestPlan.and.resolveTo(
        new RunTestPlanResponse().setBuildLink('https://plan')
      );
      mockClient.run.and.resolveTo(
        new RunResponse().setLink('https://run')
      );

      await service.runSuite({
        model: 'm',
        board: 'b',
        milestone: '120',
        build: '15000.0.0',
        pool: 'p',
        suite: 'audio',
        tagIncludes: [],
        tagExcludes: [],
        testNameIncludes: [],
        testNameExcludes: [],
        customSettings: {
          cft: true,
          trv2: false,
          uploadToCpcon: false,
          maxRetries: 2,
          retryFailureType: 'provision,infra',
        },
      });
      const suiteReq = mockClient.runSuite.calls.mostRecent().args[0];
      expect(suiteReq.getMaxRetries()).toBe(2);
      expect(suiteReq.getRetryFailureType()).toBe('provision,infra');

      await new Promise<void>(resolve => {
        service
          .runTest({
            model: 'm',
            board: 'b',
            milestone: '120',
            build: '15000.0.0',
            pool: 'p',
            tests: ['tast.example'],
            customSettings: {
              cft: true,
              trv2: false,
              uploadToCpcon: false,
              maxRetries: 1,
              retryFailureType: 'test',
            },
          })
          .subscribe(() => resolve());
      });
      const testReq = mockClient.runTest.calls.mostRecent().args[0];
      expect(testReq.getMaxRetries()).toBe(1);
      expect(testReq.getRetryFailureType()).toBe('test');

      await service.runTestPlan({
        model: 'm',
        board: 'b',
        milestone: '120',
        build: '15000.0.0',
        pool: 'p',
        plan: 'plan_a',
        customSettings: {
          cft: true,
          trv2: false,
          uploadToCpcon: false,
          maxRetries: 0,
          retryFailureType: 'infra',
        },
      });
      const planReq = mockClient.runTestPlan.calls.mostRecent().args[0];
      expect(planReq.getMaxRetries()).toBe(0);
      expect(planReq.getRetryFailureType()).toBe('');

      await service.run({
        os: 'chromeos',
        model: 'm',
        board: 'b',
        milestone: '120',
        build: '15000.0.0',
        pool: 'p',
        run: {kind: 'suite', name: 'faft'},
        tags: {},
        advanceSettings: {
          cft: true,
          maxRetries: 3,
          retryFailureType: 'all',
        },
      });
      const runReq = mockClient.run.calls.mostRecent().args[0];
      expect(runReq.getSettings().getMaxRetries()).toBe(3);
      expect(runReq.getSettings().getRetryFailureType()).toBe('all');
    });
  });

  describe('listEnrolledDUTs isBusy mapping', () => {
    it('sets isBusy from BotInfo.BotState.BUSY independently of task_name', async () => {
      const busyDut = new Dut()
        .setHostname('dut-busy')
        .setState('ready')
        .setBotInfo(
          new BotInfo()
            .setBotState(BotInfo.BotState.BUSY)
            .setTaskName('audit_servo')
        );
      const idleDut = new Dut()
        .setHostname('dut-idle')
        .setState('ready')
        .setBotInfo(new BotInfo().setBotState(BotInfo.BotState.IDLE));
      const noBotDut = new Dut()
        .setHostname('dut-nobot')
        .setState('needs_repair');

      mockClient.listEnrolledDuts.and.resolveTo(
        new ListEnrolledDutsResponse().setDutsList([busyDut, idleDut, noBotDut])
      );

      const duts = await service.listEnrolledDUTs();
      expect(duts.map(d => ({h: d.hostname, s: d.status, b: d.isBusy}))).toEqual(
        [
          {h: 'dut-busy', s: 'audit_servo', b: true},
          {h: 'dut-idle', s: 'ready', b: false},
          {h: 'dut-nobot', s: 'needs_repair', b: false},
        ]
      );
    });
  });
});
