import { useState } from 'react';
import { AlertTriangle, ArrowLeft, Trash2 } from 'lucide-react';
import { ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { t } from '../lib/translations';
import { ApiError } from '../lib/api';

export function AccountDeletePage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { session, deleteAccount, locale } = useAuthCart();
  const hi = locale === 'hi';

  const [acknowledged, setAcknowledged] = useState(false);
  const [confirmInput, setConfirmInput] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');
  const [dialogError, setDialogError] = useState('');

  if (!session) {
    return <Navigate to="/account" replace />;
  }

  const readyToDelete =
    acknowledged && confirmInput.trim().toUpperCase() === 'DELETE';

  const handleFinalDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setError('');
    setDialogError('');
    try {
      await deleteAccount();
      setDialogOpen(false);
      toast.info(hi ? 'आपका Dezzlr खाता हटा दिया गया है।' : 'Your Dezzlr account has been deleted.');
      navigate('/account');
    } catch (err) {
      const msg =
        hi
          ? err instanceof ApiError && err.code === 'ACCOUNT_DELETE_BLOCKED'
            ? 'पहले सक्रिय आरक्षण और पिकअप पूरे करें और खुले विवाद का समाधान होने दें।'
            : 'अभी खाता हटाया नहीं जा सका। फिर कोशिश करें।'
          : err instanceof ApiError
            ? err.message
            : 'Unable to delete account right now. Check whether you have any active reservations.';
      setDialogError(msg);
      setError(msg);
      toast.error(msg);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-4 pt-4 md:px-0 md:pt-0">
      <div>
        <Link
          to="/account"
          className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B5D3B] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> {hi ? 'खाते पर वापस जाएँ' : 'Back to Account'}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[#18221D]">
          {hi ? 'खाता हटाएँ' : 'Delete Account'}
        </h1>
        <p className="text-xs text-stone-600">
          {hi ? 'आगे बढ़ने से पहले पढ़ें कि खाता हटाने पर क्या होगा।' : 'Review how permanent account deletion works before proceeding.'}
        </p>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {error}
        </div>
      )}

      <div className="space-y-4 rounded-3xl border border-red-200 bg-white p-5 sm:p-6">
        <div className="flex items-start gap-3 rounded-2xl border border-red-100 bg-red-50/70 p-4 text-xs text-red-950">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700" />
          <div className="space-y-2 leading-relaxed">
            <div className="text-sm font-extrabold">{hi ? 'खाता हटाने से पहले' : 'Before you delete your account'}</div>
            <ul className="list-disc space-y-1.5 pl-4">
              <li>
                {hi ? 'पहले सक्रिय आरक्षण और पिकअप पूरे करें और खुले विवाद का समाधान होने दें।'
                  : 'Finish any active reservations and pickups and wait for open disputes to be resolved.'}
              </li>
              <li>
                {hi ? 'आपका लॉगिन, सहेजा गया पता, फ़ोन नंबर, ईमेल, सूचना टोकन और पसंदीदा दुकानें हटा दी जाएँगी।'
                  : 'Your login access, saved address, phone number, email, notification tokens, and store follow preferences will be removed immediately.'}
              </li>
              <li>
                {hi ? 'हिसाब और दुकानदारों से मिलान के लिए खाते के आईडी के साथ बिल, भुगतान के संदर्भ, रिफंड और विवादों के रिकॉर्ड रखे जाएँगे।'
                  : 'Order invoices linked to an internal ID, payment references, refund logs, and dispute history remain preserved for accounting and merchant reconciliation.'}
              </li>
            </ul>
          </div>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 text-xs font-semibold text-[#18221D]">
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-red-700"
          />
          <span>
            {hi ? 'मैं समझता हूँ कि मेरी प्रोफ़ाइल के संपर्क विवरण हट जाएँगे, खाते की पहुँच बंद हो जाएगी और पुराने वित्तीय रिकॉर्ड रखे जाएँगे।'
              : 'I understand my profile contact details will be removed, I will lose access to this account, and historical financial records remain preserved.'}
          </span>
        </label>

        <label className="block text-xs font-bold text-[#18221D]">
          {hi ? 'खाता हटाने के लिए ' : 'Type '}<span className="font-mono text-red-700">DELETE</span>
          {hi ? ' लिखें' : ' to enable account removal'}
          <input
            type="text"
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder={hi ? 'DELETE लिखें' : 'Type DELETE'}
            className="mt-1.5 w-full rounded-xl border border-[#DDD4C4] bg-[#FBF9F4] px-3.5 py-2.5 font-mono text-sm"
          />
        </label>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[#EFEAE0] pt-4">
          <Link
            to="/account"
            className="rounded-xl border border-[#DDD4C4] px-4 py-2.5 text-xs font-bold text-stone-700"
          >
            {hi ? 'खाता रखें' : 'Keep Account'}
          </Link>
          <button
            type="button"
            disabled={!readyToDelete || deleting}
            onClick={() => {
              setDialogError('');
              setDialogOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-red-700 px-5 py-2.5 text-xs font-extrabold text-white hover:bg-red-800 disabled:opacity-45"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {hi ? t(locale, 'deleteMyAccount') : 'Delete My Account'}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={dialogOpen}
        title={hi ? 'अपना Dezzlr खाता हमेशा के लिए हटाएँ?' : 'Permanently delete your Dezzlr account?'}
        message={hi ? 'इसे वापस नहीं लिया जा सकता। आप तुरंत लॉग आउट हो जाएँगे और आपके संपर्क विवरण हटा दिए जाएँगे।'
          : 'This action cannot be undone. You will be signed out immediately and your profile contact details will be removed.'}
        error={dialogError}
        confirmLabel={hi ? 'हाँ, खाता हटाएँ' : 'Yes, Delete Account'}
        cancelLabel={t(locale, 'cancel')}
        tone="danger"
        busy={deleting}
        onConfirm={() => void handleFinalDelete()}
        onCancel={() => {
          setDialogError('');
          setDialogOpen(false);
        }}
      />
    </div>
  );
}
