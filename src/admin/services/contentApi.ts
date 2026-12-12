import { API_BASE, isRemoteBase } from '../config/apiConfig';
import type { TtsConfig } from '../types/config';
import { requestJson, requestOk } from './http';

export type ContentUpdatePayload = {
  radio?: {
    tuneInUsername?: string | null;
    radioParadise?: { enabled?: boolean };
    somaFm?: { enabled?: boolean };
  };
  spotify?: {
    clientId?: string | null;
    cacheEnabled?: boolean;
    cacheSizeMb?: number;
  };
  library?: {
    enabled?: boolean;
    autoScan?: boolean;
  };
  tts?: TtsConfig;
  /** DLNA/UPnP MediaServer that exposes browsable content to other devices. */
  mediaServer?: {
    enabled?: boolean;
    friendlyName?: string;
  };
  /** WebDAV share over the music folder, mountable as a network drive. */
  webdav?: {
    enabled?: boolean;
  };
};

/** Server-wide input settings. Receivers are per player (see zonesApi), not here. */
export type InputsUpdatePayload = {
  lineIn?: { inputs?: Array<Record<string, unknown>> | null };
};

export async function updateContentConfig(payload: ContentUpdatePayload): Promise<void> {
  await requestOk(`${API_BASE}/config/content`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to update content settings',
  });
}

