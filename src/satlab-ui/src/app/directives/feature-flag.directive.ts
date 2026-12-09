import {
  Directive,
  Input,
  OnChanges,
  TemplateRef,
  ViewContainerRef,
} from '@angular/core';
import {FeatureFlagKey} from '../../environments/feature-flags';
import {FeatureFlagsService} from '../services/feature-flags.service';

/**
 * Structural directive that renders its host template only when the specified
 * feature flag is enabled.
 *
 * Usage:
 *   <div *appFeatureFlag="'dashboard'">...</div>
 *   <div *appFeatureFlag="'dashboard'; else fallback">...</div>
 */
@Directive({
  selector: '[appFeatureFlag]',
  standalone: true,
})
export class FeatureFlagDirective implements OnChanges {
  @Input() appFeatureFlag: FeatureFlagKey | undefined;
  @Input() appFeatureFlagElse: TemplateRef<unknown> | null = null;

  private renderedTemplate: TemplateRef<unknown> | null = null;

  constructor(
    private readonly templateRef: TemplateRef<unknown>,
    private readonly viewContainer: ViewContainerRef,
    private readonly featureFlags: FeatureFlagsService
  ) {}

  ngOnChanges(): void {
    this.updateView();
  }

  private updateView(): void {
    const targetTemplate =
      this.appFeatureFlag !== undefined &&
      this.featureFlags.isEnabled(this.appFeatureFlag)
        ? this.templateRef
        : this.appFeatureFlagElse;

    if (targetTemplate === this.renderedTemplate) {
      return;
    }

    this.viewContainer.clear();
    this.renderedTemplate = targetTemplate;
    if (targetTemplate) {
      this.viewContainer.createEmbeddedView(targetTemplate);
    }
  }
}
