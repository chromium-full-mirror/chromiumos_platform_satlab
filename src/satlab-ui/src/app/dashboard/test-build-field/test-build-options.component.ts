import {AsyncPipe} from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  inject,
  Input,
  OnChanges,
  Output,
  signal,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import {takeUntilDestroyed} from '@angular/core/rxjs-interop';
import {FormsModule} from '@angular/forms';
import {
  MatAutocompleteModule,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatInputModule} from '@angular/material/input';
import {MatSelectModule} from '@angular/material/select';
import {
  catchError,
  map,
  Observable,
  of,
  startWith,
  Subject,
  switchMap,
  tap,
} from 'rxjs';
import {IAndroidBuildInput} from '../../models/presets';
import {
  dedupePreservingOrder,
  PresetBuildSuggestionsService,
} from '../../services/preset-build-suggestions.service';
import {resolveBranchLookupTargets} from '../build-autocomplete-field/build-autocomplete-helpers';

interface Options {
  items: string[];
  loading?: boolean;
  failed?: boolean;
}

export interface ITestTargetsState {
  readonly branch: string;
  readonly items: readonly string[];
  readonly loading: boolean;
  readonly failed: boolean;
}

function load(source: Observable<string[]>): Observable<Options> {
  return source.pipe(
    map(items => ({items})),
    startWith({items: [], loading: true}),
    catchError(() => of({items: [], failed: true}))
  );
}

@Component({
  selector: 'app-test-build-options',
  standalone: true,
  imports: [
    AsyncPipe,
    FormsModule,
    MatAutocompleteModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
  ],
  templateUrl: './test-build-options.component.html',
  styleUrls: ['./test-build-options.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TestBuildOptionsComponent implements OnChanges {
  @Input({required: true}) config!: IAndroidBuildInput;
  @Input() branch = '';
  @Input() target = '';
  @Input() targetRequired = false;
  @Input() board = '';
  @Input() model = '';
  @Input() contextLabel = 'Test build';
  @Output() readonly branchChange = new EventEmitter<string>();
  @Output() readonly targetChange = new EventEmitter<string>();
  @Output() readonly targetsStateChange = new EventEmitter<ITestTargetsState>();

  private readonly destroyRef = inject(DestroyRef);
  private readonly suggestions = inject(PresetBuildSuggestionsService);
  @ViewChild(MatAutocompleteTrigger) private trigger?: MatAutocompleteTrigger;
  private readonly targetLoads$ = new Subject<string | null>();
  private loadedTargetKey = '';
  // AsyncPipe unsubscribes from the previous lookup on context change or destroy.
  protected branches$?: Observable<Options>;
  protected readonly targetsState = signal<Options | null>(null);
  protected readonly search = signal<string | null>(null);
  protected readonly targetError = {
    isErrorState: () => this.targetRequired && !this.target && !!this.search(),
  };

  constructor() {
    this.targetLoads$
      .pipe(
        switchMap(branch =>
          !branch
            ? of(null)
            : load(this.suggestions.listTestTargets(branch)).pipe(
                tap(state => {
                  this.targetsState.set(state);
                  this.targetsStateChange.emit({
                    branch,
                    items: state.items,
                    loading: Boolean(state.loading),
                    failed: Boolean(state.failed),
                  });
                })
              )
        ),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes.config || changes.board || changes.model) {
      this.loadBranches();
    }
    const nextTargetKey = `${Boolean(this.config?.targetSelectable)}|${
      this.branch
    }`;
    if (changes.config || nextTargetKey !== this.loadedTargetKey) {
      this.resetSearch();
      this.loadTargets();
    } else if (changes.target && this.target) {
      this.resetSearch();
    }
  }

  resetSearch(): void {
    this.search.set(null);
    this.trigger?.closePanel();
  }

  protected selectBranch(branch: string): void {
    this.branch = branch;
    this.resetSearch();
    this.branchChange.emit(branch);
    this.loadTargets();
  }

  protected loadBranches(): void {
    if (this.config.branchLocked) {
      this.branches$ = undefined;
      return;
    }
    const targets = resolveBranchLookupTargets(
      this.config.branchLookupTargets,
      this.model,
      this.board
    );
    this.branches$ = load(this.suggestions.listBranches(targets));
  }

  protected branchOptions(items: string[]): string[] {
    return dedupePreservingOrder([
      this.branch,
      this.config.defaultBranch,
      ...items,
    ]);
  }

  protected loadTargets(): void {
    this.loadedTargetKey = `${Boolean(this.config?.targetSelectable)}|${
      this.branch
    }`;
    if (!this.config.targetSelectable) {
      this.targetLoads$.next(null);
      this.targetsState.set(null);
      return;
    }
    if (!this.branch) {
      this.targetLoads$.next(null);
      this.targetsState.set({items: []});
      return;
    }
    this.targetLoads$.next(this.branch);
  }

  protected filterTargets(items: string[]): string[] {
    const query = this.search()?.trim().toLowerCase();
    return query
      ? items.filter(item => item.toLowerCase().includes(query))
      : items;
  }

  protected editTarget(query: string): void {
    // Even an exact match is only a filter until an option is selected.
    if (this.search() === null) this.targetChange.emit('');
    this.search.set(query);
  }
}