export async function updateInputsConfig(payload: InputsUpdatePayload): Promise<void> {
  await requestOk(`${API_BASE}/config/inputs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to update input settings',
  });
}

export type LibraryStatusResponse = {
  status: number;
  trackCount?: number | null;
  albumCount?: number | null;
  artistCount?: number | null;
};

export type LibraryCoverSample = {
  id: string;
  album: string;
  artist: string;
  coverurl: string;
};

export type LibraryStorageStatusResponse = {
  trackCount?: number | null;
  albumCount?: number | null;
  artistCount?: number | null;
};

export async function fetchLibraryStatus(): Promise<LibraryStatusResponse> {
  return requestJson(`${API_BASE}/content/library/status`, {
    errorMessage: 'Failed to fetch library status',
  });
}

export async function fetchLibraryCovers(limit = 8): Promise<{ covers?: LibraryCoverSample[] }> {
  return requestJson(`${API_BASE}/content/library/covers?limit=${encodeURIComponent(String(limit))}`, {
    errorMessage: 'Failed to fetch library covers',
  });
}

export async function fetchLibraryStorageStatus(storageId: string): Promise<LibraryStorageStatusResponse> {
  return requestJson(`${API_BASE}/content/library/storages/${encodeURIComponent(storageId)}/status`, {
    errorMessage: 'Failed to fetch library share status',
  });
}

export async function fetchLibraryStorageCovers(
  storageId: string,
  limit = 8,
): Promise<{ covers?: LibraryCoverSample[] }> {
  return requestJson(
    `${API_BASE}/content/library/storages/${encodeURIComponent(storageId)}/covers?limit=${encodeURIComponent(
      String(limit),
    )}`,
    {
      errorMessage: 'Failed to fetch library share covers',
    },
  );
}

export type LibraryBrowseKind = 'albums' | 'artists' | 'tracks';

export type LibraryBrowseItem = {
  id: string;
  name: string;
  kind?: string;
  coverurl?: string;
  /** Track count for an album/artist row. */
  items?: number;
  /** Present on tracks — the id the track delete endpoint takes. */
  audiopath?: string;
  artist?: string;
  album?: string;
  duration?: number;
};

export type LibraryBrowseResponse = {
  kind: LibraryBrowseKind;
  storageId: string;
  query: string;
  items: LibraryBrowseItem[];
  offset: number;
  limit: number;
  total: number;
  /** Set when a search hit the server's per-type cap, so more matches exist. */
  truncated: boolean;
};

export async function fetchLibraryBrowse(params: {
  kind: LibraryBrowseKind;
  storageId?: string;
  query?: string;
  offset?: number;
  limit?: number;
}): Promise<LibraryBrowseResponse> {
  const search = new URLSearchParams({ kind: params.kind });
  if (params.storageId) search.set('storageId', params.storageId);
  if (params.query) search.set('q', params.query);
  if (params.offset) search.set('offset', String(params.offset));
  if (params.limit) search.set('limit', String(params.limit));
  return requestJson(`${API_BASE}/content/library/browse?${search.toString()}`, {
    errorMessage: 'Failed to browse the library',
  });
}

/**
 * Streams one file into the library.
 *
 * Sends the file as the raw request body rather than base64 in JSON: no ~33%
 * size inflation, no whole-file buffering in memory, and no practical size cap.
 * It writes through the same server-side path as the network drive, so a folder
 * dropped here lands on disk exactly as one copied over WebDAV — names intact.
 */
export async function uploadLibraryFile(
  file: File,
  relativePath: string,
  signal?: AbortSignal,
): Promise<void> {
  // Encode each segment so spaces and non-ASCII survive the URL, while the
  // separators stay real separators.
  const encoded = relativePath
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  await requestOk(`${API_BASE}/content/library/files/${encoded}`, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
    signal,
    errorMessage: 'Failed to upload audio',
  });
}

export async function triggerLibraryRescan(): Promise<void> {
  await requestOk(`${API_BASE}/content/library/rescan`, {
    method: 'POST',
    errorMessage: 'Failed to trigger library rescan',
  });
}

export type LibraryDeleteResponse = {
  result?: {
    deletedTracks?: number;
    deletedFiles?: number;
    missingFiles?: number;
  };
};

export async function deleteLibraryTrack(audiopath: string): Promise<LibraryDeleteResponse> {
  return requestJson(`${API_BASE}/content/library/tracks`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audiopath }),
    errorMessage: 'Failed to remove track',
  });
}

export async function deleteLibraryAlbum(id: string): Promise<LibraryDeleteResponse> {
  return requestJson(`${API_BASE}/content/library/albums`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    errorMessage: 'Failed to remove album',
  });
}

export async function deleteLibraryArtist(id: string): Promise<LibraryDeleteResponse> {
  return requestJson(`${API_BASE}/content/library/artists`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id }),
    errorMessage: 'Failed to remove artist',
  });
}

export async function fetchSpotifyAuthLink(): Promise<{ link?: string }> {
  return requestJson(`${API_BASE}/spotify/accounts/link`, {
    errorMessage: 'Failed to build Spotify auth link',
  });
}

export async function deleteSpotifyAccount(accountId: string): Promise<void> {
  await requestOk(`${API_BASE}/spotify/accounts/${encodeURIComponent(accountId)}`, {
    method: 'DELETE',
    errorMessage: 'Failed to remove Spotify account',
  });
}

/**
 * Spotify Soloist — the client that plays Spotify.
 *
 * Everything here is per installation: the API key is personal to whoever generated it and the
 * program itself is downloaded by the user, because Spotify allows neither to be shipped.
 */

/**
 * One Spotify account, and whether Soloist can play from it.
 *
 * Rooms do not appear here. A room signs itself in — it advertises over Connect and stays signed in
 * to whoever picks it in their own Spotify app — but playback this server drives has nobody to ask
 * at the moment a track starts, so an account is signed in once, deliberately.
 */
export type SoloistAccountStatus = {
  id: string;
  label: string;
  paired: boolean;
  pairing: SoloistPairing;
};

export type SoloistPairing = {
  state: 'idle' | 'pairing' | 'paired' | 'failed';
  deviceName?: string;
  expiresAt?: number;
  username?: string;
  error?: string;
};

export type SoloistStatus = {
  /** Having a key is the whole of whether this server plays Spotify; there is no second switch. */
  hasApiKey: boolean;
  /** Whether zones ask Spotify for lossless rather than letting it pick a bitrate. */
  lossless: boolean;
  /**
   * Whether starting a room takes the account from a phone or speaker it is playing on. Absent
   * from a core that predates the setting, which always takes it.
   */
  takeOver?: boolean;
  hostArch: string;
  expiry: { daysAtCheck: number; checkedAt: number } | null;
  /** Whether Spotify publishes a build for this machine, which is what makes it self-updating. */
  autoUpdates: boolean;
  /** What this server fetched and when it last looked. Null when it has never fetched one. */
  build: { signature?: string; digest?: string; checkedAt?: number; installedAt?: number } | null;
  binary: {
    present: boolean;
    executable: boolean;
    version?: string;
    /** Days until this build stops working, from its own build stamp. Can be negative. */
    expiresInDays?: number;
    expiresAt?: number;
    error?: string;
  };
  /** Whether a new version is put to use as soon as it is downloaded. Older servers leave it out. */
  autoUpdate?: boolean;
  /** The versions on this server, newest first: the one in use and those kept to go back to. */
  builds?: SoloistBuild[];
  /** A newer version that waits to be picked because automatic updates are off. */
  newerAvailable?: string | null;
  accounts: SoloistAccountStatus[];
};

/**
 * One Soloist version kept on the server.
 *
 * A version, not a download: Spotify publishes the same version again before it expires, and that
 * only renews it. An older version cannot be renewed, since Spotify serves only its latest.
 */
export type SoloistBuild = {
  version: string;
  expiresAt: number | null;
  /** Days left, from its own build stamp. Negative once it has expired. */
  expiresInDays: number | null;
  installedAt: number;
  /** When a track last played on it: a version that has played is one known to work. */
  playedAt: number | null;
  active: boolean;
  /** Newer than the one in use and not expired. */
  newer: boolean;
};

export async function fetchSoloistStatus(): Promise<SoloistStatus> {
  return requestJson(`${API_BASE}/spotify/soloist/status`, {
    errorMessage: 'Failed to read Soloist status',
  });
}

/**
 * Offer an account's store to the Spotify app, so someone can sign it in.
 *
 * Returns at once: what comes back says a device is being advertised, not that anybody has picked
 * it. {@link fetchSoloistPairing} is how the screen finds out.
 */
export async function startSoloistPairing(accountId: string): Promise<SoloistPairing> {
  return requestJson(`${API_BASE}/spotify/soloist/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId }),
    errorMessage: 'Failed to start Soloist pairing',
  });
}

