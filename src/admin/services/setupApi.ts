import { API_BASE } from '../config/apiConfig';
import { requestJson, requestOk } from './http';
import type { PowerGroupConfig } from '@/domain/config/types';

export async function getConfig(): Promise<unknown> {
  return requestJson(`${API_BASE}/config`, {
    includeBodyInError: false,
    errorMessage: 'Failed to fetch configuration',
  });
}

export async function clearServerConfig(): Promise<void> {
  await requestOk(`${API_BASE}/config/clear`, {
    method: 'POST',
    includeBodyInError: false,
    errorMessage: 'Failed to clear configuration',
  });
}

export async function importServerConfig(config: unknown): Promise<void> {
  await requestOk(`${API_BASE}/config/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(config),
    errorMessage: 'Failed to import configuration',
  });
}

export async function reinitializeServer(): Promise<void> {
  await requestOk(`${API_BASE}/setup/reinitialize`, {
    method: 'POST',
    errorMessage: 'Failed to reinitialize',
  });
}

// Full stop+start so the server re-evaluates the deployment-mode gate. Used after
// a mode choice: 'loxone' brings the protocol stack up (so it can pair), and
// 'standalone' tears it down.
export async function restartServer(): Promise<void> {
  await requestOk(`${API_BASE}/setup/restart`, {
    method: 'POST',
    errorMessage: 'Failed to restart',
  });
}

export async function updateAudioServerMacId(macId: string): Promise<void> {
  await requestOk(`${API_BASE}/config/system`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioserver: { macId } }),
    errorMessage: 'Failed to update macId',
  });
}

export async function updateAudioServerIp(ip: string): Promise<void> {
  await requestOk(`${API_BASE}/config/system`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioserver: { ip } }),
    errorMessage: 'Failed to update ip',
  });
}

// Connect/disconnect Loxone by starting/stopping just its protocol subsystem on
// the server — no restart. The endpoint persists the flag and returns once the
// subsystem is up/down, so the caller can refresh to reflect the new state.
export async function setLoxoneConnection(enabled: boolean): Promise<void> {
  await requestOk(`${API_BASE}/setup/loxone`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled }),
    errorMessage: 'Failed to update Loxone connection',
  });
}


export async function updateManagedPlayers(managedPlayers: boolean): Promise<void> {
  await requestOk(`${API_BASE}/config/system`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioserver: { managedPlayers } }),
    errorMessage: 'Failed to update managed players setting',
  });
}

// The extensions added in the Zones view that Loxone does not know yet. The server offers
// these to a search from Loxone Config; the list is sent whole.
export async function updateAnnouncedExtensions(serials: string[]): Promise<void> {
  await requestOk(`${API_BASE}/config/system`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioserver: { announcedExtensions: serials } }),
    errorMessage: 'Failed to add the extension',
  });
}

export async function updateCrossfadeSec(crossfadeSec: number | undefined): Promise<void> {
  await requestOk(`${API_BASE}/config/system`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioserver: { crossfadeSec: crossfadeSec ?? 0 } }),
    errorMessage: 'Failed to update crossfade setting',
  });
}

export async function updateGroupsConfig(payload: {
  mixedGroupEnabled?: boolean;
  powerGroups?: PowerGroupConfig[];
}): Promise<void> {
  await requestOk(`${API_BASE}/config/groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to update groups config',
  });
}

type AdminUiUpdateResponse = {
  ok: boolean;
  release: string;
  distUrl: string;
  targetDir: string;
  updatedAt?: string;
};

export async function updateAdminUi(release?: string): Promise<AdminUiUpdateResponse> {
  return requestJson(`${API_BASE}/adminui/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: release ? JSON.stringify({ release }) : undefined,
    errorMessage: 'Failed to update Admin UI',
  });
}

// The player bundle is served from the same backend (public/player) and updated in place,
// mirroring the Admin UI flow — same response shape.
export async function updatePlayer(release?: string): Promise<AdminUiUpdateResponse> {
  return requestJson(`${API_BASE}/player/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: release ? JSON.stringify({ release }) : undefined,
    errorMessage: 'Failed to update Player',
  });
}

type ServerUpdateResponse = {
  ok: boolean;
  release: string;
  distUrl: string;
  targetDir: string;
  depsChanged?: boolean;
  restartRequired?: boolean;
  willRestart?: boolean;
  updatedAt?: string;
  error?: string;
};

// Installs a version of the server core: a version or release tag as given, or the
// newest on the installation's channel when none is. The server installs it beside
// the running one and — when supervised — restarts itself into it. willRestart
// says whether the restart is automatic.
export async function updateServer(release?: string): Promise<ServerUpdateResponse> {
  return requestJson(`${API_BASE}/server/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: release ? JSON.stringify({ release }) : undefined,
    errorMessage: 'Failed to update server',
  });
}

export type ServerVersionEntry = {
  version: string;
  channel: 'dev' | 'testing' | 'beta' | 'stable';
  publishedAt: string | null;
};

export type ServerVersionList = {
  running: string;
  /** The version the installation was built as; going back to it installs nothing. */
  base: string | null;
  channel: string;
  /** The registry's dist-tags. `dev` names the newest dev build, also on an installation
   *  whose list leaves dev builds out. */
  tags?: { latest?: string; beta?: string; dev?: string };
  versions: ServerVersionEntry[];
};

/** The core versions that can be installed, newest first. */
export async function fetchServerVersions(): Promise<ServerVersionList> {
  return requestJson(`${API_BASE}/server/versions`, {
    errorMessage: 'Failed to load server versions',
  });
}

type ComponentUpdateResponse = {
  ok: boolean;
  name: string;
  requestedVersion: string | null;
  installed: string | null;
  declared: string | null;
  updatedAt?: string;
  error?: string;
  /** Absent from servers that predate it: those never restart for a component. */
  restartRequired?: boolean;
  willRestart?: boolean;
};

export async function updateComponentPackage(name: string, version?: string): Promise<ComponentUpdateResponse> {
  return requestJson(`${API_BASE}/components/update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, version }),
    errorMessage: 'Failed to update component',
  });
}
