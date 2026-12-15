import { useState } from 'react';
import {
  formatNoShowDefaultLabel,
  formatTaxModeLabel,
  NO_SHOW_DEFAULT_OUTCOMES,
  NoShowDefaultOutcome,
  TAX_MODES,
  TaxMode,
} from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection, ConfirmDialog } from '@dezzlr/shared-ui';

export interface PlatformSettingsFormState {
  feePercentBps: number | string;
  feeMinPaise: number | string;
  feeMaxPaise: number | string;
  taxMode: TaxMode | string;
  taxRateBps: number | string;
  cancellationRefundCutoffMinutes: number | string;
  refundFeeOnEarlyCancel: boolean;
  sellerDecisionHours: number | string;
  noShowDefaultOutcome: NoShowDefaultOutcome | string;
  payoutHoldHours: number | string;
  maxOpenHoldsPerUser: number | string;
  cancellationPolicyText: string;
  noShowPolicyText: string;
  grievanceOfficerName: string;
  grievanceOfficerEmail: string;
  grievanceOfficerPhone: string;
}

export function SettingsPage({
  settingsForm,
  setSettingsForm,
  saving = false,
  onError,
  onSave,
}: {
  settingsForm: PlatformSettingsFormState;
  setSettingsForm: (next: PlatformSettingsFormState) => void;
  saving?: boolean;
  onError?: (msg: string) => void;
  onSave: () => Promise<void>;
}) {
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);

  const validateBeforeConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    const minFee = Number(settingsForm.feeMinPaise);
    const maxFee = Number(settingsForm.feeMaxPaise);
    const feePct = Number(settingsForm.feePercentBps);
    const taxRate = Number(settingsForm.taxRateBps);

    if (!Number.isFinite(feePct) || feePct < 0 || feePct > 5000) {
      onError?.('Platform fee percentage must be between 0 and 5000 bps.');
      return;
    }
    if (!Number.isFinite(minFee) || !Number.isFinite(maxFee) || minFee < 0 || maxFee < minFee) {
      onError?.('Maximum platform fee must be greater than or equal to minimum platform fee.');
      return;
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 2800) {
      onError?.('Tax rate must be between 0 and 2800 bps.');
      return;
    }
    if (!settingsForm.grievanceOfficerName.trim() || !settingsForm.grievanceOfficerEmail.trim()) {
      onError?.('Grievance officer name and email are required.');
      return;
    }
    onError?.('');
    setConfirmSaveOpen(true);
  };

  return (
    <>
      <form
        noValidate
        onSubmit={validateBeforeConfirm}
        className="space-y-4 text-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4DDD0] bg-white p-5">
          <div>
            <h1 className="text-lg font-extrabold text-[#18221D]">
              Platform Rules & Governance Settings
            </h1>
            <p className="text-stone-600">
              Changes apply strictly to newly created orders; existing orders retain their creation-time snapshot.
            </p>
          </div>
          <AsyncButton
            type="submit"
            busy={saving}
            busyLabel="Saving Settings..."
            className="rounded-xl bg-[#0B5D3B] px-5 py-2.5 font-bold text-white hover:bg-[#08452B]"
          >
            Save Platform Settings
          </AsyncButton>
        </div>

        <CollapsibleSection
          title="Platform Fee Formula & Tax Rules"
          subtitle="Percentage fee, minimum/maximum bounds, tax mode, and cancellation cutoff."
          defaultOpen={true}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block font-bold text-[#18221D]">
                Platform Fee Percent (bps, 500 = 5%)
                <input
                  type="number"
                  min={0}
                  max={5000}
                  disabled={saving}
                  value={settingsForm.feePercentBps}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feePercentBps: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Minimum platform fee (paise, 500 = ₹5)
                <input
                  type="number"
                  min={0}
                  max={50000}
                  disabled={saving}
                  value={settingsForm.feeMinPaise}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feeMinPaise: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Maximum platform fee (paise, 1500 = ₹15)
                <input
                  type="number"
                  min={0}
                  max={50000}
                  disabled={saving}
                  value={settingsForm.feeMaxPaise}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, feeMaxPaise: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block font-bold text-[#18221D]">
                Tax Mode
                <select
                  disabled={saving}
                  value={settingsForm.taxMode}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, taxMode: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold"
                >
                  {TAX_MODES.map((m) => (
                    <option key={m} value={m}>
                      {formatTaxModeLabel(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block font-bold text-[#18221D]">
                Tax Rate (bps, 1800 = 18%)
                <input
                  type="number"
                  min={0}
                  max={2800}
                  disabled={saving}
                  value={settingsForm.taxRateBps}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, taxRateBps: e.target.value })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Cancellation Refund Cutoff (minutes)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  disabled={saving}
                  value={settingsForm.cancellationRefundCutoffMinutes}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      cancellationRefundCutoffMinutes: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
                />
              </label>
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="No-Show, Payout Hold & Anti-Hoarding Rules"
          subtitle="Partner missed-pickup windows, payout release hold hours, and customer hold caps."
          defaultOpen={false}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
              <label className="flex items-start gap-2 font-bold text-[#18221D]">
                <input
                  type="checkbox"
                  disabled={saving}
                  checked={Boolean(settingsForm.refundFeeOnEarlyCancel)}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      refundFeeOnEarlyCancel: e.target.checked,
                    })
                  }
                  className="mt-0.5 h-4 w-4 rounded accent-[#0B5D3B]"
                />
                <span>Refund platform fee on early cancellation</span>
              </label>
              <p className="mt-1.5 text-[11px] text-stone-500">
                When checked, early customer cancellations refund food + platform fee. When unchecked, only food subtotal is refunded.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
              <label className="block font-bold text-[#18221D]">
                Partner decision window (hours)
                <input
                  type="number"
                  min={1}
                  max={168}
                  disabled={saving}
                  value={settingsForm.sellerDecisionHours}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      sellerDecisionHours: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-medium"
                />
              </label>
              <p className="mt-1.5 text-[11px] text-stone-500">
                Hours (1–168) after a missed pickup for the store to choose resold or unsold.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
              <label className="block font-bold text-[#18221D]">
                No-show timeout outcome
                <select
                  disabled={saving}
                  value={settingsForm.noShowDefaultOutcome}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      noShowDefaultOutcome: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-medium"
                >
                  {NO_SHOW_DEFAULT_OUTCOMES.map((outcome) => (
                    <option key={outcome} value={outcome}>
                      {formatNoShowDefaultLabel(outcome)}
                    </option>
                  ))}
                </select>
              </label>
              <p className="mt-1.5 text-[11px] text-stone-500">
                Default outcome when partner misses the decision deadline.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
              <label className="block font-bold text-[#18221D]">
                Partner payout hold (hours)
                <input
                  type="number"
                  min={0}
                  max={720}
                  disabled={saving}
                  value={settingsForm.payoutHoldHours}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      payoutHoldHours: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-medium"
                />
              </label>
              <p className="mt-1.5 text-[11px] text-stone-500">
                Hours (0–720) before a payable becomes eligible for payout batching.
              </p>
            </div>

            <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-3">
              <label className="block font-bold text-[#18221D]">
                Max open holds per customer
                <input
                  type="number"
                  min={1}
                  max={20}
                  disabled={saving}
                  value={settingsForm.maxOpenHoldsPerUser}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      maxOpenHoldsPerUser: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-white px-3 py-2 font-medium"
                />
              </label>
              <p className="mt-1.5 text-[11px] text-stone-500">
                Maximum unpaid reservation holds allowed per customer (1–20).
              </p>
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Policy Texts & Grievance Officer Contact"
          subtitle="Shown in customer legal notices and support escalation screens."
          defaultOpen={false}
        >
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <label className="block font-bold text-[#18221D]">
                Cancellation Policy Copy
                <textarea
                  rows={2}
                  disabled={saving}
                  value={settingsForm.cancellationPolicyText}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      cancellationPolicyText: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] p-2.5 font-normal"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                No-Show Policy Copy
                <textarea
                  rows={2}
                  disabled={saving}
                  value={settingsForm.noShowPolicyText}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      noShowPolicyText: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] p-2.5 font-normal"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <label className="block font-bold text-[#18221D]">
                Grievance Officer Name
                <input
                  disabled={saving}
                  value={settingsForm.grievanceOfficerName}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerName: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-medium"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Grievance Officer Email
                <input
                  type="email"
                  disabled={saving}
                  value={settingsForm.grievanceOfficerEmail}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerEmail: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-medium"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Grievance Officer Phone
                <input
                  disabled={saving}
                  value={settingsForm.grievanceOfficerPhone}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      grievanceOfficerPhone: e.target.value,
                    })
                  }
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-medium"
                />
              </label>
            </div>
          </div>
        </CollapsibleSection>
      </form>

      <ConfirmDialog
        open={confirmSaveOpen}
        title="Apply updated platform settings?"
        message="Updated fees, taxes, hold hours, and policy copy will apply immediately to newly created orders and legal pages."
        confirmLabel="Apply Settings"
        cancelLabel="Cancel"
        busy={saving}
        onConfirm={async () => {
          await onSave();
          setConfirmSaveOpen(false);
        }}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </>
  );
}