export async function cancelSoloistPairing(accountId: string): Promise<SoloistPairing> {
  return requestJson(`${API_BASE}/spotify/soloist/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountId, cancel: true }),
    errorMessage: 'Failed to stop Soloist pairing',
  });
}

export async function fetchSoloistPairing(accountId: string): Promise<SoloistPairing> {
  return requestJson(
    `${API_BASE}/spotify/soloist/pair?accountId=${encodeURIComponent(accountId)}`,
    { errorMessage: 'Failed to read Soloist pairing' },
  );
}

export async function saveSoloistSettings(payload: {
  apiKey?: string;
  lossless?: boolean;
  takeOver?: boolean;
  autoUpdate?: boolean;
}): Promise<SoloistStatus> {
  return requestJson(`${API_BASE}/spotify/soloist/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to save Soloist settings',
  });
}

/** Put a version kept on the server to use. This switches automatic updates off. */
export async function activateSoloistBuild(version: string): Promise<SoloistStatus> {
  return requestJson(`${API_BASE}/spotify/soloist/builds/activate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ version }),
    errorMessage: 'Failed to switch the Soloist version',
  });
}

/** The program is uploaded, never fetched — Spotify does not allow it to be redistributed. */
export async function uploadSoloistBinary(file: File): Promise<SoloistStatus> {
  return requestJson(`${API_BASE}/spotify/soloist/binary`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
    errorMessage: 'Failed to upload the Soloist program',
  });
}

export type SpotifyBridgeConfig = {
  id: string;
  label: string;
  provider: string;
  enabled?: boolean;
  host?: string;
  port?: number;
  apiKey?: string;
  developerToken?: string;
  userToken?: string;
  ytmusicCookie?: string;
  ytmusicPoTokenUrl?: string;
  deezerArl?: string;
  tidalAccessToken?: string;
  tidalCountryCode?: string;
  tidalClientId?: string;
  tidalClientSecret?: string;
  tidalQuality?: TidalQuality;
  /** Present once a Tidal account has signed in; the tokens in it are only ever used server-side. */
  tidal?: {
    userId?: string;
    userName?: string;
    countryCode?: string;
    refreshError?: string;
    /** What TIDAL actually delivered for the last track, when lower than `tidalQuality`; unset once a track plays as asked. */
    deliveredQuality?: TidalQuality;
  };
  youtubeApiKey?: string;
  soundcloudOauthToken?: string;
  /** Present once an Amazon Music account has signed in; the rest of the registration stays server-side in use. */
  amazonMusic?: { country?: string; accountName?: string; tier?: AmazonMusicTier };
  registerAll?: boolean;
  mode?: 'source' | 'sink';
};

export type CreateSpotifyBridgePayload = {
  id?: string;
  label?: string;
  provider: string;
  host?: string;
  port?: number;
  apiKey?: string;
  developerToken?: string;
  userToken?: string;
  ytmusicCookie?: string;
  ytmusicPoTokenUrl?: string;
  deezerArl?: string;
  tidalAccessToken?: string;
  tidalCountryCode?: string;
  tidalClientId?: string;
  tidalClientSecret?: string;
  tidalQuality?: TidalQuality;
  /** A finished Tidal sign-in (see startTidalLogin); the server collects its session. */
  tidalLoginId?: string;
  youtubeApiKey?: string;
  soundcloudOauthToken?: string;
  /** A finished Amazon Music sign-in (see finishAmazonMusicLogin); the server collects its registration. */
  amazonMusicLoginId?: string;
  registerAll?: boolean;
  mode?: 'source' | 'sink';
};

// Non-Spotify services are first-class streaming accounts, not "Spotify
// bridges" — that framing is a Loxone-adapter detail. The server exposes them
// under the neutral /content/services route (the /spotify/bridges alias still
// works, but new clients use the neutral one).
export async function createSpotifyBridge(payload: CreateSpotifyBridgePayload): Promise<{ bridge: SpotifyBridgeConfig }> {
  return requestJson(`${API_BASE}/content/services`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to add streaming service',
  });
}

export type TidalQuality = 'LOW' | 'HIGH' | 'LOSSLESS' | 'HI_RES_LOSSLESS';

/** The device sign-in: a code to approve at link.tidal.com. */
export type TidalLoginStart = {
  ok: true;
  loginId: string;
  mode: 'device';
  userCode: string;
  verificationUri: string;
  /** The verification page with the code filled in. */
  verificationUriComplete: string;
  expiresIn: number;
  interval: number;
};

export type TidalLoginStatus =
  | { state: 'pending' }
  | { state: 'done'; userId?: string; userName?: string; countryCode?: string }
  | { state: 'error'; error: string; message: string };

/**
 * Whether the server provides the TIDAL client to sign in with, and how: through
 * SONN_TIDAL_CLIENT_ID (`env`) or built into its image (`bundled`). A core older than
 * 4.0.0-beta.24 sends no `source`, and only ever means the environment.
 */
export async function fetchTidalClientStatus(): Promise<{ envConfigured: boolean; source?: 'env' | 'bundled' | null }> {
  return requestJson(`${API_BASE}/tidal/client`, { errorMessage: 'Failed to read the Tidal client' });
}

/**
 * Start a device sign-in. The client id and secret are the form's; the server prefers its
 * environment's client and falls back to the saved service's.
 */
export async function startTidalLogin(input: {
  mode: 'device';
  serviceId?: string;
  clientId?: string;
  clientSecret?: string;
}): Promise<TidalLoginStart> {
  return requestJson(`${API_BASE}/tidal/login/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    errorMessage: 'Failed to start the Tidal sign-in',
  });
}

