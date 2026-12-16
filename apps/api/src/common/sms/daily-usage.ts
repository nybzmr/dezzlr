export const SMS_LIMIT = 200;
export const SMS_WARNING = 150;

export function smsDay() {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export function smsUsage(istDay: string, requests: number) {
  const nextDay = new Date(Date.parse(istDay) + 86_400_000).toISOString().slice(0, 10);
  return {
    istDay,
    requests,
    limit: SMS_LIMIT,
    severity: requests >= SMS_LIMIT ? 'critical' : requests >= SMS_WARNING ? 'warning' : 'normal',
    resetsAt: nextDay + 'T00:00:00+05:30',
  };
}
