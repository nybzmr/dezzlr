import { lazy, Suspense, useEffect } from 'react';
import {
  Clock,
  Leaf,
  LifeBuoy,
  MapPin,
  ShoppingBag,
  User,
} from 'lucide-react';
import {
  calculateOrderTotals,
  DEFAULT_RESERVATION_FEE_CONFIG,
  formatInr,
  includedFees,
} from '@dezzlr/shared';
import { ToastProvider } from '@dezzlr/shared-ui';
import {
  BrowserRouter,
  Link,
  Navigate,
  NavLink,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { AuthCartProvider, useAuthCart } from './context/AuthCartContext';
import { t } from './lib/translations';
import { DiscoverPage } from './pages/DiscoverPage';

const AccountDeletePage = lazy(() =>
  import('./pages/AccountDeletePage').then(m => ({ default: m.AccountDeletePage })),
);
const AccountLocationPage = lazy(() =>
  import('./pages/AccountLocationPage').then(m => ({ default: m.AccountLocationPage })),
);
const AccountProfilePage = lazy(() =>
  import('./pages/AccountProfilePage').then(m => ({ default: m.AccountProfilePage })),
);
const AccountSecurityPage = lazy(() =>
  import('./pages/AccountSecurityPage').then(m => ({ default: m.AccountSecurityPage })),
);
const AuthPage = lazy(() =>
  import('./pages/AuthPage').then(m => ({ default: m.AuthPage })),
);
const CheckoutPage = lazy(() =>
  import('./pages/CheckoutPage').then(m => ({ default: m.CheckoutPage })),
);
const ImpactPage = lazy(() =>
  import('./pages/ImpactPage').then(m => ({ default: m.ImpactPage })),
);
const InboxSupportPage = lazy(() =>
  import('./pages/InboxSupportPage').then(m => ({ default: m.InboxSupportPage })),
);
const OrdersPage = lazy(() =>
  import('./pages/OrdersPage').then(m => ({ default: m.OrdersPage })),
);
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then(m => ({ default: m.ProductDetailPage })),
);
const StoreDetailPage = lazy(() =>
  import('./pages/StoreDetailPage').then(m => ({ default: m.StoreDetailPage })),
);
const PrivacyPolicyPage = lazy(() =>
  import('./pages/LegalPages').then(m => ({ default: m.PrivacyPolicyPage })),
);
const RefundPolicyPage = lazy(() =>
  import('./pages/LegalPages').then(m => ({ default: m.RefundPolicyPage })),
);
const TermsConditionsPage = lazy(() =>
  import('./pages/LegalPages').then(m => ({ default: m.TermsConditionsPage })),
);

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);
  return null;
}

function FloatingBasketBar() {
  const location = useLocation();
  const { cart, publicConfig, locale } = useAuthCart();

  if (
    !cart ||
    cart.items.length === 0 ||
    location.pathname.startsWith('/checkout') ||
    location.pathname.startsWith('/orders')
  ) {
    return null;
  }

  const totalQty = cart.items.reduce((s, i) => s + i.quantity, 0);
  const foodSubtotal = cart.items.reduce(
    (s, i) => s + i.unitDiscountedPaise * i.quantity,
    0,
  );
  const totals = calculateOrderTotals(
    foodSubtotal,
    cart.feeRule ?? publicConfig?.feeRule ?? DEFAULT_RESERVATION_FEE_CONFIG,
  );

  return (
    <div className="fixed right-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 z-30 mx-auto max-w-md md:right-6 md:bottom-5 md:left-auto md:w-96">
      <Link
        to="/checkout"
        className="flex items-center justify-between gap-3 rounded-2xl border border-[#F3C64F]/40 bg-[#0B5D3B] px-4 py-3 text-white shadow-lg transition hover:bg-[#08452B]"
      >
        <div className="min-w-0">
          <div className="text-xs font-extrabold">
            {totalQty} {locale === 'hi' ? 'आइटम' : totalQty === 1 ? 'item' : 'items'} · {formatInr(totals.totalPayablePaise)}
          </div>
          <div className="text-xs">
            {includedFees(locale, totals.platformFeePaise, totals.platformFeeTaxPaise)}
          </div>
          <div className="truncate text-[11px] text-emerald-100">
            {cart.businessName} · {cart.locationName}
          </div>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#F3C64F] px-3.5 py-2 text-xs font-extrabold text-[#18221D]">
          <ShoppingBag className="h-3.5 w-3.5" /> {locale === 'hi' ? 'चेकआउट' : 'Checkout'}
        </span>
      </Link>
    </div>
  );
}

