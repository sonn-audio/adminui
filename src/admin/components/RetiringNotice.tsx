import { JSX } from 'react';
import { Trans } from 'react-i18next';
import './BuildChannelNotice.css';

const ISSUES_URL = 'https://github.com/sonn-audio/core/issues/new';

/**
 * Says on every screen that this console makes way for Sonn UI, and where to report what is still
 * missing there. No dismiss control: it holds until the console is gone.
 */
export default function RetiringNotice(): JSX.Element {
  return (
    <div className="build-notice build-notice--retiring" role="status">
      <span className="build-notice__text">
        <Trans
          i18nKey="retiringNotice"
          components={{
            label: <span className="build-notice__label" />,
            ui: <a href="/ui/" />,
            issue: <a href={ISSUES_URL} target="_blank" rel="noreferrer" />,
          }}
        />
      </span>
    </div>
  );
}
