import { useEffect, useRef, useState } from 'react';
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
  AsyncButton,
  CollapsibleSection,
  useToast,
} from '@dezzlr/shared-ui';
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
  const isVerified = m.verificationStatus === 'VERIFIED';
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [docType, setDocType] = useState('FSSAI_LICENSE');
  const [docNum, setDocNum] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [fssaiValidUntil, setFssaiValidUntil] = useState(
    m.fssaiValidUntil ? String(m.fssaiValidUntil).slice(0, 10) : '',
  );
  const [contactPhone, setContactPhone] = useState(m.contactPhone ?? '');
  const [savingDetails, setSavingDetails] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [viewingDocIds, setViewingDocIds] = useState<Set<string>>(() => new Set());
  const [uploadPanelOpen, setUploadPanelOpen] = useState(
    () => !isVerified || profile.documents.length === 0,
  );
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    setFssaiValidUntil(m.fssaiValidUntil ? String(m.fssaiValidUntil).slice(0, 10) : '');
    setContactPhone(m.contactPhone ?? '');
  }, [m.fssaiValidUntil, m.contactPhone]);

  const updateFssaiContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingDetails) return;

    const cleanPhone = contactPhone.trim();
    if (!fssaiValidUntil && !cleanPhone) {
      setErr('Enter an FSSAI expiry date or owner contact phone before saving.');
      return;
    }

    setSavingDetails(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/me', {
        method: 'PATCH',
        body: JSON.stringify({
          ...(fssaiValidUntil ? { fssaiValidUntil } : {}),
          ...(cleanPhone ? { contactPhone: cleanPhone } : {}),
        }),
      });
      await onReload();
      setMsg('Compliance validity and private store phone updated.');
      toast.success('Compliance details updated.');
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Unable to save details.';
      setErr(text);
      toast.error(text);
    } finally {
      setSavingDetails(false);
    }
  };

  const uploadPrivateDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploadingDoc) return;
    if (!docNum.trim()) {
      setErr('Enter the official document or licence number.');
      return;
    }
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
      if (fileInputRef.current) fileInputRef.current.value = '';
      await onReload();
      setMsg('Verification document uploaded privately for compliance review.');
      toast.success('Verification document uploaded.');
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Document upload failed.';
      setErr(text);
      toast.error(text);
    } finally {
      setUploadingDoc(false);
    }
  };

  const viewPrivateDoc = async (docId: string) => {
    if (viewingDocIds.has(docId)) return;
    setViewingDocIds((prev) => new Set(prev).add(docId));
    setErr('');
    try {
      const blob = await fetchProtectedBlob(`/merchant/documents/${docId}/file`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'verification-document';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Unable to open document.';
      setErr(text);
      toast.error(text);
    } finally {
      setViewingDocIds((prev) => {
        const next = new Set(prev);
        next.delete(docId);
        return next;
      });
    }
  };

  const statusTone = (status: string) =>
    status === 'VERIFIED' || status === 'APPROVED'
      ? 'bg-emerald-100 text-[#0B5D3B]'
      : status === 'REJECTED' || status === 'SUSPENDED'
        ? 'bg-red-100 text-red-800'
        : 'bg-amber-100 text-amber-900';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          KYC & FSSAI Verification
        </h1>
        <p className="text-xs text-stone-600">
          Compliance records stay private for Dezzlr Trust & Safety review and are never shown on your storefront.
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Submitted Documents (Primary reference) */}
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-6">
          <h2 className="text-base font-extrabold text-[#18221D]">
            Submitted Documents ({profile.documents.length})
          </h2>
          <p className="text-xs text-stone-500">
            Uploaded files stay protected with authenticated access only.
          </p>

          {profile.documents.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-500">
              No verification documents uploaded yet. Upload your FSSAI certificate and business ID to verify your store.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {profile.documents.map((doc) => {
                const opening = viewingDocIds.has(doc.id);
                return (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#18221D]">
                        {formatDocTypeLabel(doc.docType)}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-stone-500">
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
                        <AsyncButton
                          type="button"
                          busy={opening}
                          busyLabel="Opening..."
                          icon={<ExternalLink className="h-3 w-3" />}
                          onClick={() => void viewPrivateDoc(doc.id)}
                          className="rounded-lg border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1 text-[11px] font-bold text-[#0B5D3B] hover:bg-emerald-50"
                        >
                          Download file for isolated review
                        </AsyncButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Contextual Upload & Compliance Forms */}
        <div className="space-y-4 lg:col-span-6">
          <CollapsibleSection
            title="Upload Verification Document"
            subtitle="Accepted: PDF, JPEG, PNG, or WebP up to 5 MB."
            open={uploadPanelOpen}
            onToggle={setUploadPanelOpen}
          >
            <form onSubmit={uploadPrivateDoc} className="space-y-3 text-xs">
              <label className="block font-bold text-[#18221D]">
                Document Type
                <select
                  disabled={uploadingDoc}
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 font-semibold disabled:opacity-60"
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
                  disabled={uploadingDoc}
                  value={docNum}
                  onChange={(e) => setDocNum(e.target.value)}
                  placeholder="Enter official registration or ID number"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2.5 disabled:opacity-60"
                />
              </label>

              <label className="block font-bold text-[#18221D]">
                Select File
                <input
                  ref={fileInputRef}
                  type="file"
                  required
                  disabled={uploadingDoc}
                  accept=".pdf,image/jpeg,image/png,image/webp"
                  onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] p-2 disabled:opacity-60"
                />
              </label>

              <AsyncButton
                type="submit"
                busy={uploadingDoc}
                busyLabel="Uploading Document..."
                icon={<Upload className="h-4 w-4" />}
                className="rounded-xl bg-[#0B5D3B] px-4 py-2.5 font-bold text-white hover:bg-[#08452B]"
              >
                Submit Private Document
              </AsyncButton>
            </form>
          </CollapsibleSection>

          <CollapsibleSection
            title="Update Licence Validity & Private Phone"
            subtitle="Keep your FSSAI renewal date and compliance contact current."
            defaultOpen={!m.fssaiValidUntil}
          >
            <form onSubmit={updateFssaiContact} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="font-bold text-[#18221D]">
                  FSSAI Valid Until
                  <input
                    type="date"
                    disabled={savingDetails}
                    value={fssaiValidUntil}
                    onChange={(e) => setFssaiValidUntil(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 disabled:opacity-60"
                  />
                </label>
                <label className="font-bold text-[#18221D]">
                  Owner / Store Phone
                  <input
                    disabled={savingDetails}
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    placeholder="+91..."
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 disabled:opacity-60"
                  />
                </label>
              </div>
              <AsyncButton
                type="submit"
                busy={savingDetails}
                busyLabel="Saving..."
                className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-4 py-2 font-bold text-[#18221D] hover:bg-stone-200"
              >
                Update Compliance Details
              </AsyncButton>
            </form>
          </CollapsibleSection>
        </div>
      </div>
    </div>
  );
}