export async function fetchTidalLoginStatus(loginId: string): Promise<TidalLoginStatus> {
  return requestJson(`${API_BASE}/tidal/login/status?loginId=${encodeURIComponent(loginId)}`, {
    errorMessage: 'Failed to read the Tidal sign-in',
  });
}

export async function logoutTidal(input: { serviceId?: string; loginId?: string }): Promise<void> {
  await requestOk(`${API_BASE}/tidal/logout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    errorMessage: 'Failed to sign out of Tidal',
  });
}

export type AmazonMusicTier = 'unlimited' | 'prime' | 'free';

export type AmazonMusicStorefront = { country: string; name: string };

export type AmazonMusicSignedIn = {
  ok: true;
  loginId: string;
  country: string;
  accountName?: string;
  tier: AmazonMusicTier;
};

export async function fetchAmazonMusicStorefronts(): Promise<AmazonMusicStorefront[]> {
  const { storefronts } = await requestJson<{ storefronts: AmazonMusicStorefront[] }>(
    `${API_BASE}/amazonmusic/storefronts`,
    { errorMessage: 'Failed to load Amazon Music countries' },
  );
  return storefronts;
}

/**
 * Amazon's sign-in cannot redirect back here, so it is two steps: this hands out the page to
 * sign in on, and {@link finishAmazonMusicLogin} takes the address that sign-in ends on.
 */
export async function startAmazonMusicLogin(country: string): Promise<{ loginId: string; url: string }> {
  return requestJson(`${API_BASE}/amazonmusic/login/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ country }),
    errorMessage: 'Failed to start the Amazon sign-in',
  });
}

