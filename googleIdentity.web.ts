const CLIENT_ID = '681559487832-1db7n29np9o4imijum320nft9fckgmmg.apps.googleusercontent.com';
const APP_ID = '681559487832';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

type TokenResponse = { access_token?: string; scope?: string; error?: string };
type PickerResponse = { action?: string; docs?: { id?: string }[] };
type DocsView = {
  setMode(mode: unknown): DocsView;
  setMimeTypes(mimeTypes: string): DocsView;
};
type PickerBuilder = {
  addView(view: unknown): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setOrigin(origin: string): PickerBuilder;
  setCallback(callback: (response: PickerResponse) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void };
};
type GoogleIdentity = {
  accounts: {
    oauth2: {
      initTokenClient(config: {
        client_id: string;
        scope: string;
        include_granted_scopes: boolean;
        callback: (response: TokenResponse) => void;
        error_callback: (error: { type: string }) => void;
      }): { requestAccessToken(): void };
      hasGrantedAllScopes(response: TokenResponse, scope: string): boolean;
    };
  };
  picker?: {
    PickerBuilder: new () => PickerBuilder;
    DocsView: new (viewId: unknown) => DocsView;
    DocsViewMode: { LIST: unknown };
    ViewId: { DOCS: unknown };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentity;
    gapi?: {
      load(name: string, options: { callback: () => void; onerror: () => void; ontimeout: () => void; timeout: number }): void;
    };
  }
}

let loading: Promise<void> | undefined;

function loadScript(src: string, failure: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error(failure));
    };
    document.head.appendChild(script);
  });
}

export function loadGoogleIdentity(): Promise<void> {
  if (!process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY) {
    return Promise.reject(new Error('Google sharing is not configured. Contact the app owner.'));
  }
  if (window.google?.accounts.oauth2 && window.google.picker) return Promise.resolve();
  if (loading) return loading;
  loading = Promise.all([
    window.google?.accounts.oauth2
      ? Promise.resolve()
      : loadScript('https://accounts.google.com/gsi/client', 'Google sign-in could not load. Check your connection and try again.'),
    window.gapi ? Promise.resolve() : loadScript('https://apis.google.com/js/api.js', 'Google file picker could not load. Check your connection and try again.'),
  ]).then(() => new Promise<void>((resolve, reject) => {
    if (!window.google?.accounts.oauth2 || !window.gapi) {
      reject(new Error('Google sign-in could not load. Reload the page and try again.'));
      return;
    }
    if (window.google.picker) {
      resolve();
      return;
    }
    window.gapi.load('picker', {
      callback: () => window.google?.picker ? resolve() : reject(new Error('Google file picker did not load.')),
      onerror: () => reject(new Error('Google file picker could not load.')),
      ontimeout: () => reject(new Error('Google file picker timed out. Try again.')),
      timeout: 10000,
    });
  })).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function selectSharedSpreadsheet(token: string): Promise<string> {
  const picker = window.google?.picker;
  const apiKey = process.env.EXPO_PUBLIC_GOOGLE_PICKER_API_KEY;
  if (!picker || !apiKey) return Promise.reject(new Error('Google file picker is not ready. Try again.'));
  return new Promise((resolve, reject) => {
    const view = new picker.DocsView(picker.ViewId.DOCS)
      .setMode(picker.DocsViewMode.LIST)
      .setMimeTypes('application/vnd.google-apps.spreadsheet');
    new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(token)
      .setDeveloperKey(apiKey)
      .setAppId(APP_ID)
      .setOrigin(window.location.origin)
      .setCallback((response) => {
        if (response.action === 'cancel') {
          reject(new Error('Spreadsheet selection was cancelled.'));
        } else if (response.action === 'picked') {
          const id = response.docs?.[0]?.id;
          if (id) resolve(id);
          else reject(new Error('Google did not return a valid spreadsheet selection.'));
        }
      })
      .build()
      .setVisible(true);
  });
}

export function requestGoogleAccess(): Promise<string> {
  const oauth = window.google?.accounts.oauth2;
  if (!oauth) return Promise.reject(new Error('Google sign-in is not ready. Try again.'));
  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error || !response.access_token || !oauth.hasGrantedAllScopes(response, SCOPE)) {
          reject(new Error('Google Sheets access was not granted.'));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (error) => reject(new Error(
        error.type === 'popup_closed' ? 'Google sign-in was closed.' : 'Google sign-in could not open. Check your browser settings.',
      )),
    });
    client.requestAccessToken();
  });
}
