import React, { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import './BuildChannelNotice.css';
import type { StatusResponse } from '../types/api';
import { isDevVersion } from '../services/updateCheck';
import { useUpdateCheck } from './UpdateCheckContext';

/** Where a beta notice put away is remembered, per version: the next beta shows it again. */
const BETA_DISMISSED_KEY = 'sonn.admin.betaNotice.dismissed';

/**
 * The first stable release of this product. A beta of it has nothing stable to send anyone to:
 * until it is out, the `latest` image is a release of the product this one replaced.
 */
const FIRST_STABLE = [4, 0, 0];

/** Whether a version is a prerelease of something after the first stable release. */
function isBetaAfterFirstStable(version: string | undefined): boolean {
  const match = /^v?(\d+)\.(\d+)\.(\d+)-/.exec(version ?? '');
  if (!match) {
    return false;
  }
  const parts = match.slice(1, 4).map(Number);
  for (let i = 0; i < 3; i += 1) {
    if (parts[i] !== FIRST_STABLE[i]) {
      return parts[i]! > FIRST_STABLE[i]!;
    }
  }
  return false;
}

function readDismissed(): string | null {
  try {
    return window.localStorage.getItem(BETA_DISMISSED_KEY);
  } catch {
    return null;
  }
}

const WarnIcon = (): JSX.Element => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <line x1="12" y1="9" x2="12" y2="13" />
    <line x1="12" y1="17" x2="12.01" y2="17" />
  </svg>
);

/**
 * Says out loud that this build is not the one to run every day.
 *
 * `dev` and `testing` are built on every push rather than cut as a release — `dev` especially,
 * since it rebuilds on every push to the branch and is the one people end up running by
 * accident. That warning has no dismiss button on purpose: a warning that can be cleared is a
 * warning that gets cleared once and never seen again.
 *
 * A beta is a release, chosen on purpose by people who want to try what is coming, so it gets a
 * milder notice that can be put away until the next beta. It only appears once there is a stable
 * release to point to.
 *
 * Driven by the server's declared build channel rather than by the shape of the version string,
 * so a stable release can never be mistaken for a dev build or the other way round. One
 * exception: a server that says dev while its version is not a dev build is a checkout of the dev
 * branch carrying a release's number. Unless dev builds are switched on, it is taken for that
 * release, as the Updates tab takes it. A real dev build keeps the warning whatever is chosen.
 */
export default function BuildChannelNotice({
  apiStatus,
}: {
  apiStatus?: StatusResponse | null;
}): JSX.Element | null {
  const { t } = useTranslation();
  const { devBuilds } = useUpdateCheck();
  const version = apiStatus?.version;
  const declared = apiStatus?.buildChannel;
  const channel =
    (declared === 'dev' || declared === 'testing') && version && !isDevVersion(version) && !devBuilds
      ? version.includes('-')
        ? 'beta'
        : 'stable'
      : declared;
  const [dismissed, setDismissed] = React.useState<string | null>(() => readDismissed());

  // Absent while the first status request is still in flight. Staying quiet until
  // it lands avoids a warning that flashes up on every load of a real release.
  if (channel === 'dev' || channel === 'testing') {
    return (
      <div className="build-notice" role="alert">
        <span className="build-notice__icon" aria-hidden="true">
          <WarnIcon />
        </span>
        <span className="build-notice__text">
          <span className="build-notice__label">{t('buildNotice.title')}</span>{' '}
          {t('buildNotice.message')}
          {version ? <code className="build-notice__tag">{version}</code> : null}
        </span>
      </div>
    );
  }

  if (channel !== 'beta' || !version || !isBetaAfterFirstStable(version) || dismissed === version) {
    return null;
  }

  const dismiss = (): void => {
    try {
      window.localStorage.setItem(BETA_DISMISSED_KEY, version);
    } catch {
      /* private mode: it stays hidden for this visit only */
    }
    setDismissed(version);
  };

  return (
    <div className="build-notice build-notice--beta" role="status">
      <span className="build-notice__text">
        <span className="build-notice__label">{t('buildNotice.betaTitle')}</span>{' '}
        {t('buildNotice.betaMessage')}
        <code className="build-notice__tag">{version}</code>
      </span>
      <button type="button" className="build-notice__dismiss" onClick={dismiss}>
        {t('buildNotice.betaDismiss')}
      </button>
    </div>
  );
}
