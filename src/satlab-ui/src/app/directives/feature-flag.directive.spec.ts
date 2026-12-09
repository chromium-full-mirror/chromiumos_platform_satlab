import {Component, TemplateRef, ViewChild, signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FeatureFlagKey} from '../../environments/feature-flags';
import {
  FEATURE_FLAGS,
  FeatureFlagsService,
} from '../services/feature-flags.service';
import {FeatureFlagDirective} from './feature-flag.directive';

@Component({
  standalone: true,
  imports: [FeatureFlagDirective],
  template: `
    <div id="gated" *appFeatureFlag="'dashboard'">Dashboard Enabled</div>
    <div id="with-else" *appFeatureFlag="'dashboard'; else disabledTpl">
      Enabled Branch
    </div>
    <ng-template #disabledTpl>
      <span id="fallback">Disabled Branch</span>
    </ng-template>
  `,
})
class HostComponent {}

@Component({
  selector: 'app-else-probe',
  standalone: true,
  template: '<span id="else-probe">Else Probe</span>',
})
class ElseProbeComponent {
  static createdCount = 0;

  constructor() {
    ElseProbeComponent.createdCount++;
  }
}

@Component({
  standalone: true,
  imports: [FeatureFlagDirective, ElseProbeComponent],
  template: `
    <ng-template [appFeatureFlagElse]="probeTpl" [appFeatureFlag]="'dashboard'">
      <div id="reversed-order">Enabled</div>
    </ng-template>
    <ng-template #probeTpl>
      <app-else-probe></app-else-probe>
    </ng-template>
  `,
})
class ReversedBindingHostComponent {}

describe('FeatureFlagDirective', () => {
  it('renders host template when feature flag is enabled', () => {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#gated')?.textContent?.trim()).toBe(
      'Dashboard Enabled'
    );
    expect(el.querySelector('#with-else')?.textContent?.trim()).toBe(
      'Enabled Branch'
    );
    expect(el.querySelector('#fallback')).toBeNull();
  });

  it('hides host template and renders else template when flag is disabled', () => {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: false}}],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#gated')).toBeNull();
    expect(el.querySelector('#with-else')).toBeNull();
    expect(el.querySelector('#fallback')?.textContent?.trim()).toBe(
      'Disabled Branch'
    );
  });

  it('does not create duplicate views across repeated change detection', () => {
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });

    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('#gated').length).toBe(1);
    expect(el.querySelectorAll('#with-else').length).toBe(1);
  });

  it('does not transiently instantiate the else template when appFeatureFlagElse is bound first', () => {
    ElseProbeComponent.createdCount = 0;
    TestBed.configureTestingModule({
      imports: [ReversedBindingHostComponent],
      providers: [{provide: FEATURE_FLAGS, useValue: {dashboard: true}}],
    });

    const fixture = TestBed.createComponent(ReversedBindingHostComponent);
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('#reversed-order')?.textContent?.trim()).toBe(
      'Enabled'
    );
    expect(el.querySelector('#else-probe')).toBeNull();
    expect(ElseProbeComponent.createdCount).toBe(0);
  });
});

@Component({
  standalone: true,
  imports: [FeatureFlagDirective],
  template: `
    <div id="dyn" *appFeatureFlag="flag(); else elseTpl">Dynamic</div>
    <div id="dyn-no-else" *appFeatureFlag="flag()">No Else</div>
    <ng-template #fallbackTpl>
      <span id="dyn-fallback">Fallback</span>
    </ng-template>
  `,
})
class DynamicHostComponent {
  // Signals so updates are picked up regardless of the default change
  // detection strategy.
  readonly flag = signal<FeatureFlagKey | undefined>('dashboard');
  readonly useElse = signal(true);

  @ViewChild('fallbackTpl', {static: true})
  fallbackTpl!: TemplateRef<unknown>;

  get elseTpl(): TemplateRef<unknown> | null {
    return this.useElse() ? this.fallbackTpl : null;
  }
}

