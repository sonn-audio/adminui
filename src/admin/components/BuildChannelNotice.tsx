import React, { JSX } from 'react';
import { useTranslation } from 'react-i18next';
import './BuildChannelNotice.css';
import type { StatusResponse } from '../types/api';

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

/**
 * The notice a beta gets: it is a release, chosen on purpose by people who want to try what is
 * coming, so it can be put away until the next beta. It only appears once there is a stable
 * release to point to.
 */
export default function BuildChannelNotice({
  apiStatus,
}: {
  apiStatus?: StatusResponse | null;
}): JSX.Element | null {
  const { t } = useTranslation();
  const version = apiStatus?.version;
  const [dismissed, setDismissed] = React.useState<string | null>(() => readDismissed());

  if (apiStatus?.buildChannel !== 'beta' || !version || !isBetaAfterFirstStable(version) || dismissed === version) {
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
