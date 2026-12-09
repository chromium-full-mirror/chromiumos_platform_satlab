import {LayoutModule} from '@angular/cdk/layout';
import {NO_ERRORS_SCHEMA} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import {FormsModule} from '@angular/forms';
import {MatButtonModule} from '@angular/material/button';
import {MatCardModule} from '@angular/material/card';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatListModule} from '@angular/material/list';
import {MatMenuModule} from '@angular/material/menu';
import {MatSidenavModule} from '@angular/material/sidenav';
import {MatTabsModule} from '@angular/material/tabs';
import {MatToolbarModule} from '@angular/material/toolbar';
import {NoopAnimationsModule} from '@angular/platform-browser/animations';
import {RouterTestingModule} from '@angular/router/testing';
import {of} from 'rxjs';
import {SidebarEntry} from '../models/feature';
import {AuthService} from '../services/auth.service';
import {
  FEATURE_FLAGS,
  FeatureFlagsService,
} from '../services/feature-flags.service';
import {NotificationService} from '../services/notification.service';
import {UpdateService} from '../services/update.service';
import {
  AppSidebarComponent,
  filterSidebarEntries,
} from './app-sidebar.component';

describe('AppSidebarComponent', () => {
  let component: AppSidebarComponent;
  let fixture: ComponentFixture<AppSidebarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [AppSidebarComponent],
      imports: [
        FormsModule,
        LayoutModule,
        MatButtonModule,
        MatCardModule,
        MatFormFieldModule,
        MatIconModule,
        MatListModule,
        MatMenuModule,
        MatSidenavModule,
        MatTabsModule,
        MatToolbarModule,
        NoopAnimationsModule,
        RouterTestingModule,
      ],
      providers: [
        {provide: AuthService, useValue: {loginState$: of(true)}},
        {
          provide: UpdateService,
          useValue: {updateState: false, isLoading: false},
        },
        {provide: NotificationService, useValue: {notification$: of([])}},
        {provide: FEATURE_FLAGS, useValue: {dashboard: false}},
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(AppSidebarComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should compile and hide Dashboard when dashboard flag is disabled', () => {
    expect(component).toBeTruthy();
    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('Dashboard');
    expect(text).toContain('Manage DUTs');
  });

  it('shows Dashboard entry when dashboard flag is enabled', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [AppSidebarComponent],
      imports: [
        FormsModule,
        LayoutModule,
        MatButtonModule,
        MatCardModule,
        MatFormFieldModule,
        MatIconModule,
        MatListModule,
        MatMenuModule,
        MatSidenavModule,
        MatTabsModule,
        MatToolbarModule,
        NoopAnimationsModule,
        RouterTestingModule,
      ],
      providers: [
        {provide: AuthService, useValue: {loginState$: of(true)}},
        {
          provide: UpdateService,
          useValue: {updateState: false, isLoading: false},
        },
        {provide: NotificationService, useValue: {notification$: of([])}},
        {provide: FEATURE_FLAGS, useValue: {dashboard: true}},
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    const enabledFixture = TestBed.createComponent(AppSidebarComponent);
    enabledFixture.detectChanges();
    const text =
      (enabledFixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Dashboard');
  });
});

describe('filterSidebarEntries', () => {
  function entry(
    label: string,
    extra: Partial<SidebarEntry> = {}
  ): SidebarEntry {
    return {route: `/${label}`, label, outlined: false, ...extra};
  }

  function labels(entries: readonly SidebarEntry[]): string[] {
    return entries.map(e => e.label);
  }

  function flagsWith(dashboard: boolean): FeatureFlagsService {
    return new FeatureFlagsService({dashboard});
  }

  it('returns an empty list for no entries', () => {
    expect(filterSidebarEntries([], flagsWith(true))).toEqual([]);
  });

  it('keeps entries without a featureFlag regardless of flag state', () => {
    const entries = [entry('a'), entry('b', {disabled: true})];

    expect(labels(filterSidebarEntries(entries, flagsWith(false)))).toEqual([
      'a',
      'b',
    ]);
    expect(labels(filterSidebarEntries(entries, flagsWith(true)))).toEqual([
      'a',
      'b',
    ]);
  });

  it('does not consult the flag service for ungated entries', () => {
    const flags = jasmine.createSpyObj<FeatureFlagsService>('flags', [
      'isEnabled',
    ]);
    filterSidebarEntries(
      [entry('a'), entry('g', {children: [entry('c')]})],
      flags
    );

    expect(flags.isEnabled).not.toHaveBeenCalled();
  });

  it('drops gated top-level entries when the flag is disabled and keeps them when enabled', () => {
    const entries = [entry('gated', {featureFlag: 'dashboard'}), entry('open')];

    expect(labels(filterSidebarEntries(entries, flagsWith(false)))).toEqual([
      'open',
    ]);
    expect(labels(filterSidebarEntries(entries, flagsWith(true)))).toEqual([
      'gated',
      'open',
    ]);
  });

  it('filters nested children and keeps the parent when some child is visible', () => {
    const entries = [
      entry('group', {
        showChildren: true,
        children: [
          entry('gated-child', {featureFlag: 'dashboard'}),
          entry('open-child'),
        ],
      }),
    ];

    const visible = filterSidebarEntries(entries, flagsWith(false));

    expect(labels(visible)).toEqual(['group']);
    expect(labels(visible[0].children)).toEqual(['open-child']);
    expect(visible[0].showChildren).toBeTrue();
  });

  it('prunes a parent group when all of its children are gated off', () => {
    const entries = [
      entry('all-gated', {
        children: [
          entry('c1', {featureFlag: 'dashboard'}),
          entry('c2', {featureFlag: 'dashboard'}),
        ],
      }),
      entry('open'),
    ];

    expect(labels(filterSidebarEntries(entries, flagsWith(false)))).toEqual([
      'open',
    ]);
    const enabled = filterSidebarEntries(entries, flagsWith(true));
    expect(labels(enabled)).toEqual(['all-gated', 'open']);
    expect(labels(enabled[0].children)).toEqual(['c1', 'c2']);
  });

  it('prunes a group with an empty children list', () => {
    const entries = [entry('empty-group', {children: []}), entry('open')];

    expect(labels(filterSidebarEntries(entries, flagsWith(true)))).toEqual([
      'open',
    ]);
  });

  it('drops a gated parent without inspecting its children', () => {
    const entries = [
      entry('gated-group', {
        featureFlag: 'dashboard',
        children: [entry('open-child')],
      }),
    ];

    expect(filterSidebarEntries(entries, flagsWith(false))).toEqual([]);
    expect(labels(filterSidebarEntries(entries, flagsWith(true)))).toEqual([
      'gated-group',
    ]);
  });

  it('recursively prunes deeply nested groups', () => {
    const entries = [
      entry('root', {
        children: [
          entry('mid-gated-only', {
            children: [entry('leaf-gated', {featureFlag: 'dashboard'})],
          }),
          entry('mid-mixed', {
            children: [
              entry('leaf-gated-2', {featureFlag: 'dashboard'}),
              entry('leaf-open'),
            ],
          }),
        ],
      }),
    ];

    const visible = filterSidebarEntries(entries, flagsWith(false));

    expect(labels(visible)).toEqual(['root']);
    expect(labels(visible[0].children)).toEqual(['mid-mixed']);
    expect(labels(visible[0].children[0].children)).toEqual(['leaf-open']);

    const allGated = [
      entry('root', {
        children: [
          entry('mid', {
            children: [entry('leaf', {featureFlag: 'dashboard'})],
          }),
        ],
      }),
    ];
    expect(filterSidebarEntries(allGated, flagsWith(false))).toEqual([]);
  });

  it('returns copies and never mutates the input entries', () => {
    const child = entry('gated-child', {featureFlag: 'dashboard'});
    const openChild = entry('open-child');
    const group = entry('group', {children: [child, openChild]});
    const leaf = entry('leaf');
    const entries: readonly SidebarEntry[] = Object.freeze([group, leaf]);

    const visible = filterSidebarEntries(entries, flagsWith(false));

    expect(visible[0]).not.toBe(group);
    expect(visible[1]).not.toBe(leaf);
    expect(visible[1]).toEqual(leaf);
    expect(group.children).toEqual([child, openChild]);

    visible[0].showChildren = true;
    expect(group.showChildren).toBeUndefined();
  });
});
