import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import './SetupView.css';
import { fetchStatus, StatusResponse } from '../services/statusApi';
import {
  clearServerConfig,
  getConfig,
  importServerConfig,
  reinitializeServer,
  updateAdminUi,
  updateComponentPackage,
  updateCrossfadeSec,
  updateSonnUi,
  updateServer,
  fetchServerVersions,
  type ServerVersionList,
  updateGroupsConfig,
} from '../services/setupApi';
import { updateContentConfig } from '../services/contentApi';
import { uploadEventSound } from '../services/eventSoundsApi';
import { usePolling } from '../hooks/usePolling';
import { useGlobalAlert } from '../components/GlobalAlert';
import { useUpdateCheck } from '../components/UpdateCheckContext';
import {
  componentPackageNames,
  compareSemver,
  isOlderCore,
  normalizeTag,
  riskierChannel,
  satisfiesMin,
  webAppTrack,
} from '../services/updateCheck';
import Banner from '../components/Banner';
import SubTabs from '../components/SubTabs';
import SonnClientsSection from './SonnClientsSection';
import { SubPanel, useSubPanelTransition } from '../components/SubPanel';
import { useConfirm } from '../components/ConfirmDialog';
import { useServerControl } from '../components/ServerControl';
import InlineState from '../components/InlineState';
import type { OpenAiTtsFormat, RootConfig } from '../types/config';
import { copyText } from '../utils/clipboard';
import { formatDuration, formatRelativeTime, formatTimestamp } from '../utils/format';
import AlertsManager from './alerts/AlertsManager';

type SetupConfig = {
  config: RootConfig;
};

// 'loxone' only exists when the server runs in Loxone mode — see loxoneMode below.
type SetupTabKey = 'config' | 'loxone' | 'system' | 'devices' | 'updates';

type TtsProviderKind = 'internal' | 'loxberry-tts' | 'openai-tts';

// Each provider keeps its own fields, so switching cards to compare them does
// not throw away what was already typed into the other one.
type LoxBerryTtsDraft = {
  host: string;
  mqttPort: string;
  protocol: 'mqtt' | 'mqtts';
  username: string;
  password: string;
};

type OpenAiTtsDraft = {
  baseUrl: string;
  apiKey: string;
  model: string;
  voice: string;
  format: OpenAiTtsFormat;
  instructions: string;
  // A list rather than the map it becomes on save, so a half-typed row does not
  // vanish the moment its language code is briefly empty or duplicated.
  voiceByLanguage: Array<{ code: string; voice: string }>;
};

type TtsDraft = {
  type: TtsProviderKind;
  loxberry: LoxBerryTtsDraft;
  openai: OpenAiTtsDraft;
  fallbackToInternal: boolean;
};

const OPENAI_TTS_FORMATS: OpenAiTtsFormat[] = ['mp3', 'opus', 'aac', 'flac', 'wav'];

/**
 * Rows the user has not finished are not sent: a code without a voice, or the
 * reverse, would otherwise be saved as a mapping that can never match.
 */
function collectVoiceByLanguage(
  rows: Array<{ code: string; voice: string }>,
): Record<string, string> | undefined {
  const entries = rows
    .map((row) => [row.code.trim().toLowerCase(), row.voice.trim()] as const)
    .filter(([code, voice]) => code.length > 0 && voice.length > 0);
  return entries.length ? Object.fromEntries(entries) : undefined;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

// Small "i" used by the inline explainer notes.
function InfoGlyph(): JSX.Element {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9.5" />
      <line x1="12" y1="11" x2="12" y2="16.5" />
      <line x1="12" y1="7.5" x2="12" y2="7.6" />
    </svg>
  );
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  let binary = '';
  const bytes = new Uint8Array(buffer);
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return window.btoa(binary);
}

function buildTtsDraft(config: RootConfig | undefined): TtsDraft {
  const tts = config?.content?.tts;
  const provider = tts?.provider;
  const draft: TtsDraft = {
    type: provider?.type === 'loxberry-tts' || provider?.type === 'openai-tts' ? provider.type : 'internal',
    loxberry: { host: '', mqttPort: '1883', protocol: 'mqtt', username: '', password: '' },
    openai: {
      baseUrl: '',
      apiKey: '',
      model: '',
      voice: '',
      format: 'mp3',
      instructions: '',
      voiceByLanguage: [],
    },
    fallbackToInternal: tts?.fallbackToInternal !== false,
  };
  if (provider?.type === 'loxberry-tts') {
    draft.loxberry = {
      host: provider.host ?? '',
      mqttPort: provider.mqttPort ? String(provider.mqttPort) : '1883',
      protocol: provider.protocol === 'mqtts' ? 'mqtts' : 'mqtt',
      username: provider.username ?? '',
      password: provider.password ?? '',
    };
  }
  if (provider?.type === 'openai-tts') {
    draft.openai = {
      baseUrl: provider.baseUrl ?? '',
      apiKey: provider.apiKey ?? '',
      model: provider.model ?? '',
      voice: provider.voice ?? '',
      format: provider.format ?? 'mp3',
      instructions: provider.instructions ?? '',
      voiceByLanguage: Object.entries(provider.voiceByLanguage ?? {}).map(([code, voice]) => ({
        code,
        voice,
      })),
    };
  }
  return draft;
}

/** Versions listed before "show all": the ones anybody is likely to want. */
// The glyph at the start of a row or a summary. One set, drawn alike, so every list in
// Setup reads as the same kind of thing.
const ROW_ICONS = {
  wave: (
    <>
      <line x1="4" y1="10" x2="4" y2="14" />
      <line x1="8.5" y1="7" x2="8.5" y2="17" />
      <line x1="13" y1="4" x2="13" y2="20" />
      <line x1="17.5" y1="8" x2="17.5" y2="16" />
      <line x1="21" y1="11" x2="21" y2="13" />
    </>
  ),
  fade: (
    <>
      <path d="M3 17c7 0 7-10 14-10h4" />
      <path d="M3 7c7 0 7 10 14 10h4" />
    </>
  ),
  group: (
    <>
      <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </>
  ),
  restart: (
    <>
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </>
  ),
  backup: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </>
  ),
  trash: (
    <>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </>
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </>
  ),
  unlink: (
    <>
      <circle cx="12" cy="12" r="10" />
      <line x1="4.93" y1="4.93" x2="19.07" y2="19.07" />
    </>
  ),
  upload: (
    <>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" y1="3" x2="12" y2="15" />
    </>
  ),
} as const;

function RowIcon({ name, size = 18 }: { name: keyof typeof ROW_ICONS; size?: number }): JSX.Element {
  return (
    <span className="setup-row__icon" aria-hidden="true">
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        {ROW_ICONS[name]}
      </svg>
    </span>
  );
}

const VERSIONS_SHOWN = 6;

