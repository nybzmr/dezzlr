interface GoogleAccountsApi {
  accounts?: {
    id?: {
      initialize: (opts: {
        client_id: string;
        callback: (r: { credential?: string }) => void;
      }) => void;
      renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
    };
  };
}

export function mountGoogleSignInButton(
  container: HTMLElement | null,
  clientId: string,
  onCredential: (idToken: string) => void,
  options?: { width?: number; text?: 'continue_with' | 'signin_with' },
): () => void {
  if (!container || !clientId) {
    return () => undefined;
  }

  let cancelled = false;
  const renderButton = () => {
    if (cancelled || !container) return;
    const g = (window as unknown as { google?: GoogleAccountsApi }).google;
    if (!g?.accounts?.id) return;
    g.accounts.id.initialize({
      client_id: clientId,
      callback: (resp) => {
        if (resp.credential) {
          onCredential(resp.credential);
        }
      },
    });
    container.innerHTML = '';
    g.accounts.id.renderButton(container, {
      theme: 'outline',
      size: 'large',
      width: options?.width ?? 340,
      text: options?.text ?? 'continue_with',
    });
  };

  const existing = document.querySelector<HTMLScriptElement>(
    'script[src="https://accounts.google.com/gsi/client"]',
  );
  if (existing) {
    renderButton();
    existing.addEventListener('load', renderButton);
    return () => {
      cancelled = true;
      existing.removeEventListener('load', renderButton);
    };
  }

  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.defer = true;
  script.onload = renderButton;
  document.head.appendChild(script);

  return () => {
    cancelled = true;
    script.onload = null;
  };
}

export function buildSimulatedGoogleToken(email: string, fullName?: string): string {
  const rawJson = JSON.stringify({
    email: email.trim(),
    ...(fullName?.trim() ? { fullName: fullName.trim() } : {}),
  });
  const encoded = btoa(unescape(encodeURIComponent(rawJson)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `dev-google:${encoded}`;
}
