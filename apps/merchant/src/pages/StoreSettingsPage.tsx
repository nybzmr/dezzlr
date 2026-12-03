import { useEffect, useState } from 'react';
import { DOCUMENT_TYPES, formatInr } from '@dezzlr/shared';
import { ApiError, apiFetch } from '../lib/api';

interface MerchantProfilePayload {
  merchant: {
    id: string;
    businessName: string;
    businessType: string;
    fssaiLicenseNo: string;
    verificationStatus: string;
    verificationNotes: string | null;
    payoutAccountMasked: string | null;
  };
  locations: Array<{
    id: string;
    name: string;
    addressLine1: string;
    neighborhood: string;
    city: string;
    isActive: boolean;
  }>;
  documents: Array<{
    id: string;
    docType: string;
    documentNumber: string;
    fileName: string;
    status: string;
  }>;
  staff: Array<{
    id: string;
    fullName: string;
    email: string;
    staffRole: string;
    locationName: string | null;
  }>;
}

interface SettlementsPayload {
  summary: {
    totalCollectedGrossPaise: number;
    totalCommissionPaise: number;
    totalEarnedNetPaise: number;
    settledNetPaise: number;
    unsettledNetPaise: number;
    collectedOrderCount: number;
  };
  settlements: Array<{
    id: string;
    grossSalesPaise: number;
    platformCommissionPaise: number;
    netPayoutPaise: number;
    orderCount: number;
    status: string;
    payoutReference: string | null;
    settledAt: string | null;
  }>;
}

export function StoreSettingsPage({
  profile,
  onReload,
}: {
  profile: MerchantProfilePayload;
  onReload: () => Promise<void>;
}) {
  const [settlements, setSettlements] = useState<SettlementsPayload | null>(null);
  const [docType, setDocType] = useState('FSSAI_LICENSE');
  const [docNum, setDocNum] = useState('');
  const [docUrl, setDocUrl] = useState('https://files.dezzlr.local/docs/kyc.pdf');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffLocId, setStaffLocId] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    apiFetch<SettlementsPayload>('/merchant/settlements')
      .then(setSettlements)
      .catch(() => null);
  }, []);

  const submitDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/merchant/documents', {
        method: 'POST',
        body: JSON.stringify({
          docType,
          documentNumber: docNum,
          fileName: `${docType.toLowerCase()}.pdf`,
          fileUrl: docUrl,
        }),
      });
      setDocNum('');
      setMsg('Verification document submitted for Admin review.');
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Document submit failed');
    }
  };

  const addStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      await apiFetch('/merchant/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: staffName,
          email: staffEmail,
          password: staffPassword,
          locationId: staffLocId || null,
          staffRole: 'COUNTER_STAFF',
        }),
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setMsg('Staff member added and scoped cleanly.');
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Failed to add staff');
    }
  };

  return (
    <div className="space-y-6">
      {msg && (
        <div className="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl bg-red-50 p-3 text-xs text-red-700">{err}</div>
      )}

      {/* Settlements */}
      {settlements && (
        <div className="rounded-2xl border border-stone-200 bg-white p-5">
          <h2 className="text-base font-extrabold text-stone-900">
            Settlements & Payout Ledger
          </h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-stone-500">Collected Gross</div>
              <div className="mt-1 text-base font-extrabold">
                {formatInr(settlements.summary.totalCollectedGrossPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-stone-500">Platform Fee (15%)</div>
              <div className="mt-1 text-base font-extrabold">
                {formatInr(settlements.summary.totalCommissionPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-950">
              <div className="text-emerald-700">Unsettled Net Due</div>
              <div className="mt-1 text-base font-extrabold">
                {formatInr(settlements.summary.unsettledNetPaise)}
              </div>
            </div>
            <div className="rounded-xl bg-stone-50 p-3">
              <div className="text-stone-500">Settled to Date</div>
              <div className="mt-1 text-base font-extrabold">
                {formatInr(settlements.summary.settledNetPaise)}
              </div>
            </div>
          </div>

          {settlements.settlements.length > 0 && (
            <div className="mt-3 space-y-1.5 text-xs">
              {settlements.settlements.map((s) => (
                <div
                  key={s.id}
                  className="flex justify-between rounded-lg border border-stone-100 p-2"
                >
                  <span className="font-mono">{s.payoutReference ?? s.id}</span>
                  <span>{s.orderCount} orders</span>
                  <span className="font-bold text-emerald-800">
                    {formatInr(s.netPayoutPaise)} ({s.status})
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* KYC Documents & Staff */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h3 className="text-base font-extrabold">KYC & FSSAI Verification</h3>
          <div className="text-xs text-stone-600">
            Status: <strong>{profile.merchant.verificationStatus}</strong> ·{' '}
            {profile.merchant.verificationNotes ?? 'No notes'}
          </div>
          <form onSubmit={submitDoc} className="space-y-2 text-xs">
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full rounded-xl border border-stone-300 p-2"
            >
              {DOCUMENT_TYPES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <input
              required
              value={docNum}
              onChange={(e) => setDocNum(e.target.value)}
              placeholder="Document / License Number"
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <input
              required
              value={docUrl}
              onChange={(e) => setDocUrl(e.target.value)}
              placeholder="Document URL"
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-800 px-4 py-2 font-bold text-white"
            >
              Submit KYC Document
            </button>
          </form>

          <div className="space-y-1.5 border-t border-stone-100 pt-2 text-xs">
            {profile.documents.map((d) => (
              <div key={d.id} className="flex justify-between">
                <span>
                  {d.docType} ({d.documentNumber})
                </span>
                <span className="font-bold">{d.status}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200 bg-white p-5 space-y-3">
          <h3 className="text-base font-extrabold">Store Locations & Counter Staff</h3>
          <div className="space-y-1.5 text-xs">
            {profile.locations.map((l) => (
              <div key={l.id} className="rounded-lg bg-stone-50 p-2">
                <strong>{l.name}</strong> — {l.addressLine1}, {l.neighborhood}
              </div>
            ))}
          </div>
          <form onSubmit={addStaff} className="space-y-2 border-t border-stone-100 pt-2 text-xs">
            <div className="font-bold text-stone-700">Add Counter Staff</div>
            <input
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="Staff Full Name"
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <input
              type="email"
              required
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              placeholder="Staff Email"
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <input
              type="password"
              required
              minLength={8}
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              placeholder="Temporary Password"
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <select
              value={staffLocId}
              onChange={(e) => setStaffLocId(e.target.value)}
              className="w-full rounded-xl border border-stone-300 p-2"
            >
              <option value="">All Store Locations</option>
              {profile.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  Scope to: {l.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="rounded-xl bg-stone-900 px-4 py-2 font-bold text-white"
            >
              Add Counter Staff
            </button>
          </form>

          <div className="space-y-1 text-xs text-stone-600">
            {profile.staff.map((s) => (
              <div key={s.id} className="flex justify-between">
                <span>
                  {s.fullName} ({s.email})
                </span>
                <span>{s.locationName ?? 'All locations'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
