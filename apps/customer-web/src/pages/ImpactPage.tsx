import { useCallback, useEffect, useState } from 'react';
import { Award, CloudRainWind, IndianRupee, Leaf, RefreshCw, ShoppingBag, Sparkles } from 'lucide-react';
import { formatInr, formatIstDate } from '@dezzlr/shared';
import { AsyncButton, CollapsibleSection } from '@dezzlr/shared-ui';
import { Link } from 'react-router-dom';
import { useAuthCart } from '../context/AuthCartContext';
import { ApiError, apiFetch, CustomerImpactSummary } from '../lib/api';
import { t } from '../lib/translations';

export function ImpactPage() {
  const { session, locale } = useAuthCart();
  const [impact, setImpact] = useState<CustomerImpactSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadImpact = useCallback(async () => {
    if (!session) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiFetch<CustomerImpactSummary>('/orders/impact');
      setImpact(data);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : locale === 'hi'
            ? 'आपके प्रभाव का विवरण लोड नहीं हो सका। कृपया पुनः प्रयास करें।'
            : 'Could not load your impact stats. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }, [session, locale]);

  useEffect(() => {
    void loadImpact();
  }, [loadImpact]);

  return (
    <div className="space-y-5">
      {/* Mobile Forest-Green Header */}
      <div className="rounded-b-3xl bg-[#0B5D3B] px-5 pt-5 pb-6 text-white shadow-sm md:rounded-3xl">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-200">
              {locale === 'hi' ? 'आपका योगदान' : 'Your Impact'}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight">
              {t(locale, 'navImpact')}
            </h1>
            <p className="mt-1 text-xs text-emerald-100">
              {locale === 'hi'
                ? 'हर बचाया गया बेकरी या भोजन आइटम पैसे और पर्यावरण दोनों बचाता है।'
                : 'Every bakery pastry, cake, bread, or meal collected cuts waste and saves money.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {session && (
              <AsyncButton
                type="button"
                busy={loading}
                busyLabel={locale === 'hi' ? 'ताज़ा...' : 'Refreshing'}
                onClick={() => void loadImpact()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3 py-2 text-xs font-bold text-white hover:bg-white/20"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{locale === 'hi' ? 'ताज़ा करें' : 'Refresh'}</span>
              </AsyncButton>
            )}
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-[#F3C64F]">
              <Leaf className="h-6 w-6" />
            </div>
          </div>
        </div>
      </div>

      <div className="space-y-5 px-4 md:px-0">
        {!session ? (
          <div className="rounded-3xl border border-[#E6DFD1] bg-white p-8 text-center shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E3F2EA] text-[#0B5D3B]">
              <Sparkles className="h-6 w-6" />
            </div>
            <h2 className="mt-3 text-base font-extrabold text-[#18221D]">
              {locale === 'hi'
                ? 'अपनी बचत और पर्यावरणीय प्रभाव देखें'
                : 'Track your money & food saved'}
            </h2>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#5E6B63]">
              {locale === 'hi'
                ? 'पूर्ण हुए ऑर्डर से आपकी बचत और बचाए गए CO₂e की गणना देखने के लिए साइन इन करें।'
                : 'Sign in to see how much money you have saved and how many kilograms of bakery & food items you have kept from going to waste.'}
            </p>
            <Link
              to="/account"
              className="mt-4 inline-block rounded-xl bg-[#0B5D3B] px-5 py-2.5 text-xs font-extrabold text-white shadow-xs hover:bg-[#094C30]"
            >
              {t(locale, 'signInRegister')}
            </Link>
          </div>
        ) : loading && !impact ? (
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-28 animate-pulse rounded-2xl border border-[#E6DFD1] bg-white"
              />
            ))}
          </div>
        ) : error && !impact ? (
          <div
            role="alert"
            className="rounded-3xl border border-[#C85A32]/30 bg-[#FFF5F0] p-6 text-center shadow-xs"
          >
            <p className="text-xs font-bold text-[#9C3B19]">{error}</p>
            <AsyncButton
              type="button"
              busy={loading}
              busyLabel={locale === 'hi' ? 'पुनः प्रयास...' : 'Retrying...'}
              onClick={() => void loadImpact()}
              className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-[#0B5D3B] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#094C30]"
            >
              {locale === 'hi' ? 'पुनः प्रयास करें' : 'Retry'}
            </AsyncButton>
          </div>
        ) : (
          <>
            {error && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C85A32]/30 bg-[#FFF5F0] px-4 py-3 text-xs font-semibold text-[#9C3B19]"
              >
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void loadImpact()}
                  className="font-extrabold text-[#0B5D3B] underline"
                >
                  {locale === 'hi' ? 'पुनः प्रयास करें' : 'Retry'}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-[#5E6B63]">
                  <span>{locale === 'hi' ? 'कुल बचत' : 'Money saved'}</span>
                  <IndianRupee className="h-4 w-4 text-[#0B5D3B]" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                  {formatInr(impact?.totalMoneySavedPaise ?? 0)}
                </div>
                <div className="mt-1 text-[11px] text-[#5E6B63]">
                  {locale === 'hi' ? 'मूल मूल्य से छूट' : 'Saved vs menu price'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-[#5E6B63]">
                  <span>{locale === 'hi' ? 'बचाए गए आइटम' : 'Items rescued'}</span>
                  <ShoppingBag className="h-4 w-4 text-[#C85A32]" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-[#18221D] tabular-nums">
                  {impact?.totalItemsRescued ?? 0}
                </div>
                <div className="mt-1 text-[11px] text-[#5E6B63]">
                  {impact?.collectedOrdersCount ?? 0}{' '}
                  {locale === 'hi' ? 'पूर्ण ऑर्डर' : 'collected orders'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#E6DFD1] bg-white p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-[#5E6B63]">
                  <span>{locale === 'hi' ? 'भोजन बचाया' : 'Food saved'}</span>
                  <Award className="h-4 w-4 text-[#D97706]" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-[#18221D] tabular-nums">
                  {impact?.estimatedFoodSavedKg ?? 0} kg
                </div>
                <div className="mt-1 text-[11px] text-[#5E6B63]">
                  {locale === 'hi' ? 'ताज़ा बेकरी व भोजन' : 'Fresh bakes & meals'}
                </div>
              </div>

              <div className="rounded-2xl border border-[#0B5D3B]/15 bg-[#E3F2EA] p-4 shadow-xs">
                <div className="flex items-center justify-between text-xs font-bold text-[#0B5D3B]">
                  <span>{locale === 'hi' ? 'CO₂e उत्सर्जन रोका' : 'CO₂e avoided'}</span>
                  <CloudRainWind className="h-4 w-4 text-[#0B5D3B]" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-[#0B5D3B] tabular-nums">
                  {impact?.estimatedCo2AvoidedKg ?? 0} kg
                </div>
                <div className="mt-1 text-[11px] text-[#245940]">
                  {locale === 'hi' ? 'अनुमानित कार्बन बचत' : 'Estimated climate impact'}
                </div>
              </div>
            </div>

            {impact?.communityStats && (
              <div className="rounded-3xl bg-[#0E4A31] p-5 text-white shadow-xs">
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-200">
                  {locale === 'hi' ? 'स्थानीय समुदाय प्रभाव' : 'Local Community Impact'}
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-4">
                  <div>
                    <span className="text-2xl font-extrabold text-[#F3C64F] tabular-nums">
                      {impact.communityStats.totalItemsRescued}
                    </span>{' '}
                    <span className="text-xs text-emerald-100">
                      {locale === 'hi'
                        ? 'आइटम पूरे शहर में बचाए गए'
                        : 'items rescued across local bakeries & kitchens'}
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-emerald-100">
                    {impact.communityStats.estimatedFoodSavedKg} kg food ·{' '}
                    {impact.communityStats.estimatedCo2AvoidedKg} kg CO₂e avoided
                  </div>
                </div>
              </div>
            )}

            <CollapsibleSection
              title={locale === 'hi' ? 'हाल के पूर्ण ऑर्डर' : 'Recent Rescued Orders'}
              badge={impact?.recentRescues.length ?? 0}
              defaultOpen={(impact?.recentRescues.length ?? 0) <= 4}
              action={
                <Link
                  to="/"
                  className="text-xs font-bold text-[#0B5D3B] hover:underline"
                >
                  {t(locale, 'seeTonightsItems')} →
                </Link>
              }
            >
              {!impact || impact.recentRescues.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#D8D0C1] bg-[#FAF7F0] p-6 text-center text-xs text-[#5E6B63]">
                  {locale === 'hi'
                    ? 'आपका पहला पिकअप पूरा होने पर यहां बचत का विवरण दिखेगा।'
                    : 'Complete your first pickup from Tonight to see your savings and rescued items here.'}
                </div>
              ) : (
                <div className="divide-y divide-[#EFEAE0]">
                  {impact.recentRescues.map((r) => (
                    <div
                      key={r.orderId}
                      className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs"
                    >
                      <div>
                        <div className="font-extrabold text-[#18221D]">
                          {r.businessName} · {r.locationName}
                        </div>
                        <div className="text-[#5E6B63]">
                          {r.orderNumber} · {r.itemsCount} item(s) ·{' '}
                          {formatIstDate(r.collectedAt, { includeYear: true })}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-extrabold text-[#0B5D3B]">
                          Saved {formatInr(r.savedPaise)}
                        </div>
                        <div className="text-[11px] text-[#5E6B63]">
                          {r.foodSavedKg} kg saved
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CollapsibleSection>
          </>
        )}
      </div>
    </div>
  );
}
