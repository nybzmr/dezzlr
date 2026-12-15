import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { formatStaffRoleLabel } from '@dezzlr/shared';
import { AsyncButton, ButtonSpinner, ConfirmDialog, useToast } from '@dezzlr/shared-ui';
import { ApiError, apiFetch, getMerchantSession } from '../lib/api';

interface StaffProfilePayload {
  locations: Array<{ id: string; name: string }>;
  staff: Array<{
    id: string;
    userId: string;
    fullName: string;
    email: string;
    phone?: string | null;
    staffRole: string;
    locationId?: string | null;
    locationName: string | null;
    isActive: boolean;
  }>;
}

export function StaffManagementPage({
  profile,
  onReload,
}: {
  profile: StaffProfilePayload;
  onReload: () => Promise<void>;
}) {
  const session = getMerchantSession();
  const currentUserId = session?.user.id;
  const toast = useToast();

  const [addModalOpen, setAddModalOpen] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffLocId, setStaffLocId] = useState('');
  const [staffRole, setStaffRole] = useState<'COUNTER_STAFF' | 'MANAGER'>('COUNTER_STAFF');
  const [adding, setAdding] = useState(false);
  const [addErr, setAddErr] = useState('');

  const [updatingIds, setUpdatingIds] = useState<Set<string>>(() => new Set());
  const [confirmToggle, setConfirmToggle] = useState<{
    id: string;
    fullName: string;
    nextActive: boolean;
  } | null>(null);
  const [confirmErr, setConfirmErr] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!addModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !adding) {
        setAddModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addModalOpen, adding]);

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adding) return;

    const cleanName = staffName.trim();
    const cleanEmail = staffEmail.trim();
    if (!cleanName || !cleanEmail || staffPassword.length < 8) {
      setAddErr('Please enter a full name, valid email address, and password of at least 8 characters.');
      return;
    }

    setAdding(true);
    setAddErr('');
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: cleanName,
          email: cleanEmail,
          password: staffPassword,
          locationId: staffLocId || null,
          staffRole,
        }),
      });
      await onReload();
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffLocId('');
      setStaffRole('COUNTER_STAFF');
      setAddModalOpen(false);
      setMsg(`Added ${cleanName} to your store team.`);
      toast.success(`${cleanName} added to your store team.`);
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Unable to add staff member.';
      setAddErr(text);
      toast.error(text);
    } finally {
      setAdding(false);
    }
  };

  const updateMember = async (
    staffId: string,
    patch: {
      staffRole?: 'MANAGER' | 'COUNTER_STAFF';
      locationId?: string | null;
      isActive?: boolean;
    },
    successText: string,
  ): Promise<boolean> => {
    if (updatingIds.has(staffId)) return false;
    setUpdatingIds((prev) => new Set(prev).add(staffId));
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/merchant/staff/${staffId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await onReload();
      setMsg(successText);
      toast.success(successText);
      return true;
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Unable to update staff access.';
      setErr(text);
      toast.error(text);
      return false;
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(staffId);
        return next;
      });
    }
  };

  const handleConfirmStatusToggle = async () => {
    if (!confirmToggle) return;
    setConfirmErr('');
    const label = confirmToggle.nextActive
      ? `${confirmToggle.fullName} reactivated.`
      : `${confirmToggle.fullName} deactivated.`;
    try {
      setUpdatingIds((prev) => new Set(prev).add(confirmToggle.id));
      await apiFetch(`/merchant/staff/${confirmToggle.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: confirmToggle.nextActive }),
      });
      await onReload();
      setConfirmToggle(null);
      setMsg(label);
      toast.success(label);
    } catch (error) {
      const text = error instanceof ApiError ? error.message : 'Unable to update staff access.';
      setConfirmErr(text);
      toast.error(text);
    } finally {
      setUpdatingIds((prev) => {
        const next = new Set(prev);
        next.delete(confirmToggle.id);
        return next;
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
            Staff Management
          </h1>
          <p className="text-xs text-stone-600">
            Assign counter staff or managers to store locations and manage active portal access.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setAddErr('');
            setAddModalOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-xl bg-[#0B5D3B] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#08452B]"
        >
          <UserPlus className="h-4 w-4" /> Add Staff
        </button>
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

      <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-[#0B5D3B]" />
            <h2 className="text-base font-extrabold text-[#18221D]">
              Store Team ({profile.staff.length})
            </h2>
          </div>
          <span className="text-[11px] font-medium text-stone-500">
            {profile.staff.filter((s) => s.isActive).length} active
          </span>
        </div>

        {profile.staff.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center">
            <p className="text-xs font-semibold text-stone-600">
              No team members added yet. Add counter staff or a store manager to share QR pickup scanning.
            </p>
            <button
              type="button"
              onClick={() => {
                setAddErr('');
                setAddModalOpen(true);
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#08452B]"
            >
              <UserPlus className="h-3.5 w-3.5" /> Add First Staff Member
            </button>
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="mt-4 hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E4DDD0] text-[11px] font-bold uppercase tracking-wide text-stone-500">
                    <th className="py-2.5 pr-4">Team Member</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Location Scope</th>
                    <th className="py-2.5 text-right">Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {profile.staff.map((member) => {
                    const isSelf = member.userId === currentUserId;
                    const busy = updatingIds.has(member.id);
                    return (
                      <tr key={member.id} className="align-middle">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[#18221D]">
                              {member.fullName}
                            </span>
                            {isSelf && (
                              <span className="rounded-full bg-[#FAF7F2] px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                                You
                              </span>
                            )}
                            {busy && <ButtonSpinner className="h-3.5 w-3.5 text-[#0B5D3B]" />}
                          </div>
                          <div className="mt-0.5 text-xs text-stone-500">{member.email}</div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                              member.isActive
                                ? 'bg-emerald-100 text-[#0B5D3B]'
                                : 'bg-stone-200 text-stone-600'
                            }`}
                          >
                            {member.isActive ? 'Active' : 'Deactivated'}
                          </span>
                        </td>
                        <td className="py-3 pr-4">
                          <select
                            aria-label={`Role for ${member.fullName}`}
                            disabled={busy || isSelf}
                            value={member.staffRole}
                            onChange={(e) =>
                              void updateMember(
                                member.id,
                                { staffRole: e.target.value as 'MANAGER' | 'COUNTER_STAFF' },
                                `Updated role for ${member.fullName}.`,
                              )
                            }
                            className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                          >
                            <option value="COUNTER_STAFF">
                              {formatStaffRoleLabel('COUNTER_STAFF')}
                            </option>
                            <option value="MANAGER">{formatStaffRoleLabel('MANAGER')}</option>
                          </select>
                        </td>
                        <td className="py-3 pr-4">
                          <select
                            aria-label={`Location for ${member.fullName}`}
                            disabled={busy}
                            value={member.locationId ?? ''}
                            onChange={(e) =>
                              void updateMember(
                                member.id,
                                { locationId: e.target.value || null },
                                `Updated store location for ${member.fullName}.`,
                              )
                            }
                            className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
                          >
                            <option value="">All Store Locations</option>
                            {profile.locations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 text-right">
                          {isSelf ? (
                            <span className="text-[11px] font-medium text-stone-400">Owner</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setConfirmErr('');
                                setConfirmToggle({
                                  id: member.id,
                                  fullName: member.fullName,
                                  nextActive: !member.isActive,
                                });
                              }}
                              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                                member.isActive
                                  ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                                  : 'border-[#0B5D3B] bg-white text-[#0B5D3B] hover:bg-emerald-50'
                              }`}
                            >
                              {busy && <ButtonSpinner className="h-3 w-3" />}
                              {member.isActive ? 'Deactivate' : 'Reactivate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="mt-4 divide-y divide-stone-100 md:hidden">
              {profile.staff.map((member) => {
                const isSelf = member.userId === currentUserId;
                const busy = updatingIds.has(member.id);
                return (
                  <div key={member.id} className="space-y-2.5 py-3.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-[#18221D]">
                            {member.fullName}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              member.isActive
                                ? 'bg-emerald-100 text-[#0B5D3B]'
                                : 'bg-stone-200 text-stone-600'
                            }`}
                          >
                            {member.isActive ? 'Active' : 'Deactivated'}
                          </span>
                          {isSelf && (
                            <span className="rounded-full bg-[#FAF7F2] px-2 py-0.5 text-[10px] font-semibold text-stone-600">
                              You
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-stone-500">{member.email}</div>
                      </div>
                      {busy && <ButtonSpinner className="h-4 w-4 text-[#0B5D3B]" />}
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        aria-label={`Role for ${member.fullName}`}
                        disabled={busy || isSelf}
                        value={member.staffRole}
                        onChange={(e) =>
                          void updateMember(
                            member.id,
                            { staffRole: e.target.value as 'MANAGER' | 'COUNTER_STAFF' },
                            `Updated role for ${member.fullName}.`,
                          )
                        }
                        className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold disabled:opacity-60"
                      >
                        <option value="COUNTER_STAFF">
                          {formatStaffRoleLabel('COUNTER_STAFF')}
                        </option>
                        <option value="MANAGER">{formatStaffRoleLabel('MANAGER')}</option>
                      </select>

                      <select
                        aria-label={`Location for ${member.fullName}`}
                        disabled={busy}
                        value={member.locationId ?? ''}
                        onChange={(e) =>
                          void updateMember(
                            member.id,
                            { locationId: e.target.value || null },
                            `Updated store location for ${member.fullName}.`,
                          )
                        }
                        className="w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-xs font-semibold disabled:opacity-60"
                      >
                        <option value="">All Store Locations</option>
                        {profile.locations.map((loc) => (
                          <option key={loc.id} value={loc.id}>
                            {loc.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    {!isSelf && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setConfirmErr('');
                          setConfirmToggle({
                            id: member.id,
                            fullName: member.fullName,
                            nextActive: !member.isActive,
                          });
                        }}
                        className={`w-full rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
                          member.isActive
                            ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                            : 'border-[#0B5D3B] bg-white text-[#0B5D3B] hover:bg-emerald-50'
                        }`}
                      >
                        {member.isActive ? 'Deactivate Access' : 'Reactivate Access'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Add Staff Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-staff-modal-title"
          onClick={() => {
            if (!adding) setAddModalOpen(false);
          }}
        >
          <div
            className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#E4DDD0] bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="add-staff-modal-title" className="text-base font-extrabold text-[#18221D]">
                  Add Team Member
                </h2>
                <p className="mt-0.5 text-xs text-stone-500">
                  Create login access scoped to one counter or all locations.
                </p>
              </div>
              <button
                type="button"
                disabled={adding}
                onClick={() => setAddModalOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {addErr && (
              <div className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
                {addErr}
              </div>
            )}

            <form onSubmit={handleAddStaff} className="mt-4 space-y-3 text-xs">
              <label className="block font-bold text-[#18221D]">
                Full Name
                <input
                  required
                  disabled={adding}
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="e.g. Karthik Verma"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm disabled:opacity-60 sm:text-xs"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Email Address
                <input
                  type="email"
                  required
                  disabled={adding}
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="staff@bakery.in"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm disabled:opacity-60 sm:text-xs"
                />
              </label>
              <label className="block font-bold text-[#18221D]">
                Temporary Password
                <input
                  type="password"
                  required
                  minLength={8}
                  disabled={adding}
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 text-sm disabled:opacity-60 sm:text-xs"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block font-bold text-[#18221D]">
                  Role
                  <select
                    disabled={adding}
                    value={staffRole}
                    onChange={(e) =>
                      setStaffRole(e.target.value as 'COUNTER_STAFF' | 'MANAGER')
                    }
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold disabled:opacity-60"
                  >
                    <option value="COUNTER_STAFF">Counter Staff</option>
                    <option value="MANAGER">Manager</option>
                  </select>
                </label>
                <label className="block font-bold text-[#18221D]">
                  Assigned Location
                  <select
                    disabled={adding}
                    value={staffLocId}
                    onChange={(e) => setStaffLocId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold disabled:opacity-60"
                  >
                    <option value="">All Store Locations</option>
                    {profile.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={adding}
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-xl border border-[#D8D0C2] bg-white px-4 py-2 font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <AsyncButton
                  type="submit"
                  busy={adding}
                  busyLabel="Adding Staff..."
                  className="rounded-xl bg-[#0B5D3B] px-4 py-2 font-bold text-white hover:bg-[#08452B]"
                >
                  Add Team Member
                </AsyncButton>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmToggle)}
        title={
          confirmToggle?.nextActive
            ? `Reactivate ${confirmToggle?.fullName}?`
            : `Deactivate ${confirmToggle?.fullName}?`
        }
        message={
          confirmToggle?.nextActive
            ? 'They will be able to log into the partner portal again using their credentials.'
            : 'They will immediately lose access to the merchant portal until reactivated.'
        }
        confirmLabel={confirmToggle?.nextActive ? 'Reactivate' : 'Deactivate'}
        cancelLabel="Cancel"
        tone={confirmToggle?.nextActive ? 'primary' : 'danger'}
        busy={Boolean(confirmToggle && updatingIds.has(confirmToggle.id))}
        error={confirmErr || undefined}
        onConfirm={() => void handleConfirmStatusToggle()}
        onCancel={() => {
          setConfirmErr('');
          setConfirmToggle(null);
        }}
      />
    </div>
  );
}
