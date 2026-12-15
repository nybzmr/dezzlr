import { useState } from 'react';
import {
  CheckCircle2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { formatStaffRoleLabel } from '@dezzlr/shared';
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

  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffLocId, setStaffLocId] = useState('');
  const [staffRole, setStaffRole] = useState<'COUNTER_STAFF' | 'MANAGER'>('COUNTER_STAFF');
  const [adding, setAdding] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdding(true);
    setErr('');
    setMsg('');
    try {
      await apiFetch('/merchant/staff', {
        method: 'POST',
        body: JSON.stringify({
          fullName: staffName.trim(),
          email: staffEmail.trim(),
          password: staffPassword,
          locationId: staffLocId || null,
          staffRole,
        }),
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStaffRole('COUNTER_STAFF');
      setMsg('Team member added cleanly.');
      await onReload();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Unable to add staff member.');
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
  ) => {
    setUpdatingId(staffId);
    setErr('');
    setMsg('');
    try {
      await apiFetch(`/merchant/staff/${staffId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setMsg('Staff access updated.');
      await onReload();
    } catch (error) {
      setErr(error instanceof ApiError ? error.message : 'Unable to update staff access.');
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-[#18221D]">
          Staff Management
        </h1>
        <p className="text-xs text-stone-600">
          Assign counter staff or managers to specific store locations and manage active portal access.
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Team Members Table / Cards */}
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-8">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[#0B5D3B]" />
              <h2 className="text-base font-extrabold text-[#18221D]">
                Store Team ({profile.staff.length})
              </h2>
            </div>
          </div>

          {profile.staff.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#D8D0C2] bg-[#FAF7F2] p-8 text-center text-xs text-stone-500">
              No team members added yet. Add counter staff on the right to share QR pickup scanning.
            </div>
          ) : (
            <div className="mt-4 divide-y divide-stone-100">
              {profile.staff.map((member) => {
                const isSelf = member.userId === currentUserId;
                const busy = updatingId === member.id;
                return (
                  <div
                    key={member.id}
                    className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                  >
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
                      <div className="mt-0.5 text-xs text-stone-500">{member.email}</div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        aria-label={`Role for ${member.fullName}`}
                        disabled={busy || isSelf}
                        value={member.staffRole}
                        onChange={(e) =>
                          void updateMember(member.id, {
                            staffRole: e.target.value as 'MANAGER' | 'COUNTER_STAFF',
                          })
                        }
                        className="rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-semibold disabled:opacity-60"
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
                          void updateMember(member.id, {
                            locationId: e.target.value || null,
                          })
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

                      {!isSelf && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void updateMember(member.id, { isActive: !member.isActive })
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold ${
                            member.isActive
                              ? 'border-red-200 bg-white text-red-700 hover:bg-red-50'
                              : 'border-[#0B5D3B] bg-white text-[#0B5D3B] hover:bg-emerald-50'
                          }`}
                        >
                          {member.isActive ? 'Deactivate' : 'Reactivate'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Add Staff Card */}
        <div className="rounded-2xl border border-[#E4DDD0] bg-white p-5 lg:col-span-4">
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-[#0B5D3B]" />
            <h2 className="text-base font-extrabold text-[#18221D]">
              Add Team Member
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-stone-500">
            Create login access scoped to one counter or all locations.
          </p>

          <form onSubmit={handleAddStaff} className="mt-4 space-y-3 text-xs">
            <label className="block font-bold text-[#18221D]">
              Full Name
              <input
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="e.g. Karthik Verma"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
              />
            </label>
            <label className="block font-bold text-[#18221D]">
              Email Address
              <input
                type="email"
                required
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="staff@bakery.in"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
              />
            </label>
            <label className="block font-bold text-[#18221D]">
              Temporary Password
              <input
                type="password"
                required
                minLength={8}
                value={staffPassword}
                onChange={(e) => setStaffPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2"
              />
            </label>
            <label className="block font-bold text-[#18221D]">
              Role
              <select
                value={staffRole}
                onChange={(e) =>
                  setStaffRole(e.target.value as 'COUNTER_STAFF' | 'MANAGER')
                }
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold"
              >
                <option value="COUNTER_STAFF">Counter Staff (QR Scan & Listings)</option>
                <option value="MANAGER">Manager (No-Shows & Payout Overview)</option>
              </select>
            </label>
            <label className="block font-bold text-[#18221D]">
              Assigned Store Location
              <select
                value={staffLocId}
                onChange={(e) => setStaffLocId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#D8D0C2] bg-[#FAF7F2] px-3 py-2 font-semibold"
              >
                <option value="">All Store Locations</option>
                {profile.locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="submit"
              disabled={adding}
              className="w-full rounded-xl bg-[#0B5D3B] py-2.5 font-bold text-white hover:bg-[#08452B] disabled:opacity-50"
            >
              {adding ? 'Adding...' : 'Add Team Member'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
