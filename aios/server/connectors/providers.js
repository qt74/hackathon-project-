// Which identity providers exist, and which of our connectors sit on them.
// Adding a vendor is a table entry, not a new code path.
export const VENDORS = {
  google: {
    id: 'google',
    name: 'Google',
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    revoke: 'https://oauth2.googleapis.com/revoke',
    clientIdEnv: 'GOOGLE_CLIENT_ID',
    clientSecretEnv: 'GOOGLE_CLIENT_SECRET',
    authParams: { access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true' },
    setup: 'Google Cloud → enable the Gmail and Calendar APIs → OAuth client of type "Desktop app".',
  },
  microsoft: {
    id: 'microsoft',
    name: 'Microsoft',
    auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
    token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    revoke: null,                       // Microsoft has no token-revocation endpoint here
    clientIdEnv: 'MS_CLIENT_ID',
    clientSecretEnv: 'MS_CLIENT_SECRET',
    authParams: { response_mode: 'query', prompt: 'select_account' },
    // offline_access is what gets us a refresh token
    extraScopes: ['offline_access'],
    setup: 'Entra ID → App registrations → new registration → Authentication → add a "Mobile and desktop applications" platform with the redirect URI below.',
  },
};

export const PROVIDERS = {
  gmail: { vendor: 'google', kind: 'mail',
    scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
    writeScopes: ['https://www.googleapis.com/auth/gmail.modify'] },
  google_calendar: { vendor: 'google', kind: 'calendar',
    scopes: ['https://www.googleapis.com/auth/calendar.readonly'],
    writeScopes: ['https://www.googleapis.com/auth/calendar.events'] },
  outlook: { vendor: 'microsoft', kind: 'mail',
    scopes: ['https://graph.microsoft.com/Mail.Read'],
    writeScopes: ['https://graph.microsoft.com/Mail.ReadWrite'] },
  outlook_calendar: { vendor: 'microsoft', kind: 'calendar',
    scopes: ['https://graph.microsoft.com/Calendars.Read'],
    writeScopes: ['https://graph.microsoft.com/Calendars.ReadWrite'] },
};

export const vendorOf = (provider) => VENDORS[PROVIDERS[provider]?.vendor] || null;
export const providersOfKind = (kind) =>
  Object.entries(PROVIDERS).filter(([, p]) => p.kind === kind).map(([id]) => id);
export const clientId = (vendor) => process.env[VENDORS[vendor].clientIdEnv] || '';
export const clientSecret = (vendor) => process.env[VENDORS[vendor].clientSecretEnv] || '';