export async function finishAmazonMusicLogin(loginId: string, url: string): Promise<AmazonMusicSignedIn> {
  return requestJson(`${API_BASE}/amazonmusic/login/finish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ loginId, url }),
    errorMessage: 'Amazon did not accept this sign-in',
  });
}

export async function deleteSpotifyBridge(id: string): Promise<void> {
  await requestOk(`${API_BASE}/content/services/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    errorMessage: 'Failed to remove streaming service',
  });
}

export type CustomRadioEntry = {
  id: string;
  name: string;
  stream: string;
  coverurl?: string;
  /** Present when the station was picked from the index rather than typed in by hand. */
  source?: { provider: 'radiobrowser'; stationId: string };
};

/** A station the index offered, in the shape the form fills itself from. */
export type RadioStationHit = {
  id: string;
  name: string;
  stream: string;
  coverurl?: string;
  country?: string;
  countryCode?: string;
  language?: string;
  codec?: string;
  bitrate?: number;
  votes: number;
};

type CustomRadioListResponse = {
  stations?: CustomRadioEntry[];
};

export async function fetchCustomRadioStations(): Promise<CustomRadioListResponse> {
  return requestJson(`${API_BASE}/content/radio/custom`, {
    errorMessage: 'Failed to load custom stations',
  });
}

export async function searchRadioStations(query: string, limit = 25): Promise<RadioStationHit[]> {
  const data = await requestJson<{ stations?: RadioStationHit[] }>(
    `${API_BASE}/content/radio/search?q=${encodeURIComponent(query)}&limit=${limit}`,
    { errorMessage: 'Station search failed', includeBodyInError: false },
  );
  return data.stations ?? [];
}

/**
 * Source url for an `<audio>` element that plays a stream through the server.
 *
 * A media element cannot carry headers, so this only authenticates where the session
 * cookie travels with it: the same origin. See {@link canPreviewRadioStream}.
 */
export function radioPreviewSrc(streamUrl: string): string {
  return `${API_BASE}/content/radio/preview?url=${encodeURIComponent(streamUrl)}`;
}

/**
 * Whether previewing can work against the server the UI is currently pointed at.
 *
 * False while browsing a *peer* audioserver: that is cross-origin, so the cookie is not
 * sent and a bearer token cannot be attached to an `<audio src>`. The button is hidden
 * rather than left to fail.
 */
export function canPreviewRadioStream(): boolean {
  return !isRemoteBase();
}

export async function createCustomRadioStation(payload: {
  name: string;
  stream: string;
  coverurl?: string;
  source?: { provider: 'radiobrowser'; stationId: string };
}): Promise<CustomRadioEntry> {
  const data = await requestJson<{ station: CustomRadioEntry }>(`${API_BASE}/content/radio/custom`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to add custom station',
  });
  return data.station;
}

export async function deleteCustomRadioStation(id: string): Promise<void> {
  await requestOk(`${API_BASE}/content/radio/custom/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    errorMessage: 'Failed to remove custom station',
  });
}

/** One preset of a TuneIn account, described from the listing it came in. */
export type TuneInPreset = {
  id: string;
  name: string;
  description?: string;
  logo?: string;
  bitrate?: number;
  formats?: string;
};

export type TuneInValidationResponse = {
  valid: boolean;
  presetCount?: number;
  presets?: TuneInPreset[];
  error?: string;
  message?: string;
};

export async function validateTuneInUsername(username: string): Promise<TuneInValidationResponse> {
  return requestJson(`${API_BASE}/content/radio/tunein/validate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
    errorMessage: 'Failed to validate TuneIn username',
  });
}