describe('FeatureFlagDirective (dynamic inputs)', () => {
  let enabled: boolean;
  let isEnabledSpy: jasmine.Spy<(flag: FeatureFlagKey) => boolean>;
  let fixture: ComponentFixture<DynamicHostComponent>;
  let host: DynamicHostComponent;

  function count(selector: string): number {
    return (fixture.nativeElement as HTMLElement).querySelectorAll(selector)
      .length;
  }

  function expectRendered(dyn: number, noElse: number, fallback: number) {
    expect(count('#dyn')).withContext('#dyn').toBe(dyn);
    expect(count('#dyn-no-else')).withContext('#dyn-no-else').toBe(noElse);
    expect(count('#dyn-fallback')).withContext('#dyn-fallback').toBe(fallback);
  }

  function create(
    initial: {flag?: FeatureFlagKey | undefined; useElse?: boolean} = {}
  ): void {
    fixture = TestBed.createComponent(DynamicHostComponent);
    host = fixture.componentInstance;
    if ('flag' in initial) {
      host.flag.set(initial.flag);
    }
    if ('useElse' in initial) {
      host.useElse.set(initial.useElse);
    }
    fixture.detectChanges();
  }

  beforeEach(() => {
    enabled = true;
    isEnabledSpy = jasmine
      .createSpy<(flag: FeatureFlagKey) => boolean>('isEnabled')
      .and.callFake(() => enabled);
    TestBed.configureTestingModule({
      imports: [DynamicHostComponent],
      providers: [
        {
          provide: FeatureFlagsService,
          useValue: {isEnabled: isEnabledSpy} as Partial<FeatureFlagsService>,
        },
      ],
    });
  });

  it('toggles between main and else views enabled -> disabled -> enabled', () => {
    create();
    expectRendered(1, 1, 0);
    expect(isEnabledSpy).toHaveBeenCalledWith('dashboard');

    enabled = false;
    host.flag.set(undefined);
    fixture.detectChanges();
    expectRendered(0, 0, 1);

    enabled = true;
    host.flag.set('dashboard');
    fixture.detectChanges();
    expectRendered(1, 1, 0);

    enabled = false;
    host.flag.set(undefined);
    fixture.detectChanges();
    host.flag.set('dashboard');
    fixture.detectChanges();
    expectRendered(0, 0, 1);
  });

  it('re-evaluates the service when the flag input changes', () => {
    enabled = false;
    create();
    expectRendered(0, 0, 1);

    enabled = true;
    host.flag.set(undefined);
    fixture.detectChanges();
    host.flag.set('dashboard');
    fixture.detectChanges();
    expectRendered(1, 1, 0);
  });

  it('never consults the service and renders the else view for an undefined flag', () => {
    create({flag: undefined});

    expect(isEnabledSpy).not.toHaveBeenCalled();
    expectRendered(0, 0, 1);
  });

  it('renders nothing when disabled and the else template is null', () => {
    enabled = false;
    create({useElse: false});
    expectRendered(0, 0, 0);
  });

  it('swaps the else template in and out while disabled', () => {
    enabled = false;
    create();
    expectRendered(0, 0, 1);

    host.useElse.set(false);
    fixture.detectChanges();
    expectRendered(0, 0, 0);

    host.useElse.set(true);
    fixture.detectChanges();
    expectRendered(0, 0, 1);
  });

  it('keeps the main view when the else template changes while enabled', () => {
    create();
    const mainEl = (fixture.nativeElement as HTMLElement).querySelector('#dyn');

    host.useElse.set(false);
    fixture.detectChanges();
    host.useElse.set(true);
    fixture.detectChanges();

    expectRendered(1, 1, 0);
    expect((fixture.nativeElement as HTMLElement).querySelector('#dyn')).toBe(
      mainEl
    );
  });

  it('does not duplicate views across repeated change detection and toggles', () => {
    create();
    for (let i = 0; i < 3; i++) {
      enabled = !enabled;
      host.flag.set(undefined);
      fixture.detectChanges();
      host.flag.set('dashboard');
      fixture.detectChanges();
      fixture.detectChanges();
    }
    // Three toggles starting from enabled leave the flag disabled.
    expectRendered(0, 0, 1);

    enabled = true;
    host.flag.set(undefined);
    fixture.detectChanges();
    host.flag.set('dashboard');
    fixture.detectChanges();
    fixture.detectChanges();
    expectRendered(1, 1, 0);
  });
});

describe('FeatureFlagDirective with a mutable FEATURE_FLAGS map', () => {
  it('reflects the provided flag value when the flag input is re-bound', () => {
    const flags: {dashboard: boolean} = {dashboard: true};
    TestBed.configureTestingModule({
      imports: [DynamicHostComponent],
      providers: [{provide: FEATURE_FLAGS, useValue: flags}],
    });
    const fixture = TestBed.createComponent(DynamicHostComponent);
    const host = fixture.componentInstance;
    const el: HTMLElement = fixture.nativeElement;
    fixture.detectChanges();
    expect(el.querySelectorAll('#dyn').length).toBe(1);

    flags.dashboard = false;
    host.flag.set(undefined);
    fixture.detectChanges();
    host.flag.set('dashboard');
    fixture.detectChanges();
    expect(el.querySelectorAll('#dyn').length).toBe(0);
    expect(el.querySelectorAll('#dyn-no-else').length).toBe(0);
    expect(el.querySelectorAll('#dyn-fallback').length).toBe(1);

    flags.dashboard = true;
    host.flag.set(undefined);
    fixture.detectChanges();
    host.flag.set('dashboard');
    fixture.detectChanges();
    expect(el.querySelectorAll('#dyn').length).toBe(1);
    expect(el.querySelectorAll('#dyn-no-else').length).toBe(1);
    expect(el.querySelectorAll('#dyn-fallback').length).toBe(0);
  });
});
