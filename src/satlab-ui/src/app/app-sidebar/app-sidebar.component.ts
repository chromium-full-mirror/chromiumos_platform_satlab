import {SidebarEntry} from '../models/feature';
import {INotification} from '../models/notification';
import {AuthService} from '../services/auth.service';
import {FeatureFlagsService} from '../services/feature-flags.service';
import {NotificationService} from '../services/notification.service';
import {UpdateService} from '../services/update.service';
import {Component, ChangeDetectionStrategy} from '@angular/core';

/**
 * Filters sidebar entries and nested children according to enabled feature
 * flags. Parent groups whose children are all disabled are also omitted.
 */
export function filterSidebarEntries(
  entries: readonly SidebarEntry[],
  featureFlags: FeatureFlagsService
): SidebarEntry[] {
  const result: SidebarEntry[] = [];
  for (const entry of entries) {
    if (entry.featureFlag && !featureFlags.isEnabled(entry.featureFlag)) {
      continue;
    }
    if (entry.children) {
      const visibleChildren = filterSidebarEntries(
        entry.children,
        featureFlags
      );
      if (visibleChildren.length === 0) {
        continue;
      }
      result.push({...entry, children: visibleChildren});
    } else {
      result.push({...entry});
    }
  }
  return result;
}

@Component({
  selector: 'app-sidebar',
  templateUrl: './app-sidebar.component.html',
  styleUrls: ['./app-sidebar.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class AppSidebarComponent {
  private readonly allNavTabs: readonly SidebarEntry[] = [
    {
      route: '/dashboard',
      label: 'Dashboard',
      icon: 'dashboard',
      outlined: false,
      featureFlag: 'dashboard',
    },
    {
      route: '/manage_duts',
      label: 'Manage DUTs',
      icon: 'devices',
      outlined: false,
    },
    {
      route: 'view_jobs',
      label: 'View Jobs',
      icon: 'visibility',
      outlined: false,
    },
    {
      route: '',
      label: 'ChromeOS',
      icon: 'laptop_chromebook',
      outlined: false,
      children: [
        {
          route: '/run_tests/chromeos',
          label: 'Run Tests',
          icon: 'play_arrow',
          outlined: false,
        },
        {
          route: '/pasit',
          label: 'Pasit',
          icon: 'hub',
          outlined: false,
        },
        {
          route: '/pvs',
          label: 'AVL Qualification',
          icon: 'science',
          outlined: false,
        },
        {
          route: '/labqual',
          label: 'Labqual',
          icon: 'labs',
          outlined: true,
        },
        {
          route: '/faft',
          label: 'FAFT',
          icon: 'developer_board',
          outlined: false,
        },
      ],
      showChildren: false,
    },
    {
      route: '',
      label: 'Android',
      icon: 'android',
      outlined: false,
      children: [
        {
          route: '/run_tests/android',
          label: 'Run Tests',
          icon: 'play_arrow',
          outlined: false,
        },
        {
          route: '/run_tests/android/autoqual',
          label: 'Auto Qual',
          icon: 'factory',
          outlined: false,
        },
        {
          route: '/run_tests/android/pvs',
          label: 'AVL Qualification',
          icon: 'science',
          outlined: false,
        },
        {
          route: 'run_tests/android/labqual',
          label: 'Labqual',
          icon: 'labs',
          outlined: true,
        },
      ],
      showChildren: false,
    },
    {
      route: '/configuration',
      label: 'Configuration',
      icon: 'settings',
      disabled: false,
      outlined: false,
    },
    {
      route: '/about',
      label: 'About',
      icon: 'info',
      disabled: false,
      outlined: false,
    },
  ];

  protected navTabs: SidebarEntry[] = [];
  protected chromeChildShow = false;

  constructor(
    public notificationService: NotificationService,
    protected auth: AuthService,
    protected updateService: UpdateService,
    private readonly featureFlags: FeatureFlagsService
  ) {
    this.navTabs = filterSidebarEntries(this.allNavTabs, this.featureFlags);
  }

  protected trackNotification(_, n: INotification) {
    return n.id;
  }

  protected dismiss(n: INotification) {
    this.notificationService.dismiss(n.id);
  }

  protected onToggleChildClicked(label: string) {
    const tab = this.navTabs.find(t => t.label === label);
    if (!tab) {
      return;
    }
    tab.showChildren = !tab.showChildren;
  }
}
