import { useState } from 'react';
import {
  CANCELLATION_POLICY, MISSED_PICKUP_POLICY, PAYMENT_EXCEPTIONS,
  formatTaxModeLabel,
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
  payoutHoldHours: number | string;
  maxOrderValuePaise: number | string;
  maxDailyOrders: number | string;
  maxActiveShops: number | string;
  reservationsPaused: boolean;
  inviteOnly: boolean;
  maxOpenHoldsPerUser: number | string;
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
          subtitle="Percentage fee, minimum and maximum amounts, and tax mode."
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
            </div>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Payout and reservation holds"
          subtitle="Set payout hold hours and the maximum open holds per customer."
          defaultOpen={false}
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
            <fieldset className="col-span-full grid gap-3 rounded-xl border p-4 sm:grid-cols-3" disabled={saving}>
              <legend className="font-bold">Pilot limits</legend>
              {([['maxOrderValuePaise','Maximum including tax and fee (paise, ₹300 = 30000)'],
                ['maxDailyOrders','Reservations per IST day including cancellations'],
                ['maxActiveShops','Active verified locations']] as const).map(([key,label]) =>
                <label key={key}>{label}
                  <input required type="number" min={1} value={settingsForm[key]}
                    className="mt-1 w-full rounded-xl border p-2"
                    onChange={e=>setSettingsForm({...settingsForm,[key]:e.target.value})}/>
                </label>)}
              {(['inviteOnly','reservationsPaused'] as const).map(key =>
                <label key={key}><input type="checkbox" checked={settingsForm[key]}
                  onChange={e=>setSettingsForm({...settingsForm,[key]:e.target.checked})}/>
                  {key==='inviteOnly'?' Invited customers only':' Pause new reservations'}</label>)}
            </fieldset>
          </div>
        </CollapsibleSection>

        <CollapsibleSection
          title="Policy Texts & Grievance Officer Contact"
          subtitle="Shown in customer legal notices and support escalation screens."
          defaultOpen={false}
        >
          <div className="space-y-4">
            <section className="space-y-2 rounded-xl bg-stone-50 p-3 text-sm">
              <h3 className="font-bold">Payment and pickup policy</h3>
              <p>{CANCELLATION_POLICY}</p>
              <p>{MISSED_PICKUP_POLICY}</p>
              <p>{PAYMENT_EXCEPTIONS}</p>
            </section>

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
