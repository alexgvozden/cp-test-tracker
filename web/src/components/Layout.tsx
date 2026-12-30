import { NavLink, Outlet, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  IconClients,
  IconInvoices,
  IconMail,
  IconProjects,
  IconSettings,
  IconTeam,
  IconToday,
  IconWeek,
  LogoMark,
} from './Icons';

export function Layout() {
  const { user, studio, loading, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div className="splash" role="status">
        <LogoMark size={44} />
        <p>Opening your studio…</p>
      </div>
    );
  }
  if (!user || !studio) {
    return <Navigate to="/sign-in" replace state={{ from: location.pathname }} />;
  }
  const owner = user.role === 'owner';
  const navItems = [
    { to: '/', label: 'Today', icon: IconToday, end: true },
    { to: '/week', label: 'Week', icon: IconWeek },
    { to: '/projects', label: 'Projects', icon: IconProjects },
    ...(owner
      ? [
          { to: '/clients', label: 'Clients', icon: IconClients },
          { to: '/invoices', label: 'Invoices', icon: IconInvoices },
          { to: '/team', label: 'Team', icon: IconTeam },
        ]
      : []),
    { to: '/settings', label: 'Settings', icon: IconSettings },
    ...(owner ? [{ to: '/mails', label: 'Weekly mail', icon: IconMail }] : []),
  ];

  async function handleSignOut() {
    await signOut();
    navigate('/sign-in', { replace: true });
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <LogoMark size={38} />
          <div>
            <div className="brand-name">Quillmark</div>
            <div className="brand-sub">{studio.name}</div>
          </div>
        </div>
        <nav className="nav" aria-label="Main">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="who">
            <span className="who-name">{user.name}</span>
            <span className="who-role">{owner ? 'Owner' : 'Member'}</span>
          </div>
          <button type="button" className="btn btn-quiet btn-small" onClick={handleSignOut}>
            Sign out
          </button>
        </div>
      </aside>
      <div className="mobile-top">
        <div className="brand">
          <LogoMark size={30} />
          <span className="brand-name">Quillmark</span>
        </div>
        <nav className="mobile-nav" aria-label="Main">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-pill${isActive ? ' active' : ''}`}
            >
              <item.icon size={16} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          <button type="button" className="nav-pill nav-signout" onClick={handleSignOut}>
            Sign out
          </button>
        </nav>
      </div>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