export type LibraryStorage = {
  id: string;
  name: string;
  server: string;
  folder: string;
  type: string;
  username?: string;
  password?: string;
  guest?: boolean;
  options?: string;
};

type LibraryStorageListResponse = {
  storages?: LibraryStorage[];
};

export async function fetchLibraryStorages(): Promise<LibraryStorageListResponse> {
  return requestJson(`${API_BASE}/content/library/storages`, {
    errorMessage: 'Failed to load library shares',
  });
}

export type CreateLibraryStoragePayload = {
  name: string;
  server: string;
  folder: string;
  type: string;
  username?: string;
  password?: string;
  guest?: boolean;
  options?: string;
  id?: string;
};

type CreateLibraryStorageResponse = {
  storage: LibraryStorage;
};

export async function createLibraryStorage(
  payload: CreateLibraryStoragePayload,
): Promise<CreateLibraryStorageResponse> {
  return requestJson(`${API_BASE}/content/library/storages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to add library share',
  });
}

export async function deleteLibraryStorage(storageId: string): Promise<void> {
  await requestOk(`${API_BASE}/content/library/storages/${encodeURIComponent(storageId)}`, {
    method: 'DELETE',
    errorMessage: 'Failed to remove library share',
  });
}

export type YtDlpStatusResponse = {
  version: string | null;
  source: string;
  managed: boolean;
  latest: string | null;
  updateAvailable: boolean | null;
  previous?: string | null;
};

/**
 * The yt-dlp behind every YouTube and YouTube Music service — one binary, one state,
 * so this is deliberately not scoped to the account whose modal happens to show it.
 */
export async function fetchYtDlpStatus(): Promise<YtDlpStatusResponse> {
  return requestJson(`${API_BASE}/ytdlp/status`, {
    errorMessage: 'Failed to read the yt-dlp version',
  });
}

export async function updateYtDlp(): Promise<YtDlpStatusResponse> {
  return requestJson(`${API_BASE}/ytdlp/update`, {
    method: 'POST',
    errorMessage: 'Failed to update yt-dlp',
  });
}

export type YtMusicAuthState = 'ok' | 'expired' | 'invalid' | 'missing' | 'unknown';

export type YtMusicAuthStatus = {
  state: YtMusicAuthState;
  checkedAt: number | null;
  message: string | null;
};

export type PotServerPing = {
  ok: boolean;
  version: string | null;
  error: string | null;
};

export type PotPluginStatus = {
  installed: string | null;
  latest: string | null;
  updateAvailable: boolean | null;
  previous?: string | null;
};

export type YtMusicStatusResponse = {
  defaultPotTokenUrl: string;
  potPlugin: PotPluginStatus;
  bridges: Array<{
    id: string;
    label: string;
    hasCookie: boolean;
    cookie: YtMusicAuthStatus;
    potTokenUrl: string | null;
    potServer: PotServerPing | null;
  }>;
};

export type YtMusicCheckResponse = {
  cookie: YtMusicAuthStatus;
  potPlugin: PotPluginStatus;
  potServer: PotServerPing | null;
};

/**
 * Whether the saved YouTube Music cookie still works, and whether the PO Token
 * plumbing is in place. A cookie that expired reports as an empty library and
 * nothing else, so this is the only way to tell the two apart.
 */
export async function fetchYtMusicStatus(): Promise<YtMusicStatusResponse> {
  return requestJson(`${API_BASE}/ytmusic/status`, {
    errorMessage: 'Failed to read the YouTube Music status',
  });
}

/** Check what the form currently holds, before it is saved. */
export async function checkYtMusic(payload: {
  cookie?: string;
  bridgeId?: string;
  potTokenUrl?: string;
}): Promise<YtMusicCheckResponse> {
  return requestJson(`${API_BASE}/ytmusic/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    errorMessage: 'Failed to check the YouTube Music cookie',
  });
}

export async function installYtMusicPotPlugin(): Promise<PotPluginStatus> {
  return requestJson(`${API_BASE}/ytmusic/pot-plugin/install`, {
    method: 'POST',
    errorMessage: 'Failed to install the PO Token provider plugin',
  });
}
