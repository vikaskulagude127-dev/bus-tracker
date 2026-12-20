import { useState } from 'react';
import {
  Bell,
  Bus,
  LogOut,
  Menu,
  MoreHorizontal,
  Moon,
  Sun,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.jsx';
import { useTheme } from '../../context/ThemeContext.jsx';

export default function DashboardLayout({
  navItems = [],
  activeTab,
  onTabChange,
  unreadNotifications = 0,
  onBellClick,
  children,
}) {
  const { user, logout, isOnline, toastAlert, setToastAlert } = useAuth();
  const { darkMode, toggleDarkMode } = useTheme();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const roleColors = {
    student: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300',
    driver: 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300',
    admin: 'bg-brand-50 text-brand-700 dark:bg-brand-950/60 dark:text-brand-300',
  };

  // Phones: up to 5 tabs in a bottom bar; with more, the last slot opens the full drawer.
  const MAX_BOTTOM_TABS = 5;
  const bottomItems = navItems.length > MAX_BOTTOM_TABS ? navItems.slice(0, MAX_BOTTOM_TABS - 1) : navItems;
  const hasMore = navItems.length > MAX_BOTTOM_TABS;
  const activeInOverflow = hasMore && !bottomItems.some((n) => n.id === activeTab);
  const shortLabel = (item) => item.shortLabel || item.label.split(/[ &]/)[0];

  const SidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div>
        <div className="flex items-center gap-3 px-2 py-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-brand-600 to-emerald-500 text-white shadow-md">
            <Bus className="h-5 w-5" />
          </div>
          <div>
            <div className="text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
              CampusRide
            </div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Smart Bus Tracker
            </div>
          </div>
        </div>

        <nav className="mt-6 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onTabChange(item.id);
                  setSidebarOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  <span>{item.label}</span>
                </span>
                {item.badge ? (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
          <div className="text-xs font-semibold text-slate-900 dark:text-white">{user?.name}</div>
          <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">{user?.email}</div>
          <span
            className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${
              roleColors[user?.role] || roleColors.student
            }`}
          >
            {user?.role} Panel
          </span>
        </div>

        <button
          type="button"
          onClick={logout}
          className="flex w-full items-center gap-2.5 rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-red-950/40"
        >
          <LogOut className="h-4 w-4" />
          Sign Out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F4F7FB] text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:block">
        {SidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setSidebarOpen(false)} />
          <div className="safe-top safe-bottom relative z-10 w-72 max-w-[85vw] overflow-y-auto bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="absolute right-3 top-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            {SidebarContent}
          </div>
        </div>
      ) : null}

      {/* Main Column */}
      <div className="lg:pl-64">
        <header className="safe-top sticky top-0 z-20 flex min-h-16 items-center justify-between border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-xl border border-slate-200 p-2 text-slate-600 lg:hidden dark:border-slate-700 dark:text-slate-300"
              aria-label="Open Navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold text-slate-900 dark:text-white sm:text-lg">
                {navItems.find((n) => n.id === activeTab)?.label || 'Dashboard'}
              </h1>
              <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                CampusRide Intelligent College Transit System
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isOnline ? 'Connected' : 'Offline Mode'}</span>
            </span>

            <button
              type="button"
              onClick={toggleDarkMode}
              title="Toggle Light / Dark Mode"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <button
              type="button"
              onClick={onBellClick}
              title="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Bell className="h-4 w-4" />
              {unreadNotifications > 0 ? (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {unreadNotifications > 9 ? '9+' : unreadNotifications}
                </span>
              ) : null}
            </button>
          </div>
        </header>

        {!isOnline ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs font-medium text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-200 sm:px-6">
            Internet connection lost. Displaying last known bus locations. Driver GPS points are queued locally and will sync automatically when online.
          </div>
        ) : null}

        {toastAlert ? (
          <div className="mx-4 mt-4 flex items-center justify-between rounded-2xl border border-brand-200 bg-brand-50 px-4 py-3 text-sm text-brand-900 dark:border-brand-800 dark:bg-brand-950/60 dark:text-brand-100 sm:mx-6">
            <div>
              <span className="font-bold">{toastAlert.title}: </span>
              <span>{toastAlert.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setToastAlert(null)}
              className="rounded-lg p-1 hover:bg-brand-100 dark:hover:bg-brand-900"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        <main className="p-3 pb-28 sm:p-6 sm:pb-28 lg:pb-6">{children}</main>
      </div>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Primary"
        className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 lg:hidden"
      >
        <div className="mx-auto flex max-w-xl items-stretch justify-around px-1">
          {bottomItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-w-0 flex-1 flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-semibold transition ${
                  active ? "text-brand-600 dark:text-brand-200" : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <span className={`flex h-7 w-12 items-center justify-center rounded-full transition ${active ? "bg-brand-50 dark:bg-brand-900/60" : ""}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <span className="w-full truncate text-center">{shortLabel(item)}</span>
                {item.badge ? (
                  <span className="absolute right-[calc(50%-22px)] top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                    {item.badge > 9 ? "9+" : item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
          {hasMore ? (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`flex min-w-0 flex-1 flex-col items-center gap-1 px-1 pb-2 pt-2.5 text-[11px] font-semibold ${
                activeInOverflow ? "text-brand-600 dark:text-brand-200" : "text-slate-500 dark:text-slate-400"
              }`}
            >
              <span className={`flex h-7 w-12 items-center justify-center rounded-full ${activeInOverflow ? "bg-brand-50 dark:bg-brand-900/60" : ""}`}>
                <MoreHorizontal className="h-5 w-5" />
              </span>
              <span>More</span>
            </button>
          ) : null}
        </div>
      </nav>
    </div>
  );
}