export default function SetupView(): JSX.Element {
  const { t, i18n } = useTranslation();
  const [data, setData] = React.useState<SetupConfig | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [status, setStatus] = React.useState<StatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = React.useState(true);
  const [restarting, setRestarting] = React.useState(false);
  const [mixedGroupEnabled, setMixedGroupEnabled] = React.useState(true);
  const [groupsSaving, setGroupsSaving] = React.useState(false);
  const [sonnUiUpdating, setSonnUiUpdating] = React.useState(false);
  const [sonnUiUpdatedAt, setSonnUiUpdatedAt] = React.useState<string | null>(null);
  const [sonnUiUpdateRelease, setSonnUiUpdateRelease] = React.useState<string | null>(null);
  // Update-check state lives in UpdateCheckContext so the shell chip and the
  // startup auto-check share one source of truth; this view reads the latest
  // versions and triggers a forced re-check from the manual button.
  const {
    latest,
    checking: updatesChecking,
    checkedAt: updatesCheckedAt,
    recheck,
    patchComponentLatest,
    pendingUpdatesFocus,
    clearUpdatesFocus,
    devBuilds: showDevBuilds,
    setDevBuilds: setShowDevBuilds,
  } = useUpdateCheck();
  const latestCoreRelease = latest.core;
  const latestCorePrerelease = latest.corePrerelease;
  const latestUiRelease = latest.ui;
  const latestSonnUiRelease = latest.sonnUi;
  const componentLatest = latest.components;
  const componentDescriptions = latest.componentDescriptions;
  const [adminUiUpdating, setAdminUiUpdating] = React.useState(false);
  const [crossfadeDraft, setCrossfadeDraft] = React.useState('');
  const [crossfadeSaving, setCrossfadeSaving] = React.useState(false);
  const [adminUiUpdatedAt, setAdminUiUpdatedAt] = React.useState<string | null>(null);
  const [adminUiUpdateRelease, setAdminUiUpdateRelease] = React.useState<string | null>(null);
  const [serverUpdating, setServerUpdating] = React.useState(false);
  const [serverUpdatedAt, setServerUpdatedAt] = React.useState<string | null>(null);
  const [serverVersions, setServerVersions] = React.useState<ServerVersionList | null>(null);
  const [serverVersionsState, setServerVersionsState] = React.useState<'idle' | 'loading' | 'failed'>('idle');
  const [serverVersionsOpen, setServerVersionsOpen] = React.useState(false);
  const [serverVersionsAll, setServerVersionsAll] = React.useState(false);
  // The list of components: null until the user opens or closes it, and until then open
  // exactly when one of them has an update.
  const [componentsOpen, setComponentsOpen] = React.useState<boolean | null>(null);
  // The opt-in decides about dev builds, whatever the server lists. Off, they are left out, the
  // running one aside. On, the newest is added when the server left it out: it lists dev builds
  // only on an installation that follows dev, but names the newest in its tags.
  const listedVersions = React.useMemo(() => {
    if (!serverVersions) return [];
    if (!showDevBuilds) {
      return serverVersions.versions.filter(
        (entry) => entry.channel !== 'dev' || entry.version === serverVersions.running,
      );
    }
    const dev = serverVersions.tags?.dev;
    if (!dev || serverVersions.versions.some((entry) => entry.version === dev)) {
      return serverVersions.versions;
    }
    return [...serverVersions.versions, { version: dev, channel: 'dev' as const, publishedAt: null }].sort(
      (a, b) => compareSemver(b.version, a.version),
    );
  }, [serverVersions, showDevBuilds]);
  const [componentUpdatingByName, setComponentUpdatingByName] = React.useState<Record<string, boolean>>({});
  const [setupTab, setSetupTab] = React.useState<SetupTabKey>('config');
  const { displayed: displayedSetupTab, isLeaving: setupPanelLeaving } = useSubPanelTransition(setupTab, 200);
  const [diagnosticsCopied, setDiagnosticsCopied] = React.useState(false);
  const [eventSoundUploading, setEventSoundUploading] = React.useState(false);
  const [eventSoundFilename, setEventSoundFilename] = React.useState('');
  const [ttsDraft, setTtsDraft] = React.useState<TtsDraft>(() => buildTtsDraft(undefined));
  const [ttsDirty, setTtsDirty] = React.useState(false);
  const [ttsSaving, setTtsSaving] = React.useState(false);
  const [ttsAdvancedOpen, setTtsAdvancedOpen] = React.useState(false);
  const eventSoundInputRef = React.useRef<HTMLInputElement | null>(null);
  const importInputRef = React.useRef<HTMLInputElement | null>(null);
  const { push: pushAlert } = useGlobalAlert();
  const { confirm } = useConfirm();
  const { resetServer } = useServerControl();

  const refreshConfig = React.useCallback(async (): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const cfg = (await getConfig()) as SetupConfig;
      setData(cfg);
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refreshConfig();
  }, [refreshConfig]);

  // Manual "check for updates" — forces a fresh fetch (bypassing the cache) and
  // surfaces a toast when the sources are unreachable. The startup auto-check
  // and the shell "updates available" chip run off the same UpdateCheckContext.
  const handleManualCheck = React.useCallback(async (): Promise<void> => {
    const ok = await recheck({ force: true });
    if (!ok) {
      pushAlert({
        tone: 'warn',
        title: t('setup.updates.checkSkippedTitle'),
        message: t('setup.updates.checkSkippedMessage'),
      });
    }
  }, [recheck, pushAlert, t]);

  // Open the Updates sub-tab when the user clicks the shell's "updates available"
  // chip (works even when this view is mounting fresh from another top-level tab).
  React.useEffect(() => {
    if (!pendingUpdatesFocus) return;
    setSetupTab('updates');
    clearUpdatesFocus();
  }, [pendingUpdatesFocus, clearUpdatesFocus]);

  const pollStatus = React.useCallback(async (signal?: AbortSignal): Promise<void> => {
    try {
      const info = await fetchStatus(signal);
      if (signal?.aborted) return;
      setStatus(info);
    } catch {
      // ignore; setup tab can still show config data
    } finally {
      if (!signal?.aborted) {
        setStatusLoading(false);
      }
    }
  }, []);

  usePolling(pollStatus, { delay: 5000 });

  // Keep polling pairing state until paired (mirrors legacy behaviour).
  const pairingEnabled = Boolean(data) && !data?.config?.system?.audioserver?.paired;
  const pollPairing = React.useCallback(async (signal?: AbortSignal): Promise<number | void> => {
    try {
      const cfg = (await getConfig()) as SetupConfig;
      if (signal?.aborted) return undefined;
      setData(cfg);
      const nowPaired = Boolean(cfg.config?.system?.audioserver?.paired);
      if (!nowPaired) return 5000;
      return undefined;
    } catch {
      return 10000;
    }
  }, []);

  usePolling(pollPairing, { delay: 5000, enabled: pairingEnabled, immediate: false });

  // Sync config when pairing state changes (from status endpoint)
  React.useEffect(() => {
    if (!status) return;
    const statusPaired = Boolean(status.paired);
    const configPaired = Boolean(data?.config?.system?.audioserver?.paired);
    if (statusPaired === configPaired) return;

    let cancelled = false;
    const refresh = async () => {
      try {
        const fresh = (await getConfig()) as SetupConfig;
        if (!cancelled) setData(fresh);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      }
    };
    void refresh();
    return () => {
      cancelled = true;
    };
  }, [status, data]);

  const configuredMacId = data?.config?.system?.audioserver?.macId ?? '';
  const mixedGroupConfigured = data?.config?.groups?.mixedGroupEnabled;

  React.useEffect(() => {
    if (typeof mixedGroupConfigured === 'boolean') {
      setMixedGroupEnabled(mixedGroupConfigured);
    }
  }, [mixedGroupConfigured]);

  React.useEffect(() => {
    if (!ttsDirty) {
      const next = buildTtsDraft(data?.config);
      setTtsDraft(next);
      // Open the panel when it holds something, so a style set earlier — or in
      // config.json — is never hidden behind a toggle nobody thought to press.
      if (next.openai.instructions.trim() || next.openai.voiceByLanguage.length) {
        setTtsAdvancedOpen(true);
      }
    }
  }, [data?.config, ttsDirty]);

  const isPaired = Boolean(status?.paired);
  // No deployment mode anymore: "standalone" here just means Loxone is not connected.
  const standalone = data?.config?.system?.audioserver?.loxoneEnabled !== true;
  // Everything that only exists because a Miniserver is in the picture (pairing,
  // config push/CRC, Miniserver-backed auth) lives on its own Loxone tab. A
  // standalone install never sees that tab; a legacy config without an explicit
  // mode is treated as Loxone, matching the rest of the UI.
  const loxoneMode = !standalone;

  const globalCrossfadeSec = data?.config?.system?.audioserver?.crossfadeSec;

  React.useEffect(() => {
    setCrossfadeDraft(
      globalCrossfadeSec != null && globalCrossfadeSec > 0 ? String(globalCrossfadeSec) : '',
    );
  }, [globalCrossfadeSec]);

  // Switching a paired server to standalone (or loading a standalone config while
  // the Loxone tab was the last-used one) must not leave the user on a tab that
  // no longer exists.
  React.useEffect(() => {
    if (!loxoneMode && setupTab === 'loxone') {
      setSetupTab('config');
    }
  }, [loxoneMode, setupTab]);

  if (loading) {
    return (
      <div className="setup-layout">
        <div className="setup-shell panel setup-shell--placeholder">
          <InlineState kind="loading" title={t('setup.loading.title')} message={t('setup.loading.message')} />
        </div>
      </div>
    );
  }
  if (error) {
    return (
      <div className="setup-layout">
        <div className="setup-shell panel setup-shell--placeholder">
          <InlineState
            kind="error"
            title={t('setup.errorState.title')}
            message={error}
            action={{ label: t('setup.errorState.retry'), onClick: () => void refreshConfig() }}
          />
        </div>
      </div>
    );
  }

  const cfg: RootConfig = data?.config ?? {};
  const system = cfg.system ?? {};
  const miniserver = system.miniserver ?? {};
  const audioserver = system.audioserver ?? {};
  const miniserverIp = miniserver.ip ?? '—';
  const miniserverSerial = miniserver.serial ?? '—';
  const audioServerIp = audioserver.ip ?? '—';
  const lastUpdatedRaw =
    typeof cfg.updatedAt === 'string'
      ? cfg.updatedAt
      : typeof status?.timestamp === 'string'
        ? status.timestamp
        : null;
  const lastUpdated = formatTimestamp(lastUpdatedRaw);
  const configCrc =
    cfg.crc32 ??
    cfg.rawAudioConfig?.crc32 ??
    null;

  const contentConfig = cfg.content ?? {};
  const versionLabel = status?.version ?? status?.apiVersion ?? '—';
  const uptimeLabel = formatDuration(status?.uptime);
  const serverName = audioserver.name || status?.name || t('setup.server.title');
  const crossfadeActive = Number(crossfadeDraft) > 0;
  // Zone/extension counts are what the Miniserver pushed down, so they belong
  // to the sync picture on the Loxone tab.
  const zonesCount =
    typeof status?.zones === 'number'
      ? status.zones
      : Array.isArray(cfg.zones)
        ? cfg.zones.length
        : 0;
  const extensionCount = Array.isArray(audioserver.extensions) ? audioserver.extensions.length : 0;
  const isContainerized = status?.containerized !== false;
  // What this build is, next to how it runs. Running from a working copy the
  // channel is derived from the branch, so naming both would say it twice —
  // the channel is appended only when it adds something the branch does not.
  const buildChannel = status?.buildChannel;
  const gitBranch = status?.gitBranch;
  const runtimeBase = isContainerized
    ? t('setup.diagnostics.runtimeDocker')
    : gitBranch
      ? t('setup.diagnostics.runtimeGitBranch', { branch: gitBranch })
      : t('setup.diagnostics.runtimeStandalone');
  const runtimeLabel =
    buildChannel && buildChannel !== gitBranch ? `${runtimeBase} · ${buildChannel}` : runtimeBase;
  // The server-core update always swaps dist/ in place; the only difference is
  // whether the deployment restarts itself (containerized / supervised) or the
  // user has to restart the service to load the new code.
  const restartSupervised = status?.restartSupervised === true;
  const coreUpdateHint = restartSupervised
    ? t('setup.updates.coreUpdateAuto')
    : t('setup.updates.coreUpdateManual');
  const coreComparison =
    latestCoreRelease && versionLabel !== '—' ? compareSemver(versionLabel, latestCoreRelease) : null;
  const coreIsPrerelease = typeof versionLabel === 'string' && versionLabel.includes('-');
  const corePrereleaseComparison =
    coreIsPrerelease && latestCorePrerelease && versionLabel !== '—'
      ? compareSemver(versionLabel, latestCorePrerelease)
      : null;
  // What the server says it would install is the answer when it gives one. The releases
  // above are what GitHub lists, and on a dev build the offer is neither of them.
  const coreOffered = latest.coreOffered;
  // The channel this install follows, from the server when it says so and otherwise from
  // what the build calls itself.
  const coreChannel = latest.coreChannel ?? status?.buildChannel ?? null;
  // The version the Update button installs: what the server offers this install, and on
  // older servers, which offer nothing, the newest release of the channel it is on.
  const coreTarget = coreOffered ?? (coreIsPrerelease ? latestCorePrerelease : latestCoreRelease);
  const coreOutdated = coreOffered
    ? versionLabel !== '—' && compareSemver(versionLabel, coreOffered) === -1
    : coreComparison === -1 || corePrereleaseComparison === -1;
  /*
   * What each bundle is offered, decided the same way the server decides it: the channel
   * comes from the core, and within it the newest release this core satisfies wins. When
   * none does, the newest is still named along with the core it needs — a card that reads
   * "up to date" while a newer bundle exists helps nobody.
   */
  const uiInstalled = status?.adminUi?.installed ?? __APP_VERSION__;
  // A dev server installs the newest bundle whatever it asks for, so the console must not
  // stand in front of that button naming a requirement nobody is going to enforce.
  const ignoreMinimums = status?.buildChannel === 'dev';
  const uiTrack = webAppTrack({
    installed: uiInstalled,
    coreVersion: versionLabel === '—' ? '' : versionLabel,
    stable: latestUiRelease,
    stableMinCore: latest.uiMinCore,
    prerelease: latest.uiPrerelease,
    prereleaseMinCore: latest.uiPrereleaseMinCore,
    ignoreMinimums,
  });
  const uiOutdated = uiTrack.outdated && !uiTrack.blockedBy;
  const sonnUiInstalled = status?.sonnUi?.installed ?? null;
  const sonnUiTrack = webAppTrack({
    installed: sonnUiInstalled,
    coreVersion: versionLabel === '—' ? '' : versionLabel,
    stable: latestSonnUiRelease,
    stableMinCore: latest.sonnUiMinCore,
    prerelease: latest.sonnUiPrerelease,
    prereleaseMinCore: latest.sonnUiPrereleaseMinCore,
    ignoreMinimums,
  });
  const sonnUiOutdated = Boolean(sonnUiInstalled) && sonnUiTrack.outdated && !sonnUiTrack.blockedBy;
  /*
   * The other direction: this core wants a newer console than the one rendering this page.
   * Nothing can block that — the bundle is already installed and serving — so it is said
   * out loud instead, next to the button that fixes it.
   */
  const consoleTooOld = !satisfiesMin(uiInstalled, status?.requires?.adminUi);
  const sonnUiTooOld =
    Boolean(sonnUiInstalled) && !satisfiesMin(sonnUiInstalled, status?.requires?.sonnUi);
  /*
   * And the reverse of the reverse: a bundle on disk that outgrew its core. Only reachable
   * by downgrading the core or by a build-time fetch, since the update preflight refuses it
   * — but silence in that state would be a console quietly failing with no explanation.
   */
  const consoleAheadOfCore = status?.adminUi?.satisfied === false;
  const sonnUiAheadOfCore = status?.sonnUi?.satisfied === false;
  const componentOutdated = componentPackageNames(status, latest).some((name) => {
    const current = status?.packages?.[name]?.installed;
    const latestVer = componentLatest[name];
    return current && latestVer ? compareSemver(current, latestVer) === -1 : false;
  });
  const hasUpdates = Boolean(coreOutdated || uiOutdated || sonnUiOutdated || componentOutdated);
  const updatesCheckedLabel = updatesCheckedAt ? formatTimestamp(updatesCheckedAt) ?? updatesCheckedAt : null;
  const updatesSummaryTone = !updatesCheckedAt ? 'neutral' : hasUpdates ? 'warn' : 'ok';
  const updatesCheckedAgo = formatRelativeTime(updatesCheckedAt, i18n.language);
  const updatesCheckedText = !updatesCheckedAt
    ? null
    : updatesCheckedAgo
      ? t('setup.updates.checkedAgo', { value: updatesCheckedAgo })
      : t('setup.updates.checkedJustNow');
  const ttsMqttPort = Number(ttsDraft.loxberry.mqttPort);
  const ttsProviderValid =
    ttsDraft.type === 'internal'
      ? true
      : ttsDraft.type === 'loxberry-tts'
        ? ttsDraft.loxberry.host.trim().length > 0 &&
          Number.isInteger(ttsMqttPort) &&
          ttsMqttPort > 0 &&
          ttsMqttPort <= 65535
        : isHttpUrl(ttsDraft.openai.baseUrl);
  const ttsCurrentProvider =
    contentConfig.tts?.provider?.type === 'loxberry-tts'
      ? t('setup.tts.currentLoxBerry')
      : contentConfig.tts?.provider?.type === 'openai-tts'
        ? t('setup.tts.currentOpenAi')
        : t('setup.tts.currentInternal');
  const showTtsValidation = ttsDirty && !ttsProviderValid;
  // Mirrors the server-side warning: tts-1 (also what an empty model falls back
  // to) drops instructions silently, so say so where the style is typed in.
  const ttsInstructionsIgnored =
    ttsDraft.openai.instructions.trim().length > 0 &&
    /^tts-1(-|$)/i.test(ttsDraft.openai.model.trim() || 'tts-1');
  const ttsValidationMessage =
    ttsDraft.type === 'openai-tts' ? t('setup.tts.validationOpenAi') : t('setup.tts.validation');

  const componentRows = componentPackageNames(status, latest).map((name) => {
    const latestVer = componentLatest[name] ?? null;
    const pkgInfo = status?.packages?.[name];
    const installed = pkgInfo?.installed ?? null;
    const declared = pkgInfo?.declared ?? null;
    const isOutdated = installed && latestVer ? compareSemver(installed, latestVer) === -1 : false;
    return { name, latest: latestVer, installed, declared, isOutdated };
  })
    .sort((a, b) => {
      if (a.isOutdated === b.isOutdated) return a.name.localeCompare(b.name);
      return a.isOutdated ? -1 : 1;
    });
  const componentsOutdatedCount = componentRows.filter((row) => row.isOutdated).length;
  const componentsInstalledCount = componentRows.filter((row) => row.installed).length;
  const componentsPanelOpen = componentsOpen ?? componentsOutdatedCount > 0;
  const updatesCount =
    (coreOutdated ? 1 : 0) + (uiOutdated ? 1 : 0) + (sonnUiOutdated ? 1 : 0) + componentsOutdatedCount;
  const updatesHeadline = !updatesCheckedAt
    ? t('setup.updates.notChecked')
    : updatesCount > 0
      ? t('setup.updates.availableCount', { count: updatesCount })
      : t('setup.updates.allUpToDate');

  const coreCurrentTag = versionLabel !== '—' ? normalizeTag(versionLabel) : '';
  const coreLatestPrereleaseTag = latestCorePrerelease ? normalizeTag(latestCorePrerelease) : '';
  const coreMatchesLatestPrerelease = Boolean(
    coreIsPrerelease &&
    coreCurrentTag &&
    coreLatestPrereleaseTag &&
    coreCurrentTag === coreLatestPrereleaseTag,
  );
  const coreTone = coreOffered
    ? coreOutdated
      ? 'warn'
      : 'ok'
    : !latestCoreRelease
      ? 'neutral'
      : coreOutdated
        ? 'warn'
        : coreMatchesLatestPrerelease
        ? 'ok'
        : coreComparison === 1
          ? 'neutral'
          : 'ok';
  const coreLabel = coreOffered
    ? coreOutdated
      ? t('setup.updates.outdated')
      : t('setup.updates.upToDate')
    : !latestCoreRelease
      ? t('setup.updates.unknown')
      : coreOutdated
        ? t('setup.updates.outdated')
        : coreMatchesLatestPrerelease
        ? t('setup.updates.upToDate')
        : coreComparison === 1
          ? coreIsPrerelease
            ? t('setup.updates.preRelease')
            : t('setup.updates.ahead')
          : t('setup.updates.upToDate');
  // Combined badge for the Web tile (Admin UI + Sonn UI).
  const webOutdated = Boolean(uiOutdated || sonnUiOutdated);
  const webTone = webOutdated ? 'warn' : latestUiRelease || latestSonnUiRelease ? 'ok' : 'neutral';
  const webLabel = webOutdated
    ? t('setup.updates.outdated')
    : latestUiRelease || latestSonnUiRelease
      ? t('setup.updates.upToDate')
      : t('setup.updates.unknown');
  const componentsTone =
    componentsInstalledCount === 0 ? 'neutral' : componentsOutdatedCount > 0 ? 'warn' : 'ok';
  const componentsLabel =
    componentsInstalledCount === 0 ? t('setup.updates.unknown') : componentsOutdatedCount > 0 ? t('setup.updates.outdated') : t('setup.updates.upToDate');

  const coreBadgeTitle =
    !coreOffered && coreComparison === 1 && coreIsPrerelease
      ? t('setup.updates.preBadgeTitle')
      : undefined;

  async function handleAdminUiUpdate(): Promise<void> {
    if (adminUiUpdating) return;

    const releaseTag = uiTrack.latest ? `v${uiTrack.latest}` : undefined;
    const ok = await confirm({
      title: t('setup.updates.uiUpdateConfirm'),
      message: t('setup.updates.uiUpdateMessage', { release: releaseTag ? ` (${releaseTag})` : '' }),
      confirmLabel: adminUiUpdatedAt ? t('setup.updates.uiUpdateAgain') : t('setup.updates.uiUpdateOk'),
      cancelLabel: t('setup.updates.uiUpdateCancel'),
    });
    if (!ok) return;

    setAdminUiUpdating(true);
    setAdminUiUpdatedAt(null);
    setAdminUiUpdateRelease(null);
    try {
      const result = await updateAdminUi(releaseTag);
      setAdminUiUpdatedAt(result.updatedAt ?? new Date().toISOString());
      setAdminUiUpdateRelease(result.release ?? releaseTag ?? 'latest');
      pushAlert({
        tone: 'success',
        title: t('setup.updates.uiUpdatedTitle'),
        message: t('setup.updates.uiUpdatedMessage'),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.updates.uiUpdateFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.updates.uiUpdateFailedMessage'),
      });
    } finally {
      setAdminUiUpdating(false);
    }
  }

  function handleAdminUiReload(): void {
    const url = new URL(window.location.href);
    url.searchParams.set('r', String(Date.now()));
    window.location.href = url.toString();
  }

  async function handleSonnUiUpdate(): Promise<void> {
    if (sonnUiUpdating) return;

    const releaseTag = sonnUiTrack.latest ? `v${sonnUiTrack.latest}` : undefined;
    const ok = await confirm({
      title: t('setup.updates.playerUpdateConfirm'),
      message: t('setup.updates.playerUpdateMessage', { release: releaseTag ? ` (${releaseTag})` : '' }),
      confirmLabel: sonnUiUpdatedAt ? t('setup.updates.uiUpdateAgain') : t('setup.updates.uiUpdateOk'),
      cancelLabel: t('setup.updates.uiUpdateCancel'),
    });
    if (!ok) return;

    setSonnUiUpdating(true);
    setSonnUiUpdatedAt(null);
    setSonnUiUpdateRelease(null);
    try {
      const result = await updateSonnUi(releaseTag);
      setSonnUiUpdatedAt(result.updatedAt ?? new Date().toISOString());
      setSonnUiUpdateRelease(result.release ?? releaseTag ?? 'latest');
      pushAlert({
        tone: 'success',
        title: t('setup.updates.playerUpdatedTitle'),
        message: t('setup.updates.playerUpdatedMessage'),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.updates.playerUpdateFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.updates.playerUpdateFailedMessage'),
      });
    } finally {
      setSonnUiUpdating(false);
    }
  }

  // Loaded when the chooser is first opened, not with the page: it is the whole list of
  // published versions, and most visits to this tab never ask for it.
  async function loadServerVersions(): Promise<void> {
    if (serverVersionsState === 'loading' || serverVersions) return;
    setServerVersionsState('loading');
    try {
      const list = await fetchServerVersions();
      setServerVersions(list);
      setServerVersionsState('idle');
    } catch {
      setServerVersionsState('failed');
    }
  }

  async function handleServerUpdate(chosenVersion?: string): Promise<void> {
    if (serverUpdating) return;

    // The version the server offers this install, or the one picked from the list. Older
    // servers offer nothing, and there the channel the UI resolved stands in: a prerelease
    // install targets the latest pre, otherwise the latest stable. The backend re-resolves
    // when no tag is given, so an unknown target simply falls through to channel detection.
    const target = chosenVersion ?? coreTarget;
    const releaseTag = target ? `v${target}` : undefined;
    const chosenEntry = chosenVersion
      ? listedVersions.find((entry) => entry.version === chosenVersion)
      : undefined;
    const goesBack = Boolean(
      chosenVersion &&
        versionLabel !== '—' &&
        (chosenEntry && serverVersions
          ? isOlderCore(chosenEntry, serverVersions.running, listedVersions)
          : compareSemver(chosenVersion, versionLabel) === -1),
    );
    // A beta or dev build picked from the list on a steadier channel says so first: it can be
    // chosen, but staying on stable is what we recommend.
    const riskier = chosenEntry
      ? riskierChannel(chosenEntry.channel, coreChannel ?? serverVersions?.channel)
      : null;
    const channelWarning = riskier
      ? `${t(riskier === 'dev' ? 'setup.updates.serverChannelDev' : 'setup.updates.serverChannelBeta', {
          version: chosenVersion,
        })} `
      : '';
    const ok = await confirm(
      goesBack
        ? {
            title: t('setup.updates.serverGoBackConfirm', { version: chosenVersion }),
            message:
              channelWarning +
              t('setup.updates.serverGoBackMessage', { version: chosenVersion, running: versionLabel }),
            confirmLabel: t('setup.updates.installVersion'),
            cancelLabel: t('setup.updates.uiUpdateCancel'),
          }
        : {
            title: t('setup.updates.serverUpdateConfirm'),
            message:
              channelWarning +
              (restartSupervised
                ? t('setup.updates.serverUpdateMessageAuto', { release: releaseTag ? ` (${releaseTag})` : '' })
                : t('setup.updates.serverUpdateMessageManual', { release: releaseTag ? ` (${releaseTag})` : '' })),
            confirmLabel: t('setup.updates.uiUpdateOk'),
            cancelLabel: t('setup.updates.uiUpdateCancel'),
          },
    );
    if (!ok) return;

    setServerUpdating(true);
    setServerUpdatedAt(null);
    try {
      const result = await updateServer(releaseTag);
      setServerUpdatedAt(result.updatedAt ?? new Date().toISOString());
      if (result.willRestart) {
        pushAlert({
          tone: 'success',
          title: t('setup.updates.serverUpdatedTitle'),
          message: t('setup.updates.serverRestartingMessage'),
        });
      } else {
        pushAlert({
          tone: 'warn',
          title: t('setup.updates.serverUpdatedTitle'),
          message: t('setup.updates.serverRestartManualMessage'),
        });
      }
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.updates.serverUpdateFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.updates.serverUpdateFailedMessage'),
      });
    } finally {
      setServerUpdating(false);
    }
  }

  // One row of the Updates list: what it is, which version runs, and what can be done about
  // it. Every part of the AudioServer reads the same way, so the eye only has to find the
  // row that offers something. A row with `toggle` is a button that opens `panel` below it.
  function renderUpdateRow(cfg: {
    icon: React.ReactNode;
    name: string;
    desc: string;
    version?: React.ReactNode;
    action?: React.ReactNode;
    /** Said under the row: what an update does, or what went wrong with the last one. */
    note?: React.ReactNode;
    toggle?: { open: boolean; onToggle: () => void };
    panel?: React.ReactNode;
  }): JSX.Element {
    const cells = (
      <>
        <span className="setup-upd-row__icon" aria-hidden="true">
          {cfg.icon}
        </span>
        <span className="setup-upd-row__info">
          <span className="setup-upd-row__name">{cfg.name}</span>
          <span className="setup-upd-row__desc">{cfg.desc}</span>
        </span>
        <span className="setup-upd-row__version">{cfg.version}</span>
        <span className="setup-upd-row__action">{cfg.action}</span>
        {/* Its column is there in every row, so the states line up whether or not a row opens. */}
        <span className="setup-upd-row__chevron" aria-hidden="true">
          {cfg.toggle ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="9 6 15 12 9 18" />
            </svg>
          ) : null}
        </span>
      </>
    );
    return (
      <li className="setup-upd-row">
        {cfg.toggle ? (
          <button
            type="button"
            className="setup-upd-row__main setup-upd-row__main--toggle"
            aria-expanded={cfg.toggle.open}
            onClick={cfg.toggle.onToggle}
          >
            {cells}
          </button>
        ) : (
          <div className="setup-upd-row__main">{cells}</div>
        )}
        {cfg.note ? <div className="setup-upd-row__note">{cfg.note}</div> : null}
        {cfg.toggle?.open && cfg.panel ? <div className="setup-upd-row__panel">{cfg.panel}</div> : null}
      </li>
    );
  }

  // The state of a row that has nothing to press: a tick when it is current, amber when
  // something stands in the way, plain text when there is nothing to say either way.
  function renderUpdateStatus(tone: 'ok' | 'warn' | 'neutral', label: string, title?: string): JSX.Element {
    return (
      <span className={`setup-upd-status setup-upd-status--${tone}`} title={title}>
        {tone === 'ok' ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        ) : null}
        {label}
      </span>
    );
  }

  // The installed version, and the one an update leads to when there is one. A version that
  // has release notes links to them.
  function renderUpdateVersion(cfg: {
    current: string;
    currentHref?: string | null;
    channel?: string | null;
    next?: string | null;
    nextHref?: string | null;
  }): JSX.Element {
    return (
      <span className="setup-upd-ver">
        {cfg.currentHref && !cfg.next ? (
          <a href={cfg.currentHref} target="_blank" rel="noreferrer">
            {cfg.current}
          </a>
        ) : (
          <span className={cfg.next ? 'setup-upd-ver__old' : undefined}>{cfg.current}</span>
        )}
        {cfg.channel ? <span className={`setup-channel setup-channel--${cfg.channel}`}>{cfg.channel}</span> : null}
        {cfg.next ? (
          <>
            <span className="setup-upd-ver__arrow" aria-hidden="true">
              →
            </span>
            {cfg.nextHref ? (
              <a className="setup-upd-ver__new" href={cfg.nextHref} target="_blank" rel="noreferrer">
                {cfg.next}
              </a>
            ) : (
              <span className="setup-upd-ver__new">{cfg.next}</span>
            )}
          </>
        ) : null}
      </span>
    );
  }

  function renderUpdateButton(updating: boolean, onClick: () => void, disabled = false): JSX.Element {
    return (
      <button
        type="button"
        className="setup-btn setup-btn--primary"
        disabled={updating || disabled}
        onClick={onClick}
      >
        {updating ? <span className="setup-upd-spinner" aria-hidden="true" /> : null}
        {updating ? t('setup.updates.updating') : t('setup.updates.update')}
      </button>
    );
  }

  // One web app (Admin UI / Sonn UI) as a row of the Updates list: an Update button when a
  // newer bundle can be installed, a Reload button just after the console replaced itself,
  // a tick when the latest is known and matches, and "unknown" before a check.
  function renderWebApp(cfg: {
    name: string;
    desc: string;
    icon: React.ReactNode;
    current: string;
    latest: string | null;
    releasesUrl: string;
    canUpdate: boolean;
    updating: boolean;
    updatedAt: string | null;
    onUpdate: () => void;
    onReload?: () => void;
    /** The core version a newer release needs, when that is what stands in the way. */
    blockedBy?: string | null;
    /** Said when the bundle on disk is the wrong one for this core, either way round. */
    warning?: string | null;
  }): JSX.Element {
    const pending = Boolean(cfg.latest) && (cfg.canUpdate || Boolean(cfg.blockedBy)) && !cfg.updatedAt;
    return renderUpdateRow({
      icon: cfg.icon,
      name: cfg.name,
      desc: cfg.desc,
      version: renderUpdateVersion({
        current: cfg.current,
        currentHref: cfg.latest ? cfg.releasesUrl : null,
        next: pending ? `v${cfg.latest}` : null,
        nextHref: cfg.releasesUrl,
      }),
      action: cfg.updatedAt ? (
        cfg.onReload ? (
          <button type="button" className="setup-btn setup-btn--primary" onClick={cfg.onReload}>
            {t('setup.updates.reload')}
          </button>
        ) : (
          renderUpdateStatus('ok', t('setup.updates.updated'))
        )
      ) : cfg.blockedBy ? (
        // Not a disabled button: a control that cannot be pressed still reads as an
        // offer. The sentence says what to do instead, and the core's own row above is
        // where doing it starts.
        renderUpdateStatus(
          'warn',
          t('setup.updates.needsCore', { version: cfg.blockedBy }),
          t('setup.updates.needsCoreTitle', { version: cfg.blockedBy }),
        )
      ) : cfg.canUpdate ? (
        renderUpdateButton(cfg.updating, () => void cfg.onUpdate())
      ) : cfg.latest ? (
        renderUpdateStatus('ok', t('setup.updates.upToDate'))
      ) : (
        renderUpdateStatus('neutral', t('setup.updates.unknown'))
      ),
      note: cfg.warning ? <p className="setup-update__notice">{cfg.warning}</p> : null,
    });
  }

  async function handleComponentUpdate(name: string, latest: string | null): Promise<void> {
    if (!latest || componentUpdatingByName[name]) return;

    const ok = await confirm({
      title: t('setup.updates.componentUpdateConfirm'),
      message: t(
        restartSupervised ? 'setup.updates.componentUpdateMessageAuto' : 'setup.updates.componentUpdateMessage',
        { name, version: latest },
      ),
      confirmLabel: t('setup.updates.update'),
      cancelLabel: t('setup.updates.uiUpdateCancel'),
    });
    if (!ok) return;

    setComponentUpdatingByName((prev) => ({ ...prev, [name]: true }));
    try {
      const result = await updateComponentPackage(name, latest);
      await pollStatus();
      const installedVersion = result.installed ?? latest;
      if (installedVersion) patchComponentLatest(name, installedVersion);
      // A package the server has loaded stays loaded until the process starts again: the server
      // restarts itself where something brings it back, and otherwise the user has to.
      const version = result.installed ? `v${result.installed}` : t('setup.updates.updated');
      const key = result.willRestart
        ? 'setup.updates.componentRestartingMessage'
        : result.restartRequired === false
          ? 'setup.updates.componentUpdatedMessage'
          : 'setup.updates.componentRestartManualMessage';
      pushAlert({
        tone: result.willRestart || result.restartRequired === false ? 'success' : 'warn',
        title: t('setup.updates.componentUpdatedTitle'),
        message: t(key, { name, version }),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.updates.componentUpdateFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.updates.componentUpdateFailedDefault', { name }),
      });
    } finally {
      setComponentUpdatingByName((prev) => ({ ...prev, [name]: false }));
    }
  }

  async function handleEventSoundFileUpload(file: File | null): Promise<void> {
    if (!file || eventSoundUploading) {
      return;
    }
    setEventSoundFilename(file.name);
    setEventSoundUploading(true);
    try {
      const base64 = await fileToBase64(file);
      await uploadEventSound(file.name, base64);
      setEventSoundFilename('');
      pushAlert({
        tone: 'success',
        title: t('setup.actions.uploadCompleteTitle'),
        message: t('setup.actions.uploadCompleteMessage', { name: file.name }),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.uploadFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.uploadFailedDefault'),
      });
    } finally {
      setEventSoundUploading(false);
    }
  }

  async function handleTtsSave(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (ttsSaving || !ttsProviderValid) {
      return;
    }
    setTtsSaving(true);
    try {
      await updateContentConfig({
        tts:
          ttsDraft.type === 'internal'
            ? {
                provider: { type: 'internal' },
                fallbackToInternal: true,
              }
            : {
                provider:
                  ttsDraft.type === 'loxberry-tts'
                    ? {
                        type: 'loxberry-tts',
                        enabled: true,
                        host: ttsDraft.loxberry.host.trim(),
                        mqttPort: ttsMqttPort,
                        protocol: ttsDraft.loxberry.protocol,
                        username: ttsDraft.loxberry.username.trim() || undefined,
                        password: ttsDraft.loxberry.password || undefined,
                      }
                    : {
                        type: 'openai-tts',
                        enabled: true,
                        baseUrl: ttsDraft.openai.baseUrl.trim(),
                        apiKey: ttsDraft.openai.apiKey.trim() || undefined,
                        model: ttsDraft.openai.model.trim() || undefined,
                        voice: ttsDraft.openai.voice.trim() || undefined,
                        format: ttsDraft.openai.format,
                        instructions: ttsDraft.openai.instructions.trim() || undefined,
                        voiceByLanguage: collectVoiceByLanguage(ttsDraft.openai.voiceByLanguage),
                      },
                fallbackToInternal: ttsDraft.fallbackToInternal,
              },
      });
      const fresh = (await getConfig()) as SetupConfig;
      setData(fresh);
      setTtsDirty(false);
      pushAlert({
        tone: 'success',
        title: t('setup.actions.ttsSavedTitle'),
        message: t('setup.actions.ttsSavedMessage'),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.ttsFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.ttsFailedDefault'),
      });
    } finally {
      setTtsSaving(false);
    }
  }

  async function persistCrossfade(): Promise<void> {
    if (crossfadeSaving) return;
    const next = Number(crossfadeDraft);
    if (Number.isNaN(next) || next < 0) return;
    if (next === (globalCrossfadeSec ?? 0)) return;
    setCrossfadeSaving(true);
    try {
      await updateCrossfadeSec(next);
      const fresh = (await getConfig()) as SetupConfig;
      setData(fresh);
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.crossfadeFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.crossfadeFailedDefault'),
      });
    } finally {
      setCrossfadeSaving(false);
    }
  }

  async function toggleMixedGroups(next: boolean): Promise<void> {
    if (groupsSaving) return;
    setGroupsSaving(true);
    setMixedGroupEnabled(next);
    try {
      await updateGroupsConfig({ mixedGroupEnabled: next });
      const fresh = (await getConfig()) as SetupConfig;
      setData(fresh);
    } catch (err) {
      setMixedGroupEnabled(!next);
      pushAlert({
        tone: 'error',
        title: t('setup.actions.groupsFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.groupsFailedDefault'),
      });
    } finally {
      setGroupsSaving(false);
    }
  }

  // One-click snapshot for bug reports: everything support usually has to ask for.
  async function handleCopyDiagnostics(): Promise<void> {
    const lines = [
      `mode:      ${standalone ? 'standalone' : 'loxone'}`,
      `server:    ${serverName}`,
      `core:      ${versionLabel}`,
      `admin ui:  ${__APP_VERSION__}`,
      `sonn ui:   ${status?.sonnUi?.installed ?? '—'}`,
      `runtime:   ${runtimeLabel}`,
      `uptime:    ${uptimeLabel || '—'}`,
      `host:      ${audioServerIp}`,
      `serial:    ${configuredMacId || '—'}`,
      `zones:     ${zonesCount}`,
    ];
    if (!standalone) {
      lines.push(
        `paired:    ${isPaired ? 'yes' : 'no'}`,
        `miniserver:${miniserverIp} · ${miniserverSerial}`,
        `config crc:${configCrc ?? '—'}`,
      );
    }
    const ok = await copyText(lines.join('\n'));
    if (!ok) {
      pushAlert({
        tone: 'warn',
        title: t('setup.server.copyFailedTitle'),
        message: t('setup.server.copyFailedMessage'),
      });
      return;
    }
    setDiagnosticsCopied(true);
    window.setTimeout(() => setDiagnosticsCopied(false), 2000);
  }

  async function handleClearConfig(): Promise<void> {
    const ok = await confirm({
      title: t('setup.actions.clearConfirmTitle'),
      message: standalone
        ? t('setup.actions.clearConfirmMessage')
        : t('setup.actions.clearConfirmMessageLoxone'),
      confirmLabel: t('setup.actions.clearConfirmOk'),
      cancelLabel: t('setup.updates.uiUpdateCancel'),
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await clearServerConfig();
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.clearFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.clearFailedDefault'),
      });
      return;
    }
    // Hand off to App: it bounces the server (so the gate re-evaluates against the
    // now-empty config and Loxone stays down) and shows the "resetting" screen,
    // then lands on the welcome screen automatically — no manual refresh.
    await resetServer();
  }

  async function handleImportConfig(file: File | null): Promise<void> {
    if (!file) return;
    try {
      const text = await file.text();
      const payload = JSON.parse(text);
      await importServerConfig(payload);
      pushAlert({
        tone: 'success',
        title: t('setup.actions.importedTitle'),
        message: t('setup.actions.importedMessage', { name: file.name }),
      });
      await refreshConfig();
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.importFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.importFailedDefault'),
      });
    }
  }

  function handleExportConfig(): void {
    try {
      const blob = new Blob([JSON.stringify(data?.config ?? {}, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `audioserver-config-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.exportFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.exportFailedDefault'),
      });
    }
  }

  async function handleRestart(): Promise<void> {
    if (restarting) return;
    const ok = await confirm({
      title: t('setup.actions.restartConfirmTitle'),
      message: t('setup.actions.restartConfirmMessage'),
      confirmLabel: t('setup.actions.restartConfirmOk'),
      cancelLabel: t('setup.updates.uiUpdateCancel'),
    });
    if (!ok) return;
    setRestarting(true);
    try {
      await reinitializeServer();
      pushAlert({
        tone: 'success',
        title: t('setup.actions.restartTriggeredTitle'),
        message: t('setup.actions.restartTriggeredMessage'),
      });
    } catch (err) {
      pushAlert({
        tone: 'error',
        title: t('setup.actions.restartFailedTitle'),
        message: err instanceof Error ? err.message : t('setup.actions.restartFailedDefault'),
      });
    } finally {
      setRestarting(false);
    }
  }

  // The Loxone tab sits right next to Config, but only when this server actually
  // talks to a Miniserver.
  const SETUP_TABS: Array<{ key: SetupTabKey; label: string }> = [
    { key: 'config', label: t('setup.tabs.config') },
    ...(loxoneMode ? ([{ key: 'loxone', label: t('setup.tabs.loxone') }] as const) : []),
    { key: 'system', label: t('setup.tabs.system') },
    // Before Updates because it is a thing to set up, not a thing to check.
    { key: 'devices', label: t('setup.tabs.devices') },
    { key: 'updates', label: t('setup.tabs.updates') },
  ];

  const subTabKey = setupTab;
  const subTabLabel = t(`setup.tabs.${subTabKey}`);
  const subTabTitle = t(`setup.titles.${subTabKey}`);
  const subTabSubtitle = t(`setup.subtitles.${subTabKey}`);

  return (
    <div className="setup-layout">
      <header className="setup-head">
        <div className="setup-head__main">
          <p className="setup-eyebrow">{t('setup.eyebrowPrefix', { label: subTabLabel })}</p>
          <h1 className="setup-title">{subTabTitle}</h1>
          <p className="setup-subtitle">{subTabSubtitle}</p>
        </div>
      </header>

      <SubTabs
        ariaLabel={t('setup.tabs.ariaLabel')}
        active={setupTab}
        onChange={setSetupTab}
        tabs={SETUP_TABS.map((tab) => ({
          key: tab.key,
          label: tab.label,
          badge: tab.key === 'updates' && hasUpdates ? '·' : undefined,
        }))}
      />

      <SubPanel key={displayedSetupTab} isLeaving={setupPanelLeaving}>

      {displayedSetupTab === 'config' ? (
        <>
          <div className="setup-grid">
          {/* ===== Identity strip (what this server is, at a glance) ===== */}
          <section className="setup-section setup-section--full setup-upd-hero setup-upd-hero--ok">
            <span className="setup-upd-hero__icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {ROW_ICONS.wave}
              </svg>
            </span>
            <div className="setup-upd-hero__text">
              <h2 className="setup-upd-hero__title">{serverName}</h2>
              <p className="setup-upd-hero__sub">
                {standalone ? t('setup.server.desc') : t('setup.server.descLoxone')}
              </p>
            </div>
            <button
              type="button"
              className="setup-btn"
              onClick={() => void handleCopyDiagnostics()}
              title={t('setup.server.copyHint')}
            >
              {diagnosticsCopied ? t('setup.server.copied') : t('setup.server.copy')}
            </button>

            <div className="setup-facts">
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.server.rowMode')}</span>
                <span className="setup-facts__value setup-status">
                  {standalone ? t('setup.server.statusStandalone') : t('setup.server.statusLoxone')}
                </span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.server.rowHost')}</span>
                <span className="setup-facts__value">{audioServerIp}</span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.server.rowSerial')}</span>
                <span className="setup-facts__value">{configuredMacId || '—'}</span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.diagnostics.runtime')}</span>
                <span className="setup-facts__value setup-facts__value--muted">{runtimeLabel}</span>
              </div>
            </div>
          </section>

          {/* ===== Playback behaviour (crossfade + grouping) ===== */}
          <section className="setup-section setup-section--full">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.playback.title')}</h2>
                <p className="setup-section__desc">
                  {t('setup.playback.desc')}
                </p>
              </div>
            </header>

            <div className="setup-rows">
              <div className="setup-row setup-row--icon">
                <RowIcon name="fade" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.crossfade.rowLabel')}</div>
                  <div className="setup-row__desc">
                    {t('setup.crossfade.rowDesc')}
                  </div>
                </div>
                <div className="setup-row__control">
                  <div className="setup-input" style={{ width: 150 }}>
                    <input
                      type="number"
                      min={0}
                      max={20}
                      value={crossfadeDraft}
                      placeholder="0"
                      aria-label={t('setup.crossfade.rowLabel')}
                      onChange={(event) => setCrossfadeDraft(event.target.value)}
                      onBlur={() => void persistCrossfade()}
                      disabled={crossfadeSaving}
                    />
                    <span className="setup-input__suffix">
                      {crossfadeActive ? t('setup.crossfade.seconds') : t('setup.crossfade.off')}
                    </span>
                  </div>
                </div>
              </div>

              <div className="setup-row setup-row--icon">
                <RowIcon name="group" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.groups.rowLabel')}</div>
                  <div className="setup-row__desc">
                    {t('setup.groups.rowDesc')}
                  </div>
                </div>
                <div className="setup-row__control">
                  <button
                    type="button"
                    className={`setup-toggle${mixedGroupEnabled ? ' is-on' : ''}`}
                    aria-label={t('setup.groups.rowLabel')}
                    aria-pressed={mixedGroupEnabled}
                    disabled={groupsSaving}
                    onClick={() => void toggleMixedGroups(!mixedGroupEnabled)}
                  />
                </div>
              </div>
            </div>

            <div className="setup-note">
              <InfoGlyph />
              <span>{t('setup.groups.note')}</span>
            </div>
          </section>

          {/* ===== Maintenance (restart, backup, wipe) ===== */}
          <section className="setup-section setup-section--full">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.maintenance.title')}</h2>
                <p className="setup-section__desc">
                  {t('setup.maintenance.desc')}
                </p>
              </div>
            </header>

            <div className="setup-rows">
              <div className="setup-row setup-row--icon">
                <RowIcon name="restart" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.maintenance.restartLabel')}</div>
                  <div className="setup-row__desc">{t('setup.maintenance.restartDesc')}</div>
                </div>
                <div className="setup-row__control">
                  <button
                    type="button"
                    className="setup-btn setup-btn--warn"
                    onClick={() => void handleRestart()}
                    disabled={restarting}
                  >
                    {restarting ? t('setup.server.restarting') : t('setup.server.restart')}
                  </button>
                </div>
              </div>

              <div className="setup-row setup-row--icon">
                <RowIcon name="backup" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.maintenance.backupLabel')}</div>
                  <div className="setup-row__desc">{t('setup.maintenance.backupDesc')}</div>
                </div>
                <div className="setup-row__control">
                  <button type="button" className="setup-btn" onClick={handleExportConfig}>
                    {t('setup.maintenance.exportAction')}
                  </button>
                  <button
                    type="button"
                    className="setup-btn"
                    onClick={() => importInputRef.current?.click()}
                  >
                    {t('setup.maintenance.importAction')}
                  </button>
                  <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    style={{ display: 'none' }}
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      event.target.value = '';
                      void handleImportConfig(file);
                    }}
                  />
                </div>
              </div>

              <div className="setup-row setup-row--icon setup-row--danger">
                <RowIcon name="trash" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.maintenance.clearLabel')}</div>
                  <div className="setup-row__desc">
                    {standalone ? t('setup.maintenance.clearDesc') : t('setup.maintenance.clearDescLoxone')}
                  </div>
                </div>
                <div className="setup-row__control">
                  <button
                    type="button"
                    className="setup-btn setup-btn--danger"
                    onClick={() => void handleClearConfig()}
                  >
                    {t('setup.maintenance.clearAction')}
                  </button>
                </div>
              </div>
            </div>
          </section>

          </div>
        </>
      ) : null}

      {displayedSetupTab === 'loxone' && loxoneMode ? (
        <>
          <div className="setup-grid">
          {/* ===== Connection: Miniserver ⇄ this server ===== */}
          <section
            className={`setup-section setup-section--full setup-upd-hero setup-upd-hero--${isPaired ? 'ok' : 'warn'}`}
          >
            <span className="setup-upd-hero__icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                {ROW_ICONS.link}
              </svg>
            </span>
            <div className="setup-upd-hero__text">
              <h2 className="setup-upd-hero__title">{t('setup.pairing.title')}</h2>
              <p className="setup-upd-hero__sub">
                {isPaired ? t('setup.pairing.descPaired') : t('setup.pairing.descUnpaired')}
              </p>
            </div>

            <div className={`setup-link${isPaired ? '' : ' setup-link--warn'}`}>
              <div className="setup-link__inner">
              <div className="setup-link__node">
                <span className="setup-link__icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="4" width="18" height="7" rx="1.5" />
                    <rect x="3" y="13" width="18" height="7" rx="1.5" />
                    <line x1="7" y1="7.5" x2="7" y2="7.5" />
                    <line x1="7" y1="16.5" x2="7" y2="16.5" />
                  </svg>
                </span>
                <span className="setup-link__name">{t('setup.pairing.rowMiniserver')}</span>
                <span className="setup-link__meta">{miniserverIp}</span>
                <span className="setup-link__meta">{miniserverSerial}</span>
              </div>

              <div className="setup-link__wire">
                <span className="setup-link__line setup-link__line--in" aria-hidden="true" />
                <span className={`setup-badge${isPaired ? ' setup-badge--ok' : ' setup-badge--warn'}`}>
                  {isPaired ? t('setup.pairing.statusPaired') : t('setup.pairing.statusAwaiting')}
                </span>
                <span className="setup-link__line setup-link__line--out" aria-hidden="true" />
              </div>

              <div className="setup-link__node setup-link__node--self">
                <span className="setup-link__icon" aria-hidden="true">
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                    <line x1="4" y1="10" x2="4" y2="14" />
                    <line x1="8.5" y1="7" x2="8.5" y2="17" />
                    <line x1="13" y1="4" x2="13" y2="20" />
                    <line x1="17.5" y1="8" x2="17.5" y2="16" />
                    <line x1="21" y1="11" x2="21" y2="13" />
                  </svg>
                </span>
                <span className="setup-link__name">{serverName}</span>
                <span className="setup-link__meta">{audioServerIp}</span>
                <span className="setup-link__meta">{configuredMacId || '—'}</span>
              </div>
              </div>
            </div>

            {!isPaired ? (
              <div className="setup-note">
                <InfoGlyph />
                <span>{t('setup.pairing.pairHint')}</span>
              </div>
            ) : null}
          </section>

          {/* ===== Configuration sync (the Miniserver owns this data) ===== */}
          <section className="setup-section setup-section--full">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.sync.title')}</h2>
                <p className="setup-section__desc">{t('setup.sync.desc')}</p>
              </div>
              <button
                type="button"
                className="setup-btn"
                onClick={() => void refreshConfig()}
                disabled={loading}
              >
                {t('setup.pairing.forceResync')}
              </button>
            </header>

            <div className="setup-facts">
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.pairing.rowLastSync')}</span>
                <span className="setup-facts__value setup-facts__value--muted">
                  {lastUpdated ?? t('setup.pairing.notAvailable')}
                </span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.diagnostics.configCrc')}</span>
                <span className="setup-facts__value">{configCrc ?? '—'}</span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.sync.zones')}</span>
                <span className="setup-facts__value">{zonesCount}</span>
              </div>
              <div className="setup-facts__item">
                <span className="setup-facts__label">{t('setup.sync.extensions')}</span>
                <span className="setup-facts__value">{extensionCount}</span>
              </div>
            </div>

            <div className="setup-note">
              <InfoGlyph />
              <span>{t('setup.sync.note')}</span>
            </div>
          </section>

          {/* ===== Unpair ===== */}
          <section className="setup-section setup-section--full">
            <div className="setup-rows setup-rows--solo">
              <div className="setup-row setup-row--icon setup-row--danger">
                <RowIcon name="unlink" />
                <div className="setup-row__info">
                  <div className="setup-row__label">{t('setup.unpair.rowLabel')}</div>
                  <div className="setup-row__desc">{t('setup.unpair.rowDesc')}</div>
                </div>
                <div className="setup-row__control">
                  <button
                    type="button"
                    className="setup-btn setup-btn--danger"
                    onClick={() => void handleClearConfig()}
                  >
                    {t('setup.pairing.unpair')}
                  </button>
                </div>
              </div>
            </div>
          </section>

          </div>
        </>
      ) : null}

      {displayedSetupTab === 'devices' ? <SonnClientsSection /> : null}

      {displayedSetupTab === 'system' ? (
        <>
          {/* ===== TTS provider ===== */}
          <section className="setup-section">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.tts.title')}</h2>
                <p className="setup-section__desc">
                  <Trans i18nKey="setup.tts.desc" values={{ provider: ttsCurrentProvider }} components={[<strong key="0" />]} />
                </p>
              </div>
            </header>

            <form onSubmit={(event) => void handleTtsSave(event)}>
              <div className="setup-tts-providers">
                <button
                  type="button"
                  className={`setup-tts-provider${ttsDraft.type === 'internal' ? ' is-selected' : ''}`}
                  onClick={() => {
                    setTtsDraft((prev) => ({ ...prev, type: 'internal' }));
                    setTtsDirty(true);
                  }}
                >
                  <span className="setup-tts-provider__name">{t('setup.tts.providerInternal')}</span>
                  <span className="setup-tts-provider__desc">{t('setup.tts.providerInternalDesc')}</span>
                </button>
                <button
                  type="button"
                  className={`setup-tts-provider${ttsDraft.type === 'loxberry-tts' ? ' is-selected' : ''}`}
                  onClick={() => {
                    setTtsDraft((prev) => ({ ...prev, type: 'loxberry-tts' }));
                    setTtsDirty(true);
                  }}
                >
                  <span className="setup-tts-provider__name">{t('setup.tts.providerLoxBerry')}</span>
                  <span className="setup-tts-provider__desc">{t('setup.tts.providerLoxBerryDesc')}</span>
                </button>
                <button
                  type="button"
                  className={`setup-tts-provider${ttsDraft.type === 'openai-tts' ? ' is-selected' : ''}`}
                  onClick={() => {
                    setTtsDraft((prev) => ({ ...prev, type: 'openai-tts' }));
                    setTtsDirty(true);
                  }}
                >
                  <span className="setup-tts-provider__name">{t('setup.tts.providerOpenAi')}</span>
                  <span className="setup-tts-provider__desc">{t('setup.tts.providerOpenAiDesc')}</span>
                </button>
              </div>

              {ttsDraft.type === 'openai-tts' ? (
                <div className="setup-rows">
                  <div className="setup-rows__group">{t('setup.tts.openaiGroupServer')}</div>
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.openaiBaseUrl')}</div>
                      <div className="setup-row__desc">{t('setup.tts.openaiBaseUrlDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input setup-tts-field">
                        <input
                          type="text"
                          value={ttsDraft.openai.baseUrl}
                          placeholder="http://localhost:8880/v1"
                          onChange={(event) => {
                            const next = event.target.value;
                            setTtsDraft((prev) => ({ ...prev, openai: { ...prev.openai, baseUrl: next } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.openaiApiKey')}</div>
                      <div className="setup-row__desc">{t('setup.tts.openaiApiKeyDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input setup-tts-field">
                        <input
                          type="password"
                          value={ttsDraft.openai.apiKey}
                          placeholder={t('setup.tts.openaiApiKeyPlaceholder')}
                          onChange={(event) => {
                            const next = event.target.value;
                            setTtsDraft((prev) => ({ ...prev, openai: { ...prev.openai, apiKey: next } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="setup-rows__group">{t('setup.tts.openaiGroupVoice')}</div>
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.openaiVoice')}</div>
                      <div className="setup-row__desc">{t('setup.tts.openaiVoiceDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input setup-tts-field">
                        <input
                          type="text"
                          value={ttsDraft.openai.voice}
                          placeholder="alloy"
                          onChange={(event) => {
                            const next = event.target.value;
                            setTtsDraft((prev) => ({ ...prev, openai: { ...prev.openai, voice: next } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.openaiModel')}</div>
                      <div className="setup-row__desc">{t('setup.tts.openaiModelDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input setup-tts-field">
                        <input
                          type="text"
                          value={ttsDraft.openai.model}
                          placeholder="tts-1"
                          onChange={(event) => {
                            const next = event.target.value;
                            setTtsDraft((prev) => ({ ...prev, openai: { ...prev.openai, model: next } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.openaiFormat')}</div>
                      <div className="setup-row__desc">{t('setup.tts.openaiFormatDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <select
                        className="setup-tts-field"
                        value={ttsDraft.openai.format}
                        onChange={(event) => {
                          const format = event.target.value as OpenAiTtsFormat;
                          setTtsDraft((prev) => ({ ...prev, openai: { ...prev.openai, format } }));
                          setTtsDirty(true);
                        }}
                      >
                        {OPENAI_TTS_FORMATS.map((format) => (
                          <option key={format} value={format}>
                            {format}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`setup-rows__group setup-rows__group--toggle${ttsAdvancedOpen ? ' is-open' : ''}`}
                    aria-expanded={ttsAdvancedOpen}
                    onClick={() => setTtsAdvancedOpen((open) => !open)}
                  >
                    <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="9 18 15 12 9 6" />
                    </svg>
                    {t('setup.tts.openaiAdvanced')}
                  </button>

                  <div className={`setup-adv-panel${ttsAdvancedOpen ? ' is-open' : ''}`}>
                    <div className="setup-adv-panel__inner">
                      <div className="setup-row setup-row--tall">
                        <div className="setup-row__info">
                          <div className="setup-row__label">{t('setup.tts.openaiInstructions')}</div>
                          <div className="setup-row__desc">{t('setup.tts.openaiInstructionsDesc')}</div>
                        </div>
                        <div className="setup-row__control">
                          <div className="setup-input setup-tts-field">
                            <textarea
                              rows={3}
                              value={ttsDraft.openai.instructions}
                              placeholder={t('setup.tts.openaiInstructionsPlaceholder')}
                              onChange={(event) => {
                                const instructions = event.target.value;
                                setTtsDraft((prev) => ({
                                  ...prev,
                                  openai: { ...prev.openai, instructions },
                                }));
                                setTtsDirty(true);
                              }}
                            />
                          </div>
                        </div>
                      </div>

                      {ttsInstructionsIgnored ? (
                        <div className="setup-note setup-note--tight setup-note--warn">
                          <InfoGlyph />
                          <span>{t('setup.tts.openaiInstructionsIgnored')}</span>
                        </div>
                      ) : null}

                      <div className="setup-row setup-row--tall">
                        <div className="setup-row__info">
                          <div className="setup-row__label">{t('setup.tts.openaiVoiceByLanguage')}</div>
                          <div className="setup-row__desc">{t('setup.tts.openaiVoiceByLanguageDesc')}</div>
                        </div>
                        <div className="setup-row__control">
                          <div className="setup-tts-voicemap setup-tts-field">
                            {ttsDraft.openai.voiceByLanguage.map((entry, index) => (
                              <div className="setup-tts-voicemap__row" key={index}>
                                <div className="setup-input setup-tts-voicemap__code">
                                  <input
                                    type="text"
                                    value={entry.code}
                                    placeholder="de"
                                    aria-label={t('setup.tts.openaiVoiceMapCode')}
                                    onChange={(event) => {
                                      const code = event.target.value;
                                      setTtsDraft((prev) => ({
                                        ...prev,
                                        openai: {
                                          ...prev.openai,
                                          voiceByLanguage: prev.openai.voiceByLanguage.map((row, i) =>
                                            i === index ? { ...row, code } : row,
                                          ),
                                        },
                                      }));
                                      setTtsDirty(true);
                                    }}
                                  />
                                </div>
                                <div className="setup-input setup-tts-voicemap__voice">
                                  <input
                                    type="text"
                                    value={entry.voice}
                                    placeholder="de_female"
                                    aria-label={t('setup.tts.openaiVoiceMapVoice')}
                                    onChange={(event) => {
                                      const voice = event.target.value;
                                      setTtsDraft((prev) => ({
                                        ...prev,
                                        openai: {
                                          ...prev.openai,
                                          voiceByLanguage: prev.openai.voiceByLanguage.map((row, i) =>
                                            i === index ? { ...row, voice } : row,
                                          ),
                                        },
                                      }));
                                      setTtsDirty(true);
                                    }}
                                  />
                                </div>
                                <button
                                  type="button"
                                  className="setup-iconbtn"
                                  title={t('setup.tts.openaiVoiceMapRemove')}
                                  aria-label={t('setup.tts.openaiVoiceMapRemove')}
                                  onClick={() => {
                                    setTtsDraft((prev) => ({
                                      ...prev,
                                      openai: {
                                        ...prev.openai,
                                        voiceByLanguage: prev.openai.voiceByLanguage.filter(
                                          (_, i) => i !== index,
                                        ),
                                      },
                                    }));
                                    setTtsDirty(true);
                                  }}
                                >
                                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
                                    <line x1="6" y1="6" x2="18" y2="18" />
                                    <line x1="18" y1="6" x2="6" y2="18" />
                                  </svg>
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="setup-btn setup-btn--small"
                              onClick={() => {
                                setTtsDraft((prev) => ({
                                  ...prev,
                                  openai: {
                                    ...prev.openai,
                                    voiceByLanguage: [
                                      ...prev.openai.voiceByLanguage,
                                      { code: '', voice: '' },
                                    ],
                                  },
                                }));
                                setTtsDirty(true);
                              }}
                            >
                              {t('setup.tts.openaiVoiceMapAdd')}
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              {ttsDraft.type === 'loxberry-tts' ? (
                <div className="setup-rows">
                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.mqttHost')}</div>
                      <div className="setup-row__desc">{t('setup.tts.mqttHostDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input" style={{ minWidth: 220 }}>
                        <input
                          type="text"
                          value={ttsDraft.loxberry.host}
                          placeholder="loxberry.local"
                          onChange={(event) => {
                            setTtsDraft((prev) => ({ ...prev, loxberry: { ...prev.loxberry, host: event.target.value } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.mqttPort')}</div>
                      <div className="setup-row__desc">{t('setup.tts.mqttPortDesc')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input" style={{ width: 140 }}>
                        <input
                          type="number"
                          value={ttsDraft.loxberry.mqttPort}
                          onChange={(event) => {
                            setTtsDraft((prev) => ({ ...prev, loxberry: { ...prev.loxberry, mqttPort: event.target.value } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.username')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input" style={{ minWidth: 200 }}>
                        <input
                          type="text"
                          value={ttsDraft.loxberry.username}
                          onChange={(event) => {
                            setTtsDraft((prev) => ({ ...prev, loxberry: { ...prev.loxberry, username: event.target.value } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="setup-row">
                    <div className="setup-row__info">
                      <div className="setup-row__label">{t('setup.tts.password')}</div>
                    </div>
                    <div className="setup-row__control">
                      <div className="setup-input" style={{ minWidth: 200 }}>
                        <input
                          type="password"
                          value={ttsDraft.loxberry.password}
                          onChange={(event) => {
                            setTtsDraft((prev) => ({ ...prev, loxberry: { ...prev.loxberry, password: event.target.value } }));
                            setTtsDirty(true);
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}

              <div className="setup-actions">
                <button
                  type="submit"
                  className="setup-btn setup-btn--primary"
                  disabled={ttsSaving || !ttsDirty || !ttsProviderValid}
                >
                  {ttsSaving ? t('setup.tts.saving') : t('setup.tts.saveTts')}
                </button>
                <button
                  type="button"
                  className="setup-btn"
                  onClick={() => {
                    const restored = buildTtsDraft(data?.config);
                    setTtsDraft(restored);
                    setTtsAdvancedOpen(
                      Boolean(restored.openai.instructions.trim()) ||
                        restored.openai.voiceByLanguage.length > 0,
                    );
                    setTtsDirty(false);
                  }}
                  disabled={!ttsDirty}
                >
                  {t('setup.tts.reset')}
                </button>
                {showTtsValidation ? (
                  <span style={{ color: 'var(--warn)', fontSize: 'var(--fs-xs)' }}>
                    {ttsValidationMessage}
                  </span>
                ) : null}
              </div>
            </form>
          </section>

          {/* ===== Event sounds upload ===== */}
          <section className="setup-section">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.events.title')}</h2>
                <p className="setup-section__desc">
                  {t('setup.events.descPrefix')}<code style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--fs-xs)', background: 'var(--surface)', padding: '1px 5px', borderRadius: 'var(--radius-xs)', color: 'var(--text-muted)' }}>playeventfile</code>{t('setup.events.descSuffix')}
                </p>
              </div>
            </header>

            <div className="setup-upload">
              <label className="setup-upload__btn">
                {eventSoundUploading ? t('setup.events.uploading') : t('setup.events.chooseFile')}
                <input
                  ref={eventSoundInputRef}
                  type="file"
                  accept="audio/mpeg,audio/mp3,.mp3"
                  disabled={eventSoundUploading}
                  onChange={(event) => {
                    const file = event.target.files?.[0] ?? null;
                    event.target.value = '';
                    void handleEventSoundFileUpload(file);
                  }}
                />
              </label>
              <span className="setup-upload__status">
                {eventSoundFilename || (eventSoundUploading ? t('setup.events.uploading') : t('setup.events.noFile'))}
              </span>
            </div>
            <p className="setup-upload__hint">
              {t('setup.events.hintPrefix')}<code>public/alerts/Event_Sounds</code>{t('setup.events.hintMid')}
              <code>audio/grouped/playeventfile/&lt;zone~vol&gt;/Event_Sounds/&lt;file&gt;</code>.
            </p>
          </section>

          {/* ===== Built-in alerts ===== */}
          <section className="setup-section">
            <header className="setup-section__head">
              <div className="setup-section__head-main">
                <h2 className="setup-section__title">{t('setup.alerts.title')}</h2>
                <p className="setup-section__desc">
                  {t('setup.alerts.desc')}
                </p>
              </div>
            </header>
            <div style={{ padding: '4px 18px 18px' }}>
              <AlertsManager />
            </div>
          </section>
        </>
      ) : null}

      {displayedSetupTab === 'updates' ? (
        <>
          <div className="setup-upd-retiring">
            <Banner
              tone="warn"
              title={t('setup.updates.retiringTitle')}
              message={t('setup.updates.retiringMessage')}
              actions={[
                {
                  label: t('setup.updates.retiringReport'),
                  onClick: () =>
                    window.open('https://github.com/sonn-audio/core/issues/new', '_blank', 'noopener,noreferrer'),
                },
                {
                  label: t('setup.updates.retiringOpen'),
                  onClick: () => window.location.assign('/ui/'),
                  primary: true,
                },
              ]}
            />
          </div>

          {/* The answer first: is there anything to do, and how fresh is that answer. */}
          <section className={`setup-section setup-upd-hero setup-upd-hero--${updatesSummaryTone}`}>
            <span className="setup-upd-hero__icon" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                {updatesSummaryTone === 'ok' ? (
                  <polyline points="20 6 9 17 4 12" />
                ) : updatesSummaryTone === 'warn' ? (
                  <>
                    <line x1="12" y1="19" x2="12" y2="5" />
                    <polyline points="5 12 12 5 19 12" />
                  </>
                ) : (
                  <>
                    <polyline points="23 4 23 10 17 10" />
                    <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                  </>
                )}
              </svg>
            </span>
            <div className="setup-upd-hero__text" role="status">
              <h2 className="setup-upd-hero__title">{updatesHeadline}</h2>
              <p className="setup-upd-hero__sub">
                {updatesCheckedText ? (
                  <>
                    <span title={updatesCheckedLabel ?? undefined}>{updatesCheckedText}</span>
                    {' · '}
                  </>
                ) : null}
                {t('setup.updates.autoCheck')}
              </p>
            </div>
            <button
              type="button"
              className="setup-btn"
              disabled={updatesChecking}
              onClick={() => void handleManualCheck()}
            >
              {updatesChecking ? <span className="setup-upd-spinner" aria-hidden="true" /> : null}
              {updatesChecking ? t('setup.checking') : t('setup.checkNow')}
            </button>
          </section>

          <section className="setup-section">
            <ul className="setup-upd-list">
              {/* Server core */}
              {renderUpdateRow({
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="20" height="7" rx="2" ry="2" />
                    <rect x="2" y="14" width="20" height="7" rx="2" ry="2" />
                    <line x1="6" y1="6.5" x2="6.01" y2="6.5" />
                    <line x1="6" y1="17.5" x2="6.01" y2="17.5" />
                  </svg>
                ),
                name: t('setup.updates.coreTitle'),
                desc: t('setup.updates.coreDesc'),
                version: renderUpdateVersion({
                  current: versionLabel !== '—' ? `v${versionLabel}` : '—',
                  channel: coreChannel,
                  next: coreOutdated && coreTarget && !serverUpdatedAt ? `v${coreTarget}` : null,
                  // A dev build is not a GitHub release, so there are no notes to link to.
                  nextHref:
                    coreOffered && coreChannel === 'dev'
                      ? null
                      : `https://github.com/sonn-audio/core/releases/tag/v${coreTarget}`,
                }),
                action: serverUpdatedAt ? (
                  restartSupervised ? (
                    <button type="button" className="setup-btn setup-btn--primary" onClick={handleAdminUiReload}>
                      {t('setup.updates.reload')}
                    </button>
                  ) : (
                    renderUpdateStatus('warn', t('setup.updates.restartNeeded'))
                  )
                ) : coreOutdated ? (
                  renderUpdateButton(serverUpdating, () => void handleServerUpdate())
                ) : (
                  renderUpdateStatus(coreTone, coreLabel, coreBadgeTitle)
                ),
                note:
                  status?.coreUpdateFailed || serverUpdatedAt || coreOutdated || !coreOffered ? (
                    <>
                      {status?.coreUpdateFailed ? (
                        <p className="setup-update__notice" role="status">
                          {t('setup.updates.coreUpdateFailed', {
                            version: status.coreUpdateFailed,
                            running: versionLabel,
                          })}
                        </p>
                      ) : null}
                      {serverUpdatedAt ? (
                        <p className="setup-update__hint">
                          {restartSupervised
                            ? t('setup.updates.serverRestartingMessage')
                            : t('setup.updates.serverRestartManualMessage')}
                        </p>
                      ) : coreOutdated ? (
                        <p className="setup-update__hint">{coreUpdateHint}</p>
                      ) : null}
                      {/* An older server names no version of its own to install, so what GitHub
                          lists is shown instead. */}
                      {!coreOffered ? (
                        <p className="setup-update__hint setup-upd-releases">
                          {latestCoreRelease ? (
                            <span>
                              {t('setup.updates.latestStable')}{' '}
                              <a
                                href={`https://github.com/sonn-audio/core/releases/tag/v${latestCoreRelease}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                v{latestCoreRelease}
                              </a>
                            </span>
                          ) : (
                            <a href="https://github.com/sonn-audio/core/releases" target="_blank" rel="noreferrer">
                              {t('setup.updates.viewReleases')}
                            </a>
                          )}
                          {(coreIsPrerelease || !latestCoreRelease) && latestCorePrerelease ? (
                            <span>
                              {t('setup.updates.latestPre')}{' '}
                              <a
                                href={`https://github.com/sonn-audio/core/releases/tag/v${latestCorePrerelease}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                v{latestCorePrerelease}
                              </a>
                            </span>
                          ) : null}
                        </p>
                      ) : null}
                    </>
                  ) : null,
              })}

              {renderWebApp({
                name: t('setup.updates.uiTitle'),
                desc: t('setup.updates.uiDesc'),
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="3" width="20" height="14" rx="2" ry="2" />
                    <line x1="8" y1="21" x2="16" y2="21" />
                    <line x1="12" y1="17" x2="12" y2="21" />
                  </svg>
                ),
                current: `v${uiInstalled}`,
                latest: uiTrack.latest,
                releasesUrl: uiTrack.latest
                  ? `https://github.com/sonn-audio/adminui/releases/tag/v${uiTrack.latest}`
                  : 'https://github.com/sonn-audio/adminui/releases',
                canUpdate: Boolean(uiOutdated),
                blockedBy: uiTrack.blockedBy,
                warning: consoleTooOld
                  ? t('setup.updates.consoleTooOld', { version: status?.requires?.adminUi ?? '' })
                  : consoleAheadOfCore
                    ? t('setup.updates.bundleAheadOfCore', { version: status?.adminUi?.minCore ?? '' })
                    : null,
                updating: adminUiUpdating,
                updatedAt: adminUiUpdatedAt,
                onUpdate: handleAdminUiUpdate,
                onReload: handleAdminUiReload,
              })}

              {renderWebApp({
                name: t('setup.updates.playerTitle'),
                desc: t('setup.updates.playerDesc'),
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                ),
                current: sonnUiInstalled ? `v${sonnUiInstalled}` : '—',
                latest: sonnUiTrack.latest,
                releasesUrl: sonnUiTrack.latest
                  ? `https://github.com/sonn-audio/sonnui/releases/tag/v${sonnUiTrack.latest}`
                  : 'https://github.com/sonn-audio/sonnui/releases',
                canUpdate: Boolean(sonnUiOutdated || (sonnUiTrack.latest && !sonnUiInstalled)),
                blockedBy: sonnUiTrack.blockedBy,
                warning: sonnUiTooOld
                  ? t('setup.updates.playerTooOld', { version: status?.requires?.sonnUi ?? '' })
                  : sonnUiAheadOfCore
                    ? t('setup.updates.bundleAheadOfCore', { version: status?.sonnUi?.minCore ?? '' })
                    : null,
                updating: sonnUiUpdating,
                updatedAt: sonnUiUpdatedAt,
                onUpdate: handleSonnUiUpdate,
              })}

              {/* Components: one row for all of them, each package a line inside it. Open by
                  itself when one of them has an update, since that is where its button is. */}
              {renderUpdateRow({
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" />
                    <polyline points="3.27 6.96 12 12.01 20.73 6.96" />
                    <line x1="12" y1="22.08" x2="12" y2="12" />
                  </svg>
                ),
                name: t('setup.updates.componentsTitle'),
                desc: t('setup.updates.componentsDesc'),
                version:
                  componentsInstalledCount > 0 ? (
                    <span className="setup-upd-ver setup-upd-ver--plain">
                      {t('setup.updates.componentsCount', { count: componentsInstalledCount })}
                    </span>
                  ) : null,
                action:
                  componentsOutdatedCount > 0
                    ? renderUpdateStatus('warn', t('setup.updates.updatesCount', { count: componentsOutdatedCount }))
                    : renderUpdateStatus(componentsTone, componentsLabel),
                toggle: {
                  open: componentsPanelOpen,
                  onToggle: () => setComponentsOpen(!componentsPanelOpen),
                },
                panel: (
                  <>
                    <ul className="setup-upd-sublist">
                      {componentRows.map((row) => (
                        <li key={row.name} className="setup-upd-sub">
                          <span className="setup-upd-sub__name">{row.name}</span>
                          {renderUpdateVersion({
                            current: row.installed ? `v${row.installed}` : '—',
                            next: row.isOutdated && row.latest ? `v${row.latest}` : null,
                          })}
                          <span className="setup-upd-sub__action">
                            {row.isOutdated
                              ? renderUpdateButton(Boolean(componentUpdatingByName[row.name]), () =>
                                  void handleComponentUpdate(row.name, row.latest),
                                )
                              : row.installed && row.latest
                                ? renderUpdateStatus('ok', t('setup.updates.upToDate'))
                                : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                ),
              })}
            </ul>
          </section>

          {/* Other versions of the core: closed by default, since most visits never need it. */}
          <section className="setup-section">
            <ul className="setup-upd-list">
              {renderUpdateRow({
                icon: (
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="1 4 1 10 7 10" />
                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                    <polyline points="12 7 12 12 15 14" />
                  </svg>
                ),
                name: t('setup.updates.otherVersions'),
                desc: t('setup.updates.otherVersionsDesc'),
                toggle: {
                  open: serverVersionsOpen,
                  onToggle: () => {
                    setServerVersionsOpen((open) => !open);
                    if (!serverVersionsOpen) void loadServerVersions();
                  },
                },
                panel: (
                    <div className="setup-versions__panel">
                      <p className="setup-update__hint">{t('setup.updates.chooseVersionHint')}</p>
                      {serverVersions ? (
                        <div className="setup-row">
                          <div className="setup-row__info">
                            <div className="setup-row__label">{t('setup.updates.showDevBuilds')}</div>
                            <div className="setup-row__desc">{t('setup.updates.showDevBuildsDesc')}</div>
                          </div>
                          <div className="setup-row__control">
                            <button
                              type="button"
                              className={`setup-toggle${showDevBuilds ? ' is-on' : ''}`}
                              aria-label={t('setup.updates.showDevBuilds')}
                              aria-pressed={showDevBuilds}
                              onClick={() => setShowDevBuilds(!showDevBuilds)}
                            />
                          </div>
                        </div>
                      ) : null}
                      {serverVersionsState === 'loading' ? (
                        <p className="setup-update__hint">{t('setup.updates.versionsLoading')}</p>
                      ) : serverVersionsState === 'failed' ? (
                        <div className="setup-versions__failed">
                          <span className="setup-update__hint">{t('setup.updates.versionsUnavailable')}</span>
                          <button
                            type="button"
                            className="setup-btn setup-btn--small"
                            onClick={() => void loadServerVersions()}
                          >
                            {t('setup.updates.retry')}
                          </button>
                        </div>
                      ) : serverVersions ? (
                        <>
                          <ul className="setup-versions__list">
                            {(serverVersionsAll
                              ? listedVersions
                              : listedVersions.slice(0, VERSIONS_SHOWN)
                            ).map((entry) => {
                              const isRunning = entry.version === serverVersions.running;
                              const isOlder = isOlderCore(entry, serverVersions.running, listedVersions);
                              const meta = [
                                entry.publishedAt
                                  ? new Date(entry.publishedAt).toLocaleString(undefined, {
                                      dateStyle: 'short',
                                      timeStyle: 'short',
                                    })
                                  : null,
                                entry.version === serverVersions.base ? t('setup.updates.versionBuiltIn') : null,
                              ].filter(Boolean);
                              return (
                                <li
                                  key={entry.version}
                                  className={`setup-version${isRunning ? ' setup-version--running' : ''}`}
                                >
                                  <div className="setup-version__main">
                                    <span className="setup-version__name">v{entry.version}</span>
                                    <span className="setup-version__meta">
                                      <span className={`setup-channel setup-channel--${entry.channel}`}>
                                        {entry.channel}
                                      </span>
                                      {meta.join(' · ')}
                                    </span>
                                  </div>
                                  {isRunning ? (
                                    <span className="setup-version__running">{t('setup.updates.versionRunning')}</span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="setup-btn setup-btn--small"
                                      onClick={() => void handleServerUpdate(entry.version)}
                                      disabled={serverUpdating}
                                    >
                                      {isOlder ? t('setup.updates.goBack') : t('setup.updates.installVersion')}
                                    </button>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                          {!serverVersionsAll && listedVersions.length > VERSIONS_SHOWN ? (
                            <button
                              type="button"
                              className="setup-versions__more"
                              onClick={() => setServerVersionsAll(true)}
                            >
                              {t('setup.updates.showAllVersions', { count: listedVersions.length })}
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                ),
              })}
            </ul>
          </section>
        </>
      ) : null}

      </SubPanel>
    </div>
  );
}

