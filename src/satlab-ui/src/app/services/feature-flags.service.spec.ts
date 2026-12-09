import {TestBed} from '@angular/core/testing';
import {environment} from '../../environments/environment';
import {FEATURE_FLAGS, FeatureFlagsService} from './feature-flags.service';

describe('FeatureFlagsService', () => {
  it('defaults to environment.features', () => {
    TestBed.configureTestingModule({});
    const service = TestBed.inject(FeatureFlagsService);

    expect(service.isEnabled('dashboard')).toBe(environment.features.dashboard);
  });

  it('returns true when a flag is enabled via FEATURE_FLAGS', () => {
    TestBed.configureTestingModule({
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });
    const service = TestBed.inject(FeatureFlagsService);

    expect(service.isEnabled('dashboard')).toBeTrue();
  });

  it('returns false when a flag is disabled via FEATURE_FLAGS', () => {
    TestBed.configureTestingModule({
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: false}}],
    });
    const service = TestBed.inject(FeatureFlagsService);

    expect(service.isEnabled('dashboard')).toBeFalse();
  });

  describe('tolerates a missing or partial flag map', () => {
    const cases: ReadonlyArray<{name: string; value: unknown}> = [
      {name: 'undefined', value: undefined},
      {name: 'null', value: null},
      {name: 'an empty object (missing key)', value: {}},
    ];

    for (const {name, value} of cases) {
      it(`returns false without throwing when FEATURE_FLAGS is ${name}`, () => {
        TestBed.configureTestingModule({
          providers: [{provide: FEATURE_FLAGS, useValue: value}],
        });
        const service = TestBed.inject(FeatureFlagsService);

        let result: boolean | undefined;
        expect(() => {
          result = service.isEnabled('dashboard');
        }).not.toThrow();
        expect(result).toBeFalse();
      });
    }

    it('coerces truthy non-boolean flag values to a strict boolean', () => {
      const service = new FeatureFlagsService({
        dashboard: 1 as unknown as boolean,
      });

      expect(service.isEnabled('dashboard')).toBeTrue();
    });
  });
});
