import React from 'react';
import { useTranslation } from 'react-i18next';
import { fetchAdminSession } from '../services/auth';
import { listUsers, removeUser, saveUser, USERNAME_PATTERN, type UserAccount } from '../services/usersApi';
import { useGlobalAlert } from '../components/GlobalAlert';
import Modal from '../components/Modal';

type Dialog = { kind: 'add' } | { kind: 'password'; user: UserAccount } | { kind: 'remove'; user: UserAccount };

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * The accounts that can sign in to this server, below the ways it connects.
 *
 * An admin account signs in here and changes settings; the others can only stream, through
 * Subsonic and the network drive. A Miniserver account that has signed in is listed too, marked
 * as coming from Loxone. The account that is signed in now cannot remove itself or give up its own
 * admin rights from here: that is the one way to lock yourself out of this page.
 */
export default function AccountsSection(): JSX.Element {
  const { t } = useTranslation();
  const { push: pushAlert } = useGlobalAlert();
  const [users, setUsers] = React.useState<UserAccount[] | null>(null);
  const [me, setMe] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [dialog, setDialog] = React.useState<Dialog | null>(null);
  const [draft, setDraft] = React.useState({ username: '', password: '', admin: true });

  const load = React.useCallback(async () => {
    try {
      const [list, session] = await Promise.all([listUsers(), fetchAdminSession().catch(() => null)]);
      setUsers(list);
      setMe(session?.username ?? null);
    } catch (err) {
      setUsers([]);
      pushAlert({ tone: 'error', title: t('access.accounts.failedTitle'), message: errorText(err) });
    }
  }, [pushAlert, t]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const run = async (action: () => Promise<UserAccount[]>): Promise<boolean> => {
    setBusy(true);
    try {
      setUsers(await action());
      return true;
    } catch (err) {
      pushAlert({ tone: 'error', title: t('access.accounts.failedTitle'), message: errorText(err) });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const openAdd = () => {
    setDraft({ username: '', password: '', admin: true });
    setDialog({ kind: 'add' });
  };
  const openPassword = (user: UserAccount) => {
    setDraft({ username: user.username, password: '', admin: user.admin });
    setDialog({ kind: 'password', user });
  };

  const submit = async () => {
    if (!dialog) return;
    let done = false;
    if (dialog.kind === 'add') {
      done = await run(() =>
        saveUser({ username: draft.username.trim(), password: draft.password, admin: draft.admin }),
      );
    } else if (dialog.kind === 'password') {
      done = await run(() => saveUser({ username: dialog.user.username, password: draft.password }));
    } else {
      done = await run(() => removeUser(dialog.user.username));
    }
    if (done) setDialog(null);
  };

  const nameTaken = users?.some((user) => user.username === draft.username.trim()) ?? false;
  const canSubmit =
    !busy &&
    (dialog?.kind === 'remove' ||
      (dialog?.kind === 'password' && draft.password.length > 0) ||
      (dialog?.kind === 'add' && USERNAME_PATTERN.test(draft.username.trim()) && !nameTaken && draft.password.length > 0));

  return (
    <section className="access-accounts">
      <header className="access-accounts__head">
        <div>
          <h2 className="access-accounts__title">{t('access.accounts.title')}</h2>
          <p className="access-accounts__subtitle">{t('access.accounts.subtitle')}</p>
        </div>
        <button type="button" className="access-mqtt__configure" disabled={busy || users === null} onClick={openAdd}>
          {t('access.accounts.add')}
        </button>
      </header>

      {users === null ? null : users.length === 0 ? (
        <p className="access-accounts__empty">{t('access.accounts.empty')}</p>
      ) : (
        <ul className="access-accounts__list">
          {users.map((user) => {
            const self = user.username === me;
            return (
              <li key={user.username} className="access-account">
                <span className="access-account__avatar" aria-hidden="true">
                  {user.username.slice(0, 1).toUpperCase()}
                </span>
                <span className="access-account__who">
                  <span className="access-account__name">
                    {user.username}
                    {self ? <span className="access-account__badge">{t('access.accounts.you')}</span> : null}
                    {user.source === 'loxone' ? (
                      <span className="access-account__badge">{t('access.accounts.loxone')}</span>
                    ) : null}
                  </span>
                  <span className="access-account__role">
                    {user.admin ? t('access.accounts.roleAdmin') : t('access.accounts.roleStream')}
                  </span>
                </span>
                <span className="access-account__actions">
                  <label className="access-account__admin">
                    <span>{t('access.accounts.admin')}</span>
                    <button
                      type="button"
                      className={`setup-toggle${user.admin ? ' is-on' : ''}`}
                      aria-label={t('access.accounts.admin')}
                      aria-pressed={user.admin}
                      title={self ? t('access.accounts.selfLocked') : undefined}
                      disabled={busy || self}
                      onClick={() => void run(() => saveUser({ username: user.username, admin: !user.admin }))}
                    />
                  </label>
                  <button type="button" className="access-mqtt__configure" disabled={busy} onClick={() => openPassword(user)}>
                    {t('access.accounts.password')}
                  </button>
                  <button
                    type="button"
                    className="access-mqtt__configure access-account__remove"
                    title={self ? t('access.accounts.selfLocked') : undefined}
                    disabled={busy || self}
                    onClick={() => setDialog({ kind: 'remove', user })}
                  >
                    {t('access.accounts.remove')}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {dialog ? (
        <Modal
          open
          onClose={() => setDialog(null)}
          backdropClassName="bridge-modal-backdrop"
          dialogClassName="bridge-modal bridge-modal--narrow"
          ariaLabelledBy="account-dialog-title"
          closeOnBackdrop
          closeOnEscape
          bodyClasses={['modal-open']}
        >
          <header className="bridge-modal__head">
            <div className="bridge-modal__head-text">
              <span className="bridge-modal__eyebrow">{t('access.accounts.title')}</span>
              <h3 id="account-dialog-title" className="bridge-modal__title">
                {dialog.kind === 'add'
                  ? t('access.accounts.addTitle')
                  : dialog.kind === 'password'
                    ? t('access.accounts.passwordTitle', { name: dialog.user.username })
                    : t('access.accounts.removeTitle', { name: dialog.user.username })}
              </h3>
              {dialog.kind === 'remove' ? (
                <p className="bridge-modal__subtitle">{t('access.accounts.removeSubtitle')}</p>
              ) : dialog.kind === 'password' && dialog.user.source === 'loxone' ? (
                <p className="bridge-modal__subtitle">{t('access.accounts.loxonePasswordNote')}</p>
              ) : null}
            </div>
          </header>

          <form
            className="bridge-modal__body access-mqtt-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (canSubmit) void submit();
            }}
          >
            {dialog.kind === 'add' ? (
              <label className="access-field">
                <span className="access-field__label">{t('access.accounts.username')}</span>
                <span className="access-field__hint">
                  {nameTaken ? t('access.accounts.usernameTaken') : t('access.accounts.usernameHint')}
                </span>
                <input
                  className="access-field__input"
                  type="text"
                  autoComplete="off"
                  data-autofocus
                  value={draft.username}
                  onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                />
              </label>
            ) : null}
            {dialog.kind !== 'remove' ? (
              <label className="access-field">
                <span className="access-field__label">{t('access.accounts.newPassword')}</span>
                <input
                  className="access-field__input"
                  type="password"
                  autoComplete="new-password"
                  data-autofocus={dialog.kind === 'password' ? true : undefined}
                  value={draft.password}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                />
              </label>
            ) : null}
            {dialog.kind === 'add' ? (
              <div className="access-mqtt__option">
                <span className="access-mqtt__option-text">
                  <span className="access-field__label">{t('access.accounts.admin')}</span>
                  <span className="access-field__hint">{t('access.accounts.adminHint')}</span>
                </span>
                <button
                  type="button"
                  className={`setup-toggle${draft.admin ? ' is-on' : ''}`}
                  aria-pressed={draft.admin}
                  onClick={() => setDraft({ ...draft, admin: !draft.admin })}
                />
              </div>
            ) : null}
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>

          <footer className="bridge-modal__foot">
            <button type="button" className="bridge-modal__btn bridge-modal__btn--ghost" onClick={() => setDialog(null)}>
              {t('access.accounts.cancel')}
            </button>
            <span style={{ flex: 1 }} />
            <button type="button" className="bridge-modal__btn" disabled={!canSubmit} onClick={() => void submit()}>
              {dialog.kind === 'remove' ? t('access.accounts.remove') : t('access.accounts.save')}
            </button>
          </footer>
        </Modal>
      ) : null}
    </section>
  );
}
