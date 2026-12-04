import { Bell, Compass, Leaf, Receipt, User } from 'lucide-react';
import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { AuthCartProvider, useAuthCart } from './context/AuthCartContext';
import { AuthPage } from './pages/AuthPage';
import { DiscoverPage } from './pages/DiscoverPage';
import { InboxSupportPage } from './pages/InboxSupportPage';
import { OrdersPage } from './pages/OrdersPage';

function Shell() {
  const { session, bootstrapping } = useAuthCart();
  const navClass = ({ isActive }: { isActive: boolean }) =>
    `flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
      isActive ? 'text-emerald-800' : 'text-stone-500'
    }`;

  return (
    <div className="mx-auto min-h-screen max-w-md bg-stone-50 shadow-xl">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-stone-200 bg-white/95 px-4 py-3 backdrop-blur">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-800 text-amber-300">
            <Leaf className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-stone-900">
              Dezzlr
            </div>
            <div className="text-[10px] font-medium text-emerald-700">
              Pickup-only reservations · Lakhimpur
            </div>
          </div>
        </div>
        {bootstrapping ? (
          <span className="text-[11px] font-medium text-stone-400">...</span>
        ) : session ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-800">
            {session.user.fullName.split(' ')[0]}
          </span>
        ) : (
          <NavLink
            to="/account"
            className="rounded-full bg-emerald-800 px-3 py-1 text-xs font-bold text-white"
          >
            Sign In
          </NavLink>
        )}
      </header>

      <main className="p-4">
        {bootstrapping ? (
          <div className="rounded-2xl border border-stone-200 bg-white p-6 text-center text-xs text-stone-500">
            Restoring session...
          </div>
        ) : (
          <Routes>
            <Route path="/" element={<DiscoverPage />} />
            <Route path="/orders" element={<OrdersPage />} />
            <Route path="/inbox" element={<InboxSupportPage />} />
            <Route path="/account" element={<AuthPage />} />
          </Routes>
        )}
      </main>

      <nav className="fixed right-0 bottom-0 left-0 z-30 mx-auto flex max-w-md border-t border-stone-200 bg-white">
        <NavLink to="/" end className={navClass}>
          <Compass className="h-5 w-5" />
          <span>Discover</span>
        </NavLink>
        <NavLink to="/orders" className={navClass}>
          <Receipt className="h-5 w-5" />
          <span>Orders & QR</span>
        </NavLink>
        <NavLink to="/inbox" className={navClass}>
          <Bell className="h-5 w-5" />
          <span>Inbox</span>
        </NavLink>
        <NavLink to="/account" className={navClass}>
          <User className="h-5 w-5" />
          <span>Account</span>
        </NavLink>
      </nav>
    </div>
  );
}

export function App() {
  return (
    <AuthCartProvider>
      <BrowserRouter>
        <Shell />
      </BrowserRouter>
    </AuthCartProvider>
  );
}
