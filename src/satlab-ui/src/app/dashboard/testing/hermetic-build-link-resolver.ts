import {Observable, of} from 'rxjs';
import {toSafeHttpsUrl} from '../../models/presets';
import {
  IBuildLinkResolution,
  SchedukeBuildLinkService,
} from '../../services/scheduke-build-link.service';
import {isSchedukeTaskURL} from '../../utils/scheduke_task_link';

/**
 * Test double for SchedukeBuildLinkService, shared by every spec that renders
 * `<app-build-link-chip>`. It classifies a link like the real service but
 * never polls and never touches SatlabRpcService: unsafe links are `unsafe`,
 * Scheduke task links stay `resolving`, anything else is `ready`.
 */
export function createHermeticBuildLinkResolver(): Pick<
  SchedukeBuildLinkService,
  'resolve$'
> {
  return {
    resolve$(url: string): Observable<IBuildLinkResolution> {
      const safeUrl = toSafeHttpsUrl(url);
      if (!safeUrl) {
        return of({status: 'unsafe', rawUrl: url});
      }
      if (isSchedukeTaskURL(safeUrl)) {
        return of({status: 'resolving'});
      }
      return of({status: 'ready', href: safeUrl});
    },
  };
}
