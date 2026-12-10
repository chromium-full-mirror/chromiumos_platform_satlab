import {CommonModule} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  Input,
  signal,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {MatIconModule} from '@angular/material/icon';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {catchError, distinctUntilChanged, of, Subject, switchMap} from 'rxjs';
import {
  IBuildLinkResolution,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {formatLuciBuildLabel} from '../dialog-helpers';

@Component({
  selector: 'app-build-link-chip',
  standalone: true,
  imports: [CommonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './build-link-chip.component.html',
  styleUrls: ['./build-link-chip.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BuildLinkChipComponent {
  private readonly destroyRef = inject(DestroyRef);
  private readonly resolver = inject(SchedukeBuildLinkService);
  private readonly url$ = new Subject<string>();
  private currentUrl = '';

  @Input({required: true})
  get url(): string {
    return this.currentUrl;
  }
  set url(value: string) {
    this.currentUrl = (value ?? '').trim();
    this.url$.next(this.currentUrl);
  }

  @Input() linkTestId = 'labqual-build-link';
  @Input() unsafeLinkTestId = 'labqual-unsafe-link';
  @Input() announceUpdates = true;

  protected readonly resolution = signal<IBuildLinkResolution | null>(null);
  protected readonly formatBuildLink = formatLuciBuildLabel;

  constructor() {
    this.url$
      .pipe(
        distinctUntilChanged(),
        switchMap(url =>
          this.resolver
            .resolve$(url)
            .pipe(
              catchError(() => of<IBuildLinkResolution>({status: 'fallback'}))
            )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(state => this.resolution.set(state));
  }
}
