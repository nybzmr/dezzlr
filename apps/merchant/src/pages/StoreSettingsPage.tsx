import { useState } from 'react';
import { BellRing } from 'lucide-react';
import {
  DOCUMENT_TYPES,
  formatDocTypeLabel,
  formatStaffRoleLabel,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import { MerchantAccountSecurityCard } from '../components/MerchantAccountSecurityCard';
import { triggerOrderAlert } from '../lib/alerts';
import {
  ApiError,
  apiFetch,
  apiUploadFormData,
  fetchProtectedBlob,
} from '../lib/api';
import { useMerchantI18n } from '../lib/i18n';

interface MerchantProfilePayload {
  merchant: {
    id: string;
    businessName: string;
    businessType: string;
    fssaiLicenseNo: string;
    fssaiValidUntil: string | null;
    fssaiStatus: string;
    contactPhone: string | null;
    verificationStatus: string;
    verificationNotes: string | null;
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
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    hasPrivateFile?: boolean;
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

export function StoreSettingsPage({
  profile,
  onReload,
}: {
  profile: MerchantProfilePayload;
  onReload: () => Promise<void>;
}) {
  const { t } = useMerchantI18n();
  const [docType, setDocType] = useState('FSSAI_LICENSE');
  const [docNum, setDocNum] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fssaiValidUntil, setFssaiValidUntil] = useState(
    profile.merchant.fssaiValidUntil
      ? String(profile.merchant.fssaiValidUntil).slice(0, 10)
      : '',
  );
  const [contactPhone, setContactPhone] = useState(profile.merchant.contactPhone ?? '');

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffLocId, setStaffLocId] = useState('');
  const [staffRole, setStaffRole] = useState<'COUNTER_STAFF' | 'MANAGER'>('COUNTER_STAFF');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [notifPerm, setNotifPerm] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  );

  const updateFssaiContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/me', {
        method: 'PATCH',
        body: JSON.stringify({
          ...(fssaiValidUntil ? { fssaiValidUntil } : {}),
          ...(contactPhone.trim() ? { contactPhone: contactPhone.trim() } : {}),
        }),
      });
      setMsg('Store FSSAI & contact details saved.');
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Profile update failed');
    }
  };

  const uploadPrivateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      setErr('Please choose a PDF, JPEG, PNG, or WEBP document file to upload.');
      return;
    }
    setErr('');
    setMsg('');
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('documentNumber', docNum);
      formData.append('file', docFile);

      await apiUploadFormData('/merchant/documents/upload', formData);
      setDocNum('');
      setDocFile(null);
      setMsg('Private KYC document uploaded securely for Admin review.');
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Document upload failed');
    }
  };

  const viewPrivateDoc = async (docId: string) => {
    setErr('');
    try {
      const blob = await fetchProtectedBlob(`/merchant/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Unable to view document');
    }
  };

  const addStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: staffName,
          email: staffEmail,
          password: staffPassword,
          locationId: staffLocId || null,
          staffRole,
        }),
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffRole('COUNTER_STAFF');
      setMsg('Staff member added and scoped cleanly.');
      await onReload();
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : 'Failed to add staff');
    }
  };

  const handleTestAlert = async () => {
    setErr('');
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      const perm = await Notification.requestPermission().catch(() => 'denied');
      setNotifPerm(perm);
    }
    await triggerOrderAlert({
      title: 'Dezzlr Test Order Alert',
      body: 'Live order audio chime & browser notification check passed.',
    });
    setMsg(t('testAlertFiredMsg'));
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

      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-950">
        {t('prepayPayoutNotice')}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 bg-white p-4">
        <div className="flex items-start gap-2.5 text-xs">
          <BellRing className="mt-0.5 h-4 w-4 shrink-0 text-emerald-800" />
          <div>
            <div className="text-sm font-extrabold text-stone-900">
              {t('alertsSectionTitle')}
            </div>
            <p className="mt-0.5 text-stone-600">{t('alertsSectionBody')}</p>
            <div className="mt-1 text-[11px] font-semibold text-stone-500">
              Browser notification permission: <strong>{notifPerm}</strong>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleTestAlert()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700"
        >
          <BellRing className="h-3.5 w-3.5" />
          {t('testAlertBtn')}
        </button>
      </div>

      {/* KYC Documents & Staff */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="space-y-4 rounded-2xl border border-stone-200 bg-white p-5">
          <div>
            <h3 className="text-base font-extrabold">KYC & FSSAI Verification</h3>
            <div className="mt-1 text-xs text-stone-600">
              KYC status:{' '}
              <strong>
                {formatVerificationStatusLabel(profile.merchant.verificationStatus)}
              </strong>{' '}
              · FSSAI:{' '}
              <strong>
                {formatVerificationStatusLabel(profile.merchant.fssaiStatus)}
              </strong>{' '}
              (License {profile.merchant.fssaiLicenseNo})
            </div>
            {profile.merchant.verificationNotes && (
              <div className="mt-1 text-xs text-stone-500">
                Note: {profile.merchant.verificationNotes}
              </div>
            )}
          </div>

          <form
            onSubmit={updateFssaiContact}
            className="grid grid-cols-1 gap-2 border-t border-stone-100 pt-3 text-xs sm:grid-cols-3"
          >
            <div>
              <label className="font-semibold text-stone-600">FSSAI Valid Until</label>
              <input
                type="date"
                value={fssaiValidUntil}
                onChange={(e) => setFssaiValidUntil(e.target.value)}
                className="mt-1 w-full rounded-xl border border-stone-300 p-2"
              />
            </div>
            <div>
              <label className="font-semibold text-stone-600">Store Contact Phone</label>
              <input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="+91..."
                className="mt-1 w-full rounded-xl border border-stone-300 p-2"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-xl border border-stone-300 bg-stone-900 py-2 font-bold text-white"
              >
                Update Details
              </button>
            </div>
          </form>

          <form
            onSubmit={uploadPrivateDoc}
            className="space-y-2 border-t border-stone-100 pt-3 text-xs"
          >
            <div className="font-bold text-stone-700">
              Upload Private Verification File (PDF, JPG, PNG, WEBP · Max 5MB)
            </div>
            <select
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="w-full rounded-xl border border-stone-300 p-2"
            >
              {DOCUMENT_TYPES.map((d) => (
                <option key={d} value={d}>
                  {formatDocTypeLabel(d)}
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
              type="file"
              required
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
              className="w-full rounded-xl border border-stone-300 p-2"
            />
            <button
              type="submit"
              className="rounded-xl bg-emerald-800 px-4 py-2 font-bold text-white"
            >
              Upload KYC Document
            </button>
          </form>

          <div className="space-y-1.5 border-t border-stone-100 pt-2 text-xs">
            {profile.documents.map((d) => (
              <div key={d.id} className="flex items-center justify-between gap-2">
                <span>
                  {formatDocTypeLabel(d.docType)} ({d.documentNumber}) ·{' '}
                  <span className="font-bold">
                    {formatVerificationStatusLabel(d.status)}
                  </span>
                </span>
                {d.hasPrivateFile && (
                  <button
                    type="button"
                    onClick={() => void viewPrivateDoc(d.id)}
                    className="rounded-lg border border-stone-300 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                  >
                    View File
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3 rounded-2xl border border-stone-200 bg-white p-5">
          <h3 className="text-base font-extrabold">Store Locations & Counter Staff</h3>
          <div className="space-y-1.5 text-xs">
            {profile.locations.map((l) => (
              <div key={l.id} className="rounded-lg bg-stone-50 p-2">
                <strong>{l.name}</strong> — {l.addressLine1}, {l.neighborhood}, {l.city}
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
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as 'COUNTER_STAFF' | 'MANAGER')}
              className="w-full rounded-xl border border-stone-300 p-2"
            >
              <option value="COUNTER_STAFF">Counter Staff (QR Scan & Listings only)</option>
              <option value="MANAGER">Manager (includes No-Shows & Payout view)</option>
            </select>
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
                  {s.fullName} ({s.email}) ·{' '}
                  <strong>{formatStaffRoleLabel(s.staffRole)}</strong>
                </span>
                <span>{s.locationName ?? 'All locations'}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <MerchantAccountSecurityCard
        onNotice={(m) => {
          setErr('');
          setMsg(m);
        }}
        onError={(e2) => {
          setMsg('');
          setErr(e2);
        }}
      />
    </div>
  );
}
