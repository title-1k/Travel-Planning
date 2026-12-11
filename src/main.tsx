import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

export interface GmpBannerIssue {
  kind: 'quota' | 'auth';
  code?: string;
}

const gmpWindow = window as unknown as {
  gm_authFailure?: () => void;
  __gmpLastErrorCode?: string;
  __gmpBannerIssue?: GmpBannerIssue;
};

function dispatchGmpIssue(issue: GmpBannerIssue) {
  gmpWindow.__gmpBannerIssue = issue;
  window.dispatchEvent(
    new CustomEvent<GmpBannerIssue>('gmp-quota-exceeded', { detail: issue })
  );
}

gmpWindow.gm_authFailure = () => {
  const code = gmpWindow.__gmpLastErrorCode;
  if (
    code === 'RefererNotAllowedMapError' ||
    code === 'InvalidKeyMapError' ||
    code === 'ApiNotActivatedMapError' ||
    code === 'ApiProjectMapError'
  ) {
    dispatchGmpIssue({ kind: 'auth', code });
    return;
  }
  dispatchGmpIssue({ kind: 'quota', code });
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args
    .map((a) => {
      if (a instanceof Error) return `${a.name}: ${a.message}`;
      return String(a);
    })
    .join(' ');

  const knownCodes = [
    'OverQuotaMapError',
    'RefererNotAllowedMapError',
    'InvalidKeyMapError',
    'ApiNotActivatedMapError',
    'ApiProjectMapError',
    'BillingNotEnabledMapError',
  ];
  for (const code of knownCodes) {
    if (msg.includes(code)) {
      gmpWindow.__gmpLastErrorCode = code;
      break;
    }
  }

  const isMapsQuota =
    msg.includes('OverQuotaMapError') ||
    (msg.includes('QuotaExceededError') && /google|maps|places|routes/i.test(msg));

  if (isMapsQuota) {
    dispatchGmpIssue({ kind: 'quota', code: 'OverQuotaMapError' });
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
