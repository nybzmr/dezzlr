import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileText,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  DOCUMENT_TYPES,
  formatDocTypeLabel,
  formatIstDate,
  formatVerificationStatusLabel,
} from '@dezzlr/shared';
import {
  ApiError,
  apiFetch,
  apiUploadFormData,
  fetchProtectedBlob,
} from '../lib/api';

interface KycProfilePayload {
  merchant: {
    id: string;
    businessName: string;
    legalName?: string;
    fssaiLicenseNo: string;
    fssaiValidUntil: string | null;
    fssaiStatus: string;
    gstNo?: string | null;
    contactPhone: string | null;
    verificationStatus: string;
    verificationNotes: string | null;
    verifiedAt?: string | null;
  };
  documents: Array<{
    id: string;
    docType: string;
    documentNumber: string;
    fileName: string;
    mimeType?: string | null;
    fileSizeBytes?: number | null;
    hasPrivateFile?: boolean;
    status: string;
    createdAt?: string;
  }>;
}

export function KycVerificationPage({
  profile,
  onReload,
}: {
  profile: KycProfilePayload;
  onReload: () => Promise<void>;
}) {
  const m = profile.merchant;
  const [docType, setDocType] = useState('FSSAI_LICENSE');
  const [docNum, setDocNum] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fssaiValidUntil, setFssaiValidUntil] = useState(
    m.fssaiValidUntil ? String(m.fssaiValidUntil).slice(0, 10) : '',
  );
  const [contactPhone, setContactPhone] = useState(m.contactPhone ?? '');
  const [savingDetails, setSavingDetails] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const updateFssaiContact = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDetails(true);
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
      setMsg('FSSAI validity and private store phone updated.');
      await onReload();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Unable to save details.');
    } finally {
      setSavingDetails(false);
    }
  };

  const uploadPrivateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      setErr('Choose a PDF, JPEG, PNG, or WebP document file first.');
      return;
    }
    setUploadingDoc(true);
    setErr('');
    setMsg('');
    try {
      const formData = new FormData();
      formData.append('docType', docType);
      formData.append('documentNumber', docNum.trim());
      formData.append('file', docFile);

      await apiUploadFormData('/merchant/documents/upload', formData);
      setDocNum('');
      setDocFile(null);
      setMsg('Verification document uploaded privately for compliance review.');
      await onReload();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Document upload failed.');
    } finally {
      setUploadingDoc(false);
    }
  };

  const viewPrivateDoc = async (docId: string) => {
    setErr('');
    try {
      const blob = await fetchProtectedBlob(`/merchant/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Unable to open document.');
    }
  };

  const statusTone = (status: string) =>
    status === 'VERIFIED' || status === 'APPROVED'
      ? 'bg-emerald-100 text-[#0B5D3B]'
      : status === 'REJECTED' || status === 'SUSPENDED'
        ? 'bg-red-100 text-red-800'
        : 'bg-amber-100 text-amber-900';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          KYC & FSSAI Verification
        </h1>
        <p className="text-xs text-stone-600">
          Compliance records are kept private and reviewed by Dezzlr Trust & Safety before stores go live. Never shared publicly on your storefront.
        </p>
      </div>

      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-950">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#0B5D3B]" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{err}</span>
        </div>
      )}

      {/* Current Verification Status Summary */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>Business KYC Status</span>
            <ShieldCheck className="h-4 w-4 text-[#0B5D3B]" />
          </div>
          <div className="mt-2">
            <span
              className={`inline-block rounded-full px-3 py-1 text-xs font-extrabold ${statusTone(
                m.verificationStatus,
              )}`}
            >
              {formatVerificationStatusLabel(m.verificationStatus)}
            </span>
          </div>
          {m.legalName && (
            <div className="mt-2 text-xs text-stone-600">Legal entity: {m.legalName}</div>
          )}
        </div>

        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="flex items-center justify-between text-xs font-semibold text-stone-500">
            <span>FSSAI Food Licence</span>
            <FileText className="h-4 w-4 text-[#0B5D3B]" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span
              className={`inline-block rounded-full px-3 py-1 text-xs font-extrabold ${statusTone(
                m.fssaiStatus,
              )}`}
            >
              {formatVerificationStatusLabel(m.fssaiStatus)}
            </span>
          </div>
          <div className="mt-2 text-xs text-stone-600">
            Licence No: <span className="font-mono font-semibold">{m.fssaiLicenseNo}</span>
            {m.fssaiValidUntil && ` · Valid until ${formatIstDate(m.fssaiValidUntil)}`}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-4">
          <div className="text-xs font-semibold text-stone-500">Verification Review Note</div>
          <p className="mt-2 text-xs text-[#18221D]">
            {m.verificationNotes?.trim() || 'No pending review remarks.'}
          </p>
          {m.verifiedAt && (
            <div className="mt-2 text-[11px] text-stone-500">
              Verified on {formatIstDate(m.verifiedAt)}
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Upload Private Verification Documents */}
        <div className="space-y-4 rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-6">
          <div>
            <h2 className="text-base font-extrabold text-[#18221D]">
              Upload Verification Document
            </h2>
            <p className="text-xs text-stone-500">
              Accepted formats: PDF, JPEG, PNG, or WebP up to 5 MB. Stored securely outside public access.
            </p>
          </div>

          <form onSubmit={uploadPrivateDoc} className="space-y-3 text-xs">
            <label className="block font-bold text-[#18221D]">
              Document Type
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 font-semibold"
              >
                {DOCUMENT_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {formatDocTypeLabel(d)}
                  </option>
                ))}
              </select>
            </label>

            <label className="block font-bold text-[#18221D]">
              Document / Licence Number
              <input
                required
                value={docNum}
                onChange={(e) => setDocNum(e.target.value)}
                placeholder="Enter official registration or ID number"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5"
              />
            </label>

            <label className="block font-bold text-[#18221D]">
              Select File
              <input
                type="file"
                required
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] p-2"
              />
            </label>

            <button
              type="submit"
              disabled={uploadingDoc}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2.5 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
            >
              <Upload className="h-4 w-4" />
              {uploadingDoc ? 'Uploading...' : 'Submit Private Document'}
            </button>
          </form>

          <form
            onSubmit={updateFssaiContact}
            className="space-y-3 border-t border-stone-100 pt-4 text-xs"
          >
            <div className="font-extrabold text-[#18221D]">
              Update Licence Validity & Private Contact
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="font-bold text-[#18221D]">
                FSSAI Valid Until
                <input
                  type="date"
                  value={fssaiValidUntil}
                  onChange={(e) => setFssaiValidUntil(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
              <label className="font-bold text-[#18221D]">
                Owner / Store Phone
                <input
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="+91..."
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingDetails}
              className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-4 py-2 font-bold text-[#18221D] hover:bg-stone-200 disabled:opacity-50"
            >
              {savingDetails ? 'Saving...' : 'Update Compliance Details'}
            </button>
          </form>
        </div>

        {/* Submitted Documents & Review History */}
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-6">
          <h2 className="text-base font-extrabold text-[#18221D]">
            Submitted Documents
          </h2>
          <p className="text-xs text-stone-500">
            Uploaded files stay protected with authenticated access only.
          </p>

          {profile.documents.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-500">
              No verification documents uploaded yet. Upload your FSSAI certificate and business ID on the left.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {profile.documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  <div>
                    <div className="font-bold text-[#18221D]">
                      {formatDocTypeLabel(doc.docType)}
                    </div>
                    <div className="mt-0.5 text-[11px] text-stone-500">
                      Number: <span className="font-mono">{doc.documentNumber}</span>
                      {doc.fileName ? ` · ${doc.fileName}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusTone(
                        doc.status,
                      )}`}
                    >
                      {formatVerificationStatusLabel(doc.status)}
                    </span>
                    {doc.hasPrivateFile && (
                      <button
                        type="button"
                        onClick={() => void viewPrivateDoc(doc.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-emerald-50"
                      >
                        <ExternalLink className="h-3 w-3" /> View File
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
