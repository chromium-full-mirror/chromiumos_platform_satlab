import {DogfoodPreparationWizardComponent} from '../../dialogs/dogfood-preparation-wizard/dogfood-preparation-wizard.component';
import {DutEnrollmentWizardComponent} from '../../dialogs/dut-enrollment-wizard/dut-enrollment-wizard.component';
import {ProvisionComponent} from '../../dialogs/provision/provision.component';
import {IDut} from '../../models/dut';
import {DevicesService, OSRestriction} from '../../services/devices.service';
import {NotificationService} from '../../services/notification.service';
import {SatlabRpcService} from '../../services/satlab-rpc.service';
import {toIterator} from '../../utils/iterator';
import {runProvisionOnIndividualDUT} from '../../utils/run_tests_helper';
import {startWithTap} from '../../utils/rxjs_operator';
import {notifyWithSchedukeBuildLink} from '../../utils/scheduke_task_link';
import {
  Component,
  EventEmitter,
  Input,
  Output,
  computed,
  signal,
  ChangeDetectionStrategy,
} from '@angular/core';
import {FormControl, Validators} from '@angular/forms';
import {MatDialog} from '@angular/material/dialog';
import {MatSlideToggleChange} from '@angular/material/slide-toggle';
import {AndroidService} from 'app/services/android.service';
import {catchError, concatAll, finalize, from, of, tap} from 'rxjs';

