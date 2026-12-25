import { NavLink } from 'react-router-dom';
import { Activity, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <NavLink to="/dashboard" className="navbar-brand">
          <Activity size={20} className="navbar-brand-icon" aria-hidden="true" />
          <span>CloudPulse</span>
        </NavLink>

        <nav className="navbar-links" aria-label="Primary navigation">
          <NavLink
            to="/dashboard"
            className={({ isActive }) => `navbar-link ${isActive ? 'active' : ''}`}
          >
            Dashboard
          </NavLink>
          <NavLink
            to="/incidents"
            className={({ isActive }) => `navbar-link ${isActive ? 'active' : ''}`}
          >
            Incidents
          </NavLink>
        </nav>

        <div className="navbar-account">
          {user?.email && (
            <span className="navbar-email" title={user.email}>
              {user.email}
            </span>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={logout}
            aria-label="Log out"
          >
            <LogOut size={14} aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
}
