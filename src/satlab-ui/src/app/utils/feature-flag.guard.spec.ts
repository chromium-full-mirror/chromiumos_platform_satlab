import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {
  PartialMatchRouteSnapshot,
  Route,
  Router,
  UrlSegment,
} from '@angular/router';
import {RouterTestingModule} from '@angular/router/testing';
import {FEATURE_FLAGS} from '../services/feature-flags.service';
import {featureFlagGuard} from './feature-flag.guard';

@Component({template: '<p>Dashboard Stub</p>', standalone: true})
class DashboardStubComponent {}

@Component({template: '<p>Fallback Stub</p>', standalone: true})
class FallbackStubComponent {}

describe('featureFlagGuard', () => {
  const dummyRoute: Route = {path: 'dashboard'};
  const dummySegments: UrlSegment[] = [new UrlSegment('dashboard', {})];
  const dummySnapshot = {} as PartialMatchRouteSnapshot;

  it('returns true when the flag is enabled', () => {
    TestBed.configureTestingModule({
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });

    const guard = featureFlagGuard('dashboard');
    const result = TestBed.runInInjectionContext(() =>
      guard(dummyRoute, dummySegments, dummySnapshot)
    );
    expect(result).toBeTrue();
  });

  it('returns false when the flag is disabled', () => {
    TestBed.configureTestingModule({
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: false}}],
    });

    const guard = featureFlagGuard('dashboard');
    const result = TestBed.runInInjectionContext(() =>
      guard(dummyRoute, dummySegments, dummySnapshot)
    );
    expect(result).toBeFalse();
  });

  it('allows matching the guarded route when enabled', async () => {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule.withRoutes([
          {
            path: 'dashboard',
            component: DashboardStubComponent,
            canMatch: [featureFlagGuard('dashboard')],
          },
          {path: '**', component: FallbackStubComponent},
        ]),
      ],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/dashboard');

    const root = router.routerState.snapshot.root.firstChild;
    expect(root?.component).toBe(DashboardStubComponent);
  });

  it('falls through to fallback route when disabled', async () => {
    TestBed.configureTestingModule({
      imports: [
        RouterTestingModule.withRoutes([
          {
            path: 'dashboard',
            component: DashboardStubComponent,
            canMatch: [featureFlagGuard('dashboard')],
          },
          {path: '**', component: FallbackStubComponent},
        ]),
      ],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: false}}],
    });

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/dashboard');

    const root = router.routerState.snapshot.root.firstChild;
    expect(root?.component).toBe(FallbackStubComponent);
  });
});