@Component({
  selector: 'app-enrollment',
  templateUrl: './enrollment.component.html',
  styleUrls: ['./enrollment.component.scss'],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class EnrollmentComponent {
  @Input() DUTs: IDut[] = [];
  #loading = signal(false);

  @Input()
  get loading(): boolean {
    return this.#loading();
  }
  set loading(value: boolean) {
    this.#loading.set(value);
    if (value) {
      this.restrictionDropdown.set(false);
    }
  }
  @Input() hostnamePrefix = '';
  @Input() autoRefreshFlag = false;
  @Input() chromestopFeaturesEnabled = false;

  @Output() updateDUTs = new EventEmitter();
  @Output() autoRefresh = new EventEmitter<boolean>();

  protected selectedDUTs = signal<IDut[]>([]);
  protected get isDUTSelected(): boolean {
    return this.selectedDUTs().length > 0;
  }
  protected pool = new FormControl('', [
    Validators.pattern('[a-zA-Z0-9]+[a-zA-Z0-9-]*?'),
    Validators.maxLength(20),
  ]);

  protected restrictionDropdown = signal(false);
  protected isEnrollable = computed(() => !this.selectedDUTs().some(enrolled));
  protected isUnenrollable = computed(() => {
    const duts = this.selectedDUTs();
    return duts.length > 0 && duts.every(enrolled);
  });
  protected isRestrictionDropdownOpen = computed(
    () =>
      this.restrictionDropdown() &&
      !this.#loading() &&
      this.selectedDUTs().length > 0
  );
  protected isProvisionable = computed(() => {
    const duts = this.selectedDUTs();
    return (
      duts.length > 0 &&
      duts.filter(enrolled).filter(d => d.board === duts[0].board).length ===
        duts.length
    );
  });

  constructor(
    private service: SatlabRpcService,
    private deviceService: DevicesService,
    private androidService: AndroidService,
    protected dialog: MatDialog,
    private notification: NotificationService
  ) {}

  /**
   * A event listener listens the selection changed.
   * @param d
   * @protected
   */
  protected onDUTsSelectionChanged(d: IDut[]) {
    this.selectedDUTs.set(d);
    if (d.length === 0) {
      this.restrictionDropdown.set(false);
    }
  }

  /**
   * Opens the interactive DUT Enrollment Wizard dialog.
   * @protected
   */
  protected onOpenEnrollmentWizard() {
    if (!this.isEnrollable()) {
      return;
    }
    const selectedUnenrolled = this.selectedDUTs().filter(
      d => d.hostname === ''
    );
    const dialogRef = this.dialog.open(DutEnrollmentWizardComponent, {
      data: {
        hostnamePrefix: this.hostnamePrefix,
        DUTs: this.DUTs,
        selectedDUTs: selectedUnenrolled,
      },
      maxWidth: '95vw',
      disableClose: true,
    });

    dialogRef.afterClosed().subscribe(res => {
      if (res?.enrolled) {
        this.updateDUTs.emit();
      }
    });
  }

  /**
   * Opens the Dogfood Preparation Wizard dialog.
   * Passes selected enrolled DUTs if any are selected; otherwise detects unenrolled DUTs.
   * @protected
   */
  protected onOpenDogfoodWizard() {
    const selectedEnrolled = this.selectedDUTs().filter(enrolled);
    const dialogRef = this.dialog.open(DogfoodPreparationWizardComponent, {
      data: {
        selectedDUTs: selectedEnrolled,
      },
      maxWidth: '95vw',
      disableClose: true,
    });

    dialogRef.afterClosed().subscribe(res => {
      if (res?.prepared) {
        this.updateDUTs.emit();
      }
    });
  }

  /**
   * A handler handles un-enrolled the selected DUTs
   * @protected
   */
  protected onUnEnrollClicked() {
    if (!this.isUnenrollable()) {
      return;
    }
    const d = toIterator(this.selectedDUTs())
      .filter(enrolled)
      .map(e => e.hostname)
      .collect();

    if (d.length === 0) {
      return;
    }

    from(this.service.deleteDUTs(d))
      .pipe(
        startWithTap(() => {
          this.loading = true;
        }),
        finalize(() => {
          this.loading = false;
        })
      )
      .subscribe({
        next: res => {
          res.pass.map(p =>
            this.notification.info(`Successfully unenrolled ${p}`, {
              dismiss: false,
            })
          );
          res.fail.map(f =>
            this.notification.info(`Failed to unenroll ${f}`, {dismiss: false})
          );
          this.updateDUTs.emit();
        },
        error: e => {
          this.notification.error(`Something wrong with unenroll: ${e}`, {
            dismiss: false,
          });
        },
      });
  }

  /**
   * A handler handles provision the DUTs that have been deployed.
   * @protected
   */
  protected onProvisionDUTs() {
    const d = this.selectedDUTs();

    if (d.length === 0) {
      return;
    }
    const dialogRef = this.dialog.open(ProvisionComponent, {
      data: {
        board: d[0].board,
        models: toIterator(d)
          .map(e => e.model)
          .collect(),
      },
    });

    dialogRef.afterClosed().subscribe(res => {
      if (res) {
        d.map(ds => {
          switch (res.os) {
            case 'android':
              return runProvisionOnIndividualDUT(this.androidService, ds, res);
            case 'chromeos':
              return runProvisionOnIndividualDUT(this.service, ds, res);
            default:
              return {
                link: of(''),
                hostname: ds.hostname,
              };
          }
        }).map(ob => {
          ob.link
            .pipe(
              startWithTap(() => {
                this.loading = true;
              }),
              finalize(() => {
                this.loading = false;
              })
            )
            .subscribe({
              next: link => {
                link === ''
                  ? this.notification.error(`No link for ${ob.hostname}`, {
                      dismiss: false,
                    })
                  : this.notification.info(
                      [
                        `Provision ${ob.hostname} succeed: `,
                        {type: 'url', url: link},
                      ],
                      {dismiss: false}
                    );
              },
              error: err => {
                this.notification.error(
                  `Provision ${ob.hostname} failed: ${err}`,
                  {dismiss: false}
                );
              },
            });
        });
      }
    });
  }

  /**
   * A handler handles adding pool to the selected DUTs
   * @protected
   */
  protected onAddPoolClicked() {
    const hostnames = toIterator(this.selectedDUTs())
      .filter(e => e.hostname !== '')
      .map(e => e.hostname)
      .collect();

    this.__checkIsDUTDeployed(this.selectedDUTs());

    if (hostnames.length === 0 || !this.pool.value) {
      return;
    }

    from(this.service.addPool({hostnames: hostnames, pool: this.pool.value!}))
      .pipe(
        startWithTap(() => {
          this.loading = true;
        }),
        finalize(() => {
          this.loading = false;
          this.pool.setValue('');
        })
      )
      .subscribe({
        next: _ => {
          this.notification.info(`Add pool ${this.pool.value} successfully.`);
          this.updateDUTs.emit();
        },
        error: e => {
          this.notification.info(
            `Failed to add pool ${this.pool.value}: ${e}`,
            {dismiss: false}
          );
        },
      });
  }

  /**
   * a handler handles removing pool from selected DUTs
   * @protected
   */
  protected onRemovePoolClicked() {
    let items = toIterator(this.selectedDUTs())
      .filter(e => {
        return e.hostname !== '' && e.pools.includes(this.pool.value!);
      })
      .map(e => {
        const idx = e.pools.indexOf(this.pool.value!);
        return {
          hostname: e.hostname,
          pools: [...e.pools.slice(0, idx), ...e.pools.slice(idx + 1)],
        };
      })
      .collect();

    this.__checkIsDUTDeployed(this.selectedDUTs());
    this.__checkPoolsIsEmpty(items);

    items = toIterator(items)
      .filter(e => e.pools.length > 0)
      .collect();

    if (items.length === 0 || !this.pool.value) {
      return;
    }

    from(this.service.updatePool(items))
      .pipe(
        startWithTap(() => {
          this.loading = true;
        }),
        finalize(() => {
          this.loading = false;
          this.pool.setValue('');
        })
      )
      .subscribe({
        next: _ => {
          this.notification.info(`Remove pool ${this.pool.value} successfully`);
          this.updateDUTs.emit();
        },
        error: e => {
          this.notification.error(
            `Failed to remove pool ${this.pool.value}: ${e}`,
            {dismiss: false}
          );
        },
      });
  }

  /**
   * an event handler handles a user wants to auto-refresh the page.
   * @param c the slide toggle change
   * @protected
   */
  protected autoRefreshChanged(c: MatSlideToggleChange) {
    this.autoRefresh.emit(c.checked);
  }

  /*
   * onRepairClicked an event handler to repair the selected DUTs.
   * @protected
   */
  protected onRepairClicked() {
    // filter all deployed DUTs
    const hostnames = toIterator(this.selectedDUTs())
      .filter(enrolled)
      .map(e => e.hostname)
      .collect();

    if (hostnames.length === 0) {
      return;
    }

    from(
      this.service.repairDuts({
        hostnames: hostnames,
        deep: true,
      })
    )
      .pipe(
        startWithTap(() => (this.loading = true)),
        finalize(() => (this.loading = false))
      )
      .subscribe({
        next: res => {
          toIterator(res).forEach(e => {
            if (e.isSuccess) {
              notifyWithSchedukeBuildLink({
                service: this.service,
                notification: this.notification,
                taskUrl: e.buildLink,
                pendingMessage: `Repair ${e.hostname} scheduled. Waiting for LUCI build link...`,
                readyMessagePrefix: `Repair ${e.hostname} succeeded: `,
                timeoutMessage: `Repair ${e.hostname} is queued in Scheduke. LUCI build link will appear in DUT tasks once dispatched.`,
              });
            } else {
              this.notification.error(`failed to repair ${e.hostname}`, {
                dismiss: false,
              });
            }
          });
        },
        error: e => {
          this.notification.error(`failed to repair: ${JSON.stringify(e)}`);
        },
      });
  }

  protected onSetOSRestrictionClicked() {
    if (this.loading || !this.isDUTSelected) {
      this.restrictionDropdown.set(false);
      return;
    }
    this.restrictionDropdown.set(!this.restrictionDropdown());
  }

  protected onCloseOSRestrictionDropdown() {
    this.restrictionDropdown.set(false);
  }

  protected onUpdateOSRestrictionClicked(value: OSRestriction) {
    this.restrictionDropdown.set(false);
    const obs = toIterator(this.selectedDUTs())
      .filter(enrolled)
      .map(e => e.hostname)
      .map(hostname =>
        this.deviceService.updateDevices(hostname, {OSRestriction: value}).pipe(
          tap(() => {
            this.notification.info(
              `update ${hostname} os-restriction to ${value} successfully`
            );
          }),
          catchError(e => {
            this.notification.error(
              `failed to update the DUT ${hostname}, got an error: ${JSON.stringify(
                e
              )}`
            );
            return of(null);
          })
        )
      )
      .collect();

    if (obs.length === 0) {
      return;
    }

    from(obs)
      .pipe(
        startWithTap(() => {
          this.loading = true;
        }),
        concatAll(),
        finalize(() => (this.loading = false))
      )
      .subscribe();
  }

  /**
   * check and send a notification when a user attempt to remove all pools from a DUT
   * @param d
   * @private
   */
  private __checkPoolsIsEmpty(d: {hostname: string; pools: string[]}[]) {
    toIterator(d)
      .filter(e => e.pools.length === 0)
      .forEach(e => {
        this.notification.error(
          `can not remove pool: ${this.pool.value} for ${e.hostname} because pools cannot be empty.`
        );
      });
  }

  /**
   * check and send a notification when a user attempt to add/remove pools on an un-enrolled DUTs
   * @param d
   * @private
   */
  private __checkIsDUTDeployed(d: IDut[]) {
    toIterator(d)
      .filter(e => e.hostname === '')
      .forEach(e =>
        this.notification.error(
          `can not add/remove pool on a DUT ${e.address} that hasn't been enrolled`
        )
      );
  }
}

/**
 * check the DUT has been enrolled.
 */
function enrolled(d: IDut) {
  return d.hostname !== '';
}
