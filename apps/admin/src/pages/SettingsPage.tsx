import {
  NO_SHOW_DEFAULT_OUTCOMES,
  NoShowDefaultOutcome,
  TAX_MODES,
  TaxMode,
} from '@dezzlr/shared';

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
  onSave,
}: {
  settingsForm: PlatformSettingsFormState;
  setSettingsForm: (next: PlatformSettingsFormState) => void;
  onSave: (e: React.FormEvent) => Promise<void>;
}) {
  return (
    <form
      onSubmit={(e) => void onSave(e)}
      className="space-y-5 rounded-2xl border border-stone-200 bg-white p-6 text-xs"
    >
      <div>
        <h2 className="text-base font-extrabold text-stone-900">
          Platform Fee Formula, No-Show Rules, Payout Holds & Policies
        </h2>
        <p className="text-stone-500">
          Changes apply strictly to newly created orders; existing orders retain their creation-time snapshot. Obtain CA/legal review before enabling GST.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="font-bold text-stone-700">
            Platform Fee Percent (bps, 500 = 5%)
          </label>
          <input
            type="number"
            min={0}
            max={5000}
            value={settingsForm.feePercentBps}
            onChange={(e) =>
              setSettingsForm({ ...settingsForm, feePercentBps: e.target.value })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">
            Min Platform Fee (paise, 500 = ₹5)
          </label>
          <input
            type="number"
            min={0}
            max={50000}
            value={settingsForm.feeMinPaise}
            onChange={(e) =>
              setSettingsForm({ ...settingsForm, feeMinPaise: e.target.value })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">
            Max Platform Fee (paise, 1500 = ₹15)
          </label>
          <input
            type="number"
            min={0}
            max={50000}
            value={settingsForm.feeMaxPaise}
            onChange={(e) =>
              setSettingsForm({ ...settingsForm, feeMaxPaise: e.target.value })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="font-bold text-stone-700">
            Tax Mode (Pending CA Sign-Off)
          </label>
          <select
            value={settingsForm.taxMode}
            onChange={(e) =>
              setSettingsForm({ ...settingsForm, taxMode: e.target.value })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          >
            {TAX_MODES.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="font-bold text-stone-700">
            Tax Rate (bps, 1800 = 18%)
          </label>
          <input
            type="number"
            min={0}
            max={2800}
            value={settingsForm.taxRateBps}
            onChange={(e) =>
              setSettingsForm({ ...settingsForm, taxRateBps: e.target.value })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">
            Cancellation Refund Cutoff (minutes before pickup)
          </label>
          <input
            type="number"
            min={0}
            max={1440}
            value={settingsForm.cancellationRefundCutoffMinutes}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                cancellationRefundCutoffMinutes: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
      </div>

      <div className="rounded-xl border border-stone-200 bg-stone-50 p-4">
        <h3 className="text-sm font-extrabold text-stone-900">
          Prepay Cancellation, No-Show, Payout Hold & Anti-Hoarding Rules
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <label className="flex items-start gap-2 font-bold text-stone-800">
              <input
                type="checkbox"
                checked={Boolean(settingsForm.refundFeeOnEarlyCancel)}
                onChange={(e) =>
                  setSettingsForm({
                    ...settingsForm,
                    refundFeeOnEarlyCancel: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4 rounded border-stone-300"
              />
              <span>Refund platform fee on early cancel (`refund_fee_on_early_cancel`)</span>
            </label>
            <p className="mt-1.5 text-[11px] text-stone-500">
              When checked, customers who cancel before the pickup cutoff receive a full refund (food + platform fee). When unchecked, only the food subtotal is refunded.
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <label className="font-bold text-stone-800">
              Seller decision window (`seller_decision_hours`)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={settingsForm.sellerDecisionHours}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  sellerDecisionHours: e.target.value,
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 p-2"
            />
            <p className="mt-1.5 text-[11px] text-stone-500">
              Hours (1–168, default 12) after a no-show for the store to choose RESOLD (refund food) or UNSOLD (keep food payment) before timeout applies.
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <label className="font-bold text-stone-800">
              No-show timeout outcome (`no_show_default_outcome`)
            </label>
            <select
              value={settingsForm.noShowDefaultOutcome}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  noShowDefaultOutcome: e.target.value,
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 p-2"
            >
              {NO_SHOW_DEFAULT_OUTCOMES.map((outcome) => (
                <option key={outcome} value={outcome}>
                  {outcome}
                </option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-stone-500">
              Automatic outcome when the merchant misses the decision deadline. REFUND_CUSTOMER refunds the food portion; KEEP_FOR_MERCHANT credits the merchant payable.
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <label className="font-bold text-stone-800">
              Merchant payout hold (`payout_hold_hours`)
            </label>
            <input
              type="number"
              min={0}
              max={720}
              value={settingsForm.payoutHoldHours}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  payoutHoldHours: e.target.value,
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 p-2"
            />
            <p className="mt-1.5 text-[11px] text-stone-500">
              Hours (0–720, default 24) a payable stays in PENDING_HOLD after collection or UNSOLD forfeiture before becoming ELIGIBLE for payout batching.
            </p>
          </div>

          <div className="rounded-xl border border-stone-200 bg-white p-3">
            <label className="font-bold text-stone-800">
              Max open holds per user (`max_open_holds_per_user`)
            </label>
            <input
              type="number"
              min={1}
              max={20}
              value={settingsForm.maxOpenHoldsPerUser}
              onChange={(e) =>
                setSettingsForm({
                  ...settingsForm,
                  maxOpenHoldsPerUser: e.target.value,
                })
              }
              className="mt-1 w-full rounded-xl border border-stone-300 p-2"
            />
            <p className="mt-1.5 text-[11px] text-stone-500">
              Maximum simultaneous unpaid FEE_PENDING / PAYMENT_PENDING holds allowed per customer (1–20, default 1) to prevent checkout inventory locking.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label className="font-bold text-stone-700">Cancellation Policy Copy</label>
          <textarea
            rows={2}
            value={settingsForm.cancellationPolicyText}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                cancellationPolicyText: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">No-Show Policy Copy</label>
          <textarea
            rows={2}
            value={settingsForm.noShowPolicyText}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                noShowPolicyText: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div>
          <label className="font-bold text-stone-700">Grievance Officer Name</label>
          <input
            value={settingsForm.grievanceOfficerName}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                grievanceOfficerName: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">Grievance Officer Email</label>
          <input
            type="email"
            value={settingsForm.grievanceOfficerEmail}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                grievanceOfficerEmail: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
        <div>
          <label className="font-bold text-stone-700">Grievance Officer Phone</label>
          <input
            value={settingsForm.grievanceOfficerPhone}
            onChange={(e) =>
              setSettingsForm({
                ...settingsForm,
                grievanceOfficerPhone: e.target.value,
              })
            }
            className="mt-1 w-full rounded-xl border border-stone-300 p-2"
          />
        </div>
      </div>

      <button
        type="submit"
        className="rounded-xl bg-stone-900 px-5 py-2.5 font-bold text-white hover:bg-stone-800"
      >
        Save Platform Policy Settings
      </button>
    </form>
  );
}
