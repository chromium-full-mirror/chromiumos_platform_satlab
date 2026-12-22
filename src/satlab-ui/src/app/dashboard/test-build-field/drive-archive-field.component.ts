import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  Output,
  signal,
  SimpleChanges,
  ViewChild,
} from '@angular/core';
import {
  MatAutocompleteModule,
  MatAutocompleteTrigger,
} from '@angular/material/autocomplete';
import {MatFormFieldModule} from '@angular/material/form-field';
import {MatIconModule} from '@angular/material/icon';
import {MatInputModule} from '@angular/material/input';
import {MatProgressSpinnerModule} from '@angular/material/progress-spinner';
import {
  IDriveArchiveInput,
  IDriveFile,
  IResolvedTestBuild,
  IXtsPinVariant,
  trimText,
} from '../../models/presets';
import {
  filterDriveFiles,
  formatDrivePlaceholder,
  getPinnedVariantLabel,
  getPinnedVariantValue,
  resolveDriveDisplayText,
} from './test-build-helpers';

@Component({
  selector: 'app-drive-archive-field',
  standalone: true,
  imports: [
    MatAutocompleteModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
  ],
  templateUrl: './drive-archive-field.component.html',
  styleUrls: ['./drive-archive-field.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DriveArchiveFieldComponent implements OnChanges {
  @ViewChild('driveInput') private inputEl?: ElementRef<HTMLInputElement>;
  @ViewChild(MatAutocompleteTrigger) private trigger?: MatAutocompleteTrigger;

  @Input({required: true}) config!: IDriveArchiveInput;
  @Input() files: readonly IDriveFile[] = [];
  @Input() loading = false;
  @Input() resolving = false;
  @Input() error = false;
  @Input() value = '';
  @Input() label = 'Test build';
  @Input() required = false;
  @Input() defaultHint = '';
  @Input() defaultBuild?: IResolvedTestBuild;
  @Input() overridden = false;
  @Input() overrideLabel = '';
  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly reset = new EventEmitter<void>();
  @Output() readonly retry = new EventEmitter<void>();

  protected readonly placeholder = formatDrivePlaceholder;
  protected readonly variantLabel = getPinnedVariantLabel;
  protected readonly variantValue = getPinnedVariantValue;
  private selectedFile: IDriveFile | null = null;
  private readonly filesSig = signal<readonly IDriveFile[]>([]);
  protected readonly query = signal('');
  protected readonly filteredFiles = computed(() =>
    filterDriveFiles({files: this.filesSig(), inputValue: this.query()})
  );
  protected readonly displayDriveValue = (value: string): string =>
    resolveDriveDisplayText({
      value,
      selectedFile: this.selectedFile,
      files: this.files,
      variants: this.config.pinnedVariants,
    });

  ngOnChanges(changes: SimpleChanges): void {
    this.filesSig.set(this.files);
    if (!changes.value) {
      return;
    }
    // Restore external IDs as filenames, but never rewrite an active query
    // when the parent echoes it, trimmed or not.
    if (trimText(this.value) !== trimText(this.query())) {
      this.query.set('');
    }
    if (this.value !== this.selectedFile?.id) {
      this.selectedFile = null;
    }
  }

  focusInputQuietly(): void {
    this.inputEl?.nativeElement.focus();
    this.trigger?.closePanel();
  }

  protected onInput(next: string): void {
    this.selectedFile = null;
    this.query.set(trimText(next) ? next : '');
    this.valueChange.emit(next);
  }

  protected selectFile(id: string, name?: string): void {
    if (!id) {
      return;
    }
    this.selectedFile = name
      ? {id, name}
      : this.files.find(f => f.id === id) ?? null;
    this.query.set('');
    this.trigger?.closePanel();
    this.valueChange.emit(id);
  }

  protected onEnterKey(event: Event): void {
    if (this.trigger?.panelOpen && !this.trigger.activeOption) {
      event.preventDefault();
      this.trigger.closePanel();
    }
  }

  protected isVariantSelected(variant: IXtsPinVariant): boolean {
    const current = trimText(this.value);
    return (
      !!current &&
      (current === this.variantValue(variant) ||
        current === this.variantLabel(variant))
    );
  }

  protected isDefaultDriveFile(file: IDriveFile): boolean {
    const id = trimText(this.defaultBuild?.buildId);
    const name = trimText(this.defaultBuild?.displayName);
    return (!!id && file.id === id) || (!!name && file.name === name);
  }
}
