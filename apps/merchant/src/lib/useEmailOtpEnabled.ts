import { useEffect, useState } from 'react';
import { apiFetch } from './api';

export function useEmailOtpEnabled() {
  const [emailOtpEnabled, setEmailOtpEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void apiFetch<{ emailOtpEnabled?: boolean }>('/config/public', { auth: false })
      .then(config => { if (active) setEmailOtpEnabled(config.emailOtpEnabled === true); })
      .catch(() => { if (active) setEmailOtpEnabled(false); });
    return () => { active = false; };
  }, []);
  return emailOtpEnabled;
}
