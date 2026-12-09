import {Inject, Injectable, InjectionToken} from '@angular/core';
import {environment} from '../../environments/environment';
import {FeatureFlagKey, FeatureFlags} from '../../environments/feature-flags';

/**
 * Injection token providing the active feature flag values.
 * Defaults to the compile-time environment configuration and can be overridden
 * in tests or future runtime-config providers without changing callers.
 */
export const FEATURE_FLAGS = new InjectionToken<FeatureFlags>('FEATURE_FLAGS', {
  providedIn: 'root',
  factory: () => environment.features,
});

/**
 * Single point of truth for querying Satlab UI feature flags.
 *
 * Tolerates a missing or partial flag map (e.g. an older gitignored
 * `environment.local.ts` written before `features` existed): unknown or
 * missing flags are treated as disabled instead of throwing.
 */
@Injectable({
  providedIn: 'root',
})
export class FeatureFlagsService {
  constructor(
    @Inject(FEATURE_FLAGS)
    private readonly flags: Partial<FeatureFlags> | null | undefined
  ) {}

  isEnabled(flag: FeatureFlagKey): boolean {
    return Boolean(this.flags?.[flag]);
  }
}