function Shell() {
  const location = useLocation();
  const {
    session,
    bootstrapping,
    locale,
    setLocale,
    coords,
    cart,
    unreadNotificationsCount,
  } = useAuthCart();

  const basketVisible = Boolean(
    cart &&
      cart.items.length > 0 &&
      !location.pathname.startsWith('/checkout') &&
      !location.pathname.startsWith('/orders'),
  );

  const mobileNavClass = ({ isActive }: { isActive: boolean }) =>
    `relative flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-bold transition ${
      isActive ? 'text-[#0B5D3B]' : 'text-[#647069] hover:text-[#18221D]'
    }`;

  const desktopNavClass = ({ isActive }: { isActive: boolean }) =>
    `relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
      isActive
        ? 'bg-white text-[#0B5D3B] shadow-xs'
        : 'text-emerald-50/90 hover:bg-white/10 hover:text-white'
    }`;

  const initials = session?.user.fullName
    ? session.user.fullName.trim().slice(0, 1).toUpperCase()
    : 'D';

  return (
    <div className="min-h-screen bg-[#F6F1E7] text-[#18221D]">
      {/* Mobile Top Bar: Logo, Location, Language */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[#094C30] bg-[#0B5D3B] px-4 py-2.5 text-white shadow-sm md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <NavLink to="/" className="flex shrink-0 items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B]">
              <Leaf className="h-4 w-4" />
            </div>
            <span className="text-sm font-extrabold tracking-tight">Dezzlr</span>
          </NavLink>
          <Link
            to="/account/location"
            className="flex min-w-0 items-center gap-1 rounded-full bg-[#094C30] px-2.5 py-1 text-[11px] font-semibold text-emerald-100"
          >
            <MapPin className="h-3 w-3 shrink-0 text-[#F3C64F]" />
            <span className="[overflow-wrap:anywhere]">
              {locale === 'hi' ? coords.labelHi : coords.labelEn}
            </span>
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
          className="shrink-0 rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-bold text-[#F3C64F]"
        >
          {t(locale, 'langToggleLabel')}
        </button>
      </header>

      {/* Desktop / Tablet Top Navigation Bar */}
      <header className="sticky top-0 z-30 hidden border-b border-[#094C30] bg-[#0B5D3B] text-white shadow-sm md:block">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-6 py-3 lg:px-8">
          <div className="flex items-center gap-3">
            <NavLink to="/" className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F3C64F] text-[#0B5D3B] shadow-xs">
                <Leaf className="h-5 w-5" />
              </div>
              <div className="text-base font-extrabold tracking-tight leading-none">
                Dezzlr
              </div>
            </NavLink>
            <Link
              to="/account/location"
              className="flex items-center gap-1 rounded-full bg-[#094C30] px-3 py-1.5 text-[11px] font-semibold text-emerald-100 hover:bg-black/25"
            >
              <MapPin className="h-3 w-3 text-[#F3C64F]" />
              <span className="max-w-[180px] [overflow-wrap:anywhere]">
                {locale === 'hi' ? coords.labelHi : coords.labelEn}, {coords.city}
              </span>
            </Link>
          </div>

          <nav className="flex items-center gap-1.5 rounded-full bg-[#094C30]/80 p-1">
            <NavLink to="/" end className={desktopNavClass}>
              <Clock className="h-3.5 w-3.5" />
              <span>{t(locale, 'navTonight')}</span>
            </NavLink>
            <NavLink to="/orders" className={desktopNavClass}>
              <ShoppingBag className="h-3.5 w-3.5" />
              <span>{t(locale, 'navOrders')}</span>
            </NavLink>
            <NavLink to="/impact" className={desktopNavClass}>
              <Leaf className="h-3.5 w-3.5" />
              <span>{t(locale, 'navImpact')}</span>
            </NavLink>
            <NavLink to="/help" className={desktopNavClass}>
              <LifeBuoy className="h-3.5 w-3.5" />
              <span>{t(locale, 'navHelp')}</span>
              {unreadNotificationsCount > 0 && (
                <span className="ml-0.5 inline-flex min-w-4 items-center justify-center rounded-full bg-[#C85A32] px-1 text-[10px] font-extrabold text-white">
                  {unreadNotificationsCount}
                </span>
              )}
            </NavLink>
            <NavLink to="/account" className={desktopNavClass}>
              <User className="h-3.5 w-3.5" />
              <span>{t(locale, 'navYou')}</span>
            </NavLink>
          </nav>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setLocale(locale === 'en' ? 'hi' : 'en')}
              className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-bold text-[#F3C64F] transition hover:bg-white/20"
            >
              {t(locale, 'langToggleLabel')}
            </button>
            {bootstrapping ? (
              <span className="text-xs text-emerald-100">...</span>
            ) : session ? (
              <NavLink
                to="/account"
                className="flex items-center gap-2 rounded-full bg-[#094C30] py-1 pr-3 pl-1 text-xs font-bold text-white transition hover:bg-[#073E27]"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F3C64F] text-xs font-extrabold text-[#18221D]">
                  {initials}
                </span>
                <span>{session.user.fullName.split(' ')[0]}</span>
              </NavLink>
            ) : (
              <NavLink
                to="/account"
                className="rounded-full bg-[#F3C64F] px-4 py-1.5 text-xs font-extrabold text-[#18221D] shadow-xs transition hover:brightness-105"
              >
                {t(locale, 'signInRegister')}
              </NavLink>
            )}
          </div>
        </div>
      </header>

      <main
        className={`mx-auto w-full max-w-7xl md:px-6 md:py-6 lg:px-8 ${
          basketVisible ? 'pb-40 md:pb-24' : 'pb-24 md:pb-14'
        }`}
      >
        {bootstrapping ? (
          <div className="m-4 rounded-2xl border border-[#E6DFD1] bg-white p-8 text-center text-xs font-semibold text-[#5E6B63]">
            Restoring your Dezzlr session...
          </div>
        ) : (
          <Suspense fallback={<div role="status" className="p-6">{locale === 'hi' ? 'लोड हो रहा है…' : 'Loading…'}</div>}>
            <Routes>
              <Route path="/" element={<DiscoverPage />} />
              <Route path="/stores/:locationId" element={<StoreDetailPage />} />
              <Route path="/listings/:id" element={<ProductDetailPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/impact" element={<ImpactPage />} />
              <Route path="/help" element={<InboxSupportPage />} />
              <Route path="/inbox" element={<InboxSupportPage />} />
              <Route path="/account" element={<AuthPage />} />
              <Route path="/account/profile" element={<AccountProfilePage />} />
              <Route path="/account/security" element={<AccountSecurityPage />} />
              <Route path="/account/location" element={<AccountLocationPage />} />
              <Route path="/account/delete" element={<AccountDeletePage />} />
              <Route path="/legal/privacy" element={<PrivacyPolicyPage />} />
              <Route path="/legal/terms" element={<TermsConditionsPage />} />
              <Route path="/legal/refunds" element={<RefundPolicyPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        )}
      </main>

      <FloatingBasketBar />

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 flex border-t border-[#E6DFD1] bg-white/95 px-1 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_20px_rgba(24,34,29,0.06)] backdrop-blur md:hidden">
        <NavLink to="/" end className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <span
                className={`flex h-8 w-12 items-center justify-center rounded-full transition ${
                  isActive ? 'bg-[#E3F2EA]' : ''
                }`}
              >
                <Clock className="h-5 w-5" />
              </span>
              <span>{t(locale, 'navTonight')}</span>
            </>
          )}
        </NavLink>
        <NavLink to="/orders" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <span
                className={`flex h-8 w-12 items-center justify-center rounded-full transition ${
                  isActive ? 'bg-[#E3F2EA]' : ''
                }`}
              >
                <ShoppingBag className="h-5 w-5" />
              </span>
              <span>{t(locale, 'navOrders')}</span>
            </>
          )}
        </NavLink>
        <NavLink to="/impact" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <span
                className={`flex h-8 w-12 items-center justify-center rounded-full transition ${
                  isActive ? 'bg-[#E3F2EA]' : ''
                }`}
              >
                <Leaf className="h-5 w-5" />
              </span>
              <span>{t(locale, 'navImpact')}</span>
            </>
          )}
        </NavLink>
        <NavLink to="/help" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <span
                className={`relative flex h-8 w-12 items-center justify-center rounded-full transition ${
                  isActive ? 'bg-[#E3F2EA]' : ''
                }`}
              >
                <LifeBuoy className="h-5 w-5" />
                {unreadNotificationsCount > 0 && (
                  <span className="absolute top-1 right-2 h-2 w-2 rounded-full bg-[#C85A32]" />
                )}
              </span>
              <span>{t(locale, 'navHelp')}</span>
            </>
          )}
        </NavLink>
        <NavLink to="/account" className={mobileNavClass}>
          {({ isActive }) => (
            <>
              <span
                className={`flex h-8 w-12 items-center justify-center rounded-full transition ${
                  isActive ? 'bg-[#E3F2EA]' : ''
                }`}
              >
                <User className="h-5 w-5" />
              </span>
              <span>{t(locale, 'navYou')}</span>
            </>
          )}
        </NavLink>
      </nav>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AuthCartProvider>
        <BrowserRouter>
          <ScrollToTop />
          <Shell />
        </BrowserRouter>
      </AuthCartProvider>
    </ToastProvider>
  );
}
